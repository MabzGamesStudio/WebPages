import type { Region, RegionKind } from '../geo/regions';
import type { Town } from '../geo/towns';
import { azEl, enuFrom, formatDistance, horizonDip, wrap180, DEG, type Observer, type Vec3 } from '../geo/wgs84';
import { LabelSpace, outlinedText } from './labels';
import { onScreen, project, projectAzEl, type View } from './projection';

export interface Placed {
  name: string;
  kind: RegionKind;
  enu: Vec3;
  distance: number;
}

/** Positions every place once per observer move, most label-worthy first. */
export function placePlaces(observer: Observer, regions: Region[], towns: Town[]): Placed[] {
  const toEnu = enuFrom(observer);
  const make = (name: string, kind: Placed['kind'], lat: number, lon: number): Placed => {
    const enu = toEnu(lat, lon);
    return { name, kind, enu, distance: Math.hypot(...enu) };
  };
  const ranked = towns.map((t) => {
    const place = make(t.name, 'town', t.lat, t.lon);
    // Big towns rank high, but nearby small ones beat distant cities.
    return { place, score: (t.population + 500) / Math.pow(place.distance + 5000, 1.3) };
  });
  ranked.sort((a, b) => b.score - a.score);
  return [...regions.map((r) => make(r.name, r.kind, r.lat, r.lon)), ...ranked.map((r) => r.place)];
}

const LOOK: Record<RegionKind, { color: string; font: string; limit: number }> = {
  country: { color: '#8ff0ff', font: '700 13px system-ui, sans-serif', limit: 14 },
  state: { color: '#c9ffb0', font: '600 12px system-ui, sans-serif', limit: 14 },
  water: { color: '#7fb2ff', font: 'italic 12px system-ui, sans-serif', limit: 8 },
  town: { color: '#ffd166', font: '12px system-ui, sans-serif', limit: 22 },
};

export function drawPlaces(
  ctx: CanvasRenderingContext2D,
  view: View,
  places: Placed[],
  space: LabelSpace,
  wanted: (place: Placed) => boolean,
) {
  const { forward } = view.pose;
  const minCos = Math.cos(Math.min(Math.PI / 2, view.cone));
  const used: Record<RegionKind, number> = { country: 0, state: 0, water: 0, town: 0 };
  ctx.save();
  ctx.textAlign = 'center';
  ctx.textBaseline = 'bottom';
  for (const place of places) {
    const look = LOOK[place.kind];
    if (used[place.kind] >= look.limit) {
      // Towns come last, so there is nothing left to do.
      if (place.kind === 'town') break;
      continue;
    }
    if (!wanted(place)) continue;
    const [x, y, z] = place.enu;
    if (x * forward[0] + y * forward[1] + z * forward[2] < minCos * place.distance) continue;
    const p = project(view, place.enu);
    if (!p || !onScreen(view, p)) continue;
    ctx.font = look.font;
    const text = place.kind === 'country' ? place.name.toUpperCase() : place.name;
    const w = ctx.measureText(text).width + 10;
    if (!space.claim(p.x - w / 2, p.y - 32, w, 36)) continue;
    outlinedText(ctx, text, p.x, p.y - 15, place.kind === 'town' ? '#fff' : look.color);
    ctx.font = '10px system-ui, sans-serif';
    outlinedText(ctx, formatDistance(place.distance), p.x, p.y - 4, '#c8d6e5');
    ctx.fillStyle = look.color;
    ctx.beginPath();
    ctx.arc(p.x, p.y, 2.5, 0, Math.PI * 2);
    ctx.fill();
    used[place.kind]++;
  }
  ctx.restore();
}

export interface Target {
  name: string;
  detail: string;
  lat: number;
  lon: number;
  countryIndex?: number;
}

export interface TargetInfo {
  /** Straight line through the Earth to the place. */
  enu: Vec3;
  /** Compass bearing to walk or fly (geodesic). */
  bearing: number;
  distance: number;
}

/** Marker through the Earth, beacon on the horizon, and an arrow when off-screen. */
export function drawTarget(
  ctx: CanvasRenderingContext2D,
  view: View,
  target: Target,
  info: TargetInfo,
  height: number,
  space: LabelSpace,
) {
  const horizon = -horizonDip(height);
  ctx.save();
  ctx.font = '700 14px system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'bottom';

  const base = projectAzEl(view, info.bearing, horizon);
  const tip = projectAzEl(view, info.bearing, horizon + 9);
  if (base && tip) {
    ctx.strokeStyle = '#ffd60a';
    ctx.lineWidth = 3;
    ctx.setLineDash([6, 5]);
    ctx.beginPath();
    ctx.moveTo(base.x, base.y);
    ctx.lineTo(tip.x, tip.y);
    ctx.stroke();
    ctx.setLineDash([]);
    outlinedText(ctx, `▲ ${target.name}`, tip.x, tip.y - 4, '#ffd60a');
    space.claim(tip.x - 60, tip.y - 22, 120, 20);
  }

  const p = project(view, info.enu);
  if (p && onScreen(view, p, -10)) {
    ctx.strokeStyle = '#ffd60a';
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.arc(p.x, p.y, 14, 0, Math.PI * 2);
    ctx.moveTo(p.x - 22, p.y);
    ctx.lineTo(p.x - 8, p.y);
    ctx.moveTo(p.x + 8, p.y);
    ctx.lineTo(p.x + 22, p.y);
    ctx.stroke();
    outlinedText(ctx, target.name, p.x, p.y - 34, '#ffd60a');
    ctx.font = '12px system-ui, sans-serif';
    outlinedText(ctx, `${formatDistance(info.distance)} over the surface`, p.x, p.y - 19, '#fff');
    space.claim(p.x - 80, p.y - 52, 160, 70);
  } else {
    drawGuide(ctx, view, info.enu);
  }
  ctx.restore();
}

function drawGuide(ctx: CanvasRenderingContext2D, view: View, enu: Vec3) {
  const { right, up, forward } = view.pose;
  const d = (a: Vec3) => a[0] * enu[0] + a[1] * enu[1] + a[2] * enu[2];
  let x = d(right);
  let y = d(up);
  if (Math.hypot(x, y) < 1e-6) x = 1; // directly behind
  const angle = Math.atan2(-y, x);
  const radius = Math.min(view.width, view.height) * 0.32;
  const cx = view.width / 2;
  const cy = view.height / 2;

  ctx.save();
  ctx.translate(cx + Math.cos(angle) * radius, cy + Math.sin(angle) * radius);
  ctx.rotate(angle);
  ctx.fillStyle = '#ffd60a';
  ctx.beginPath();
  ctx.moveTo(22, 0);
  ctx.lineTo(-10, -15);
  ctx.lineTo(-10, 15);
  ctx.fill();
  ctx.restore();

  const want = azEl(enu);
  const now = azEl(forward);
  const turn = Math.round(wrap180(want.az - now.az));
  const tilt = Math.round(want.el - now.el);
  const parts = [
    Math.abs(turn) > 3 ? `turn ${turn > 0 ? 'right' : 'left'} ${Math.abs(turn)}°` : '',
    Math.abs(tilt) > 3 ? `tilt ${tilt > 0 ? 'up' : 'down'} ${Math.abs(tilt)}°` : '',
  ].filter(Boolean);
  // Looking almost straight down, the azimuth of "ahead" is meaningless.
  if (parts.length && Math.cos(now.el * DEG) > 0.1) {
    outlinedText(ctx, parts.join(' · '), cx, cy - radius - 24, '#ffd60a');
  }
}
