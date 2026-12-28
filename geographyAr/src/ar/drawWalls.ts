import type { Region } from '../geo/regions';
import type { RingTown, Span } from '../geo/ring';
import { azEl, formatDistance, horizonDip, wrap180 } from '../geo/wgs84';
import { LabelSpace, outlinedText } from './labels';
import { onScreen, projectAzEl, type Point, type View } from './projection';

export interface WallOptions {
  /** How far the wall rises above the horizon, degrees. */
  rise: number;
  /** Opacity at the foot of the wall. */
  opacity: number;
  height: number;
}

/** A steady colour per name; blues are kept for water. */
export function regionHue(region: Region): number {
  if (region.kind === 'water') return 212;
  let hash = 7;
  for (const c of region.key) hash = (hash * 31 + c.charCodeAt(0)) >>> 0;
  const hue = Math.round(hash * 137.508) % 310;
  return hue >= 185 ? hue + 50 : hue;
}

/** Colour fading from solid at the foot to clear at the top. */
function fade(ctx: CanvasRenderingContext2D, foot: Point, top: Point, hue: number, opacity: number) {
  const g = ctx.createLinearGradient(foot.x, foot.y, top.x, top.y);
  const color = (a: number) => `hsla(${hue}, 80%, 45%, ${a * opacity})`;
  g.addColorStop(0, color(1));
  g.addColorStop(0.25, color(0.75));
  g.addColorStop(0.6, color(0.35));
  g.addColorStop(1, color(0));
  return g;
}

/** Text climbing from the foot of a wall, fading as it goes. */
function climbingText(ctx: CanvasRenderingContext2D, text: string, foot: Point, top: Point, size: number) {
  const length = Math.hypot(top.x - foot.x, top.y - foot.y);
  if (length < 30) return;
  ctx.save();
  ctx.translate(foot.x, foot.y);
  ctx.rotate(Math.atan2(top.y - foot.y, top.x - foot.x));
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  ctx.font = `700 ${size}px system-ui, sans-serif`;
  const width = ctx.measureText(text).width;
  // Long names are squeezed to fit the wall; short ones repeat up it.
  const scale = Math.min(1, (length * 0.9) / width);
  ctx.scale(scale, 1);
  const end = length / scale;
  for (let x = 8, i = 0; i < 4 && (i === 0 || x + width < end); i++, x += width + 24) {
    ctx.globalAlpha = Math.max(0.15, 1 - (x / end) * 1.1);
    outlinedText(ctx, text, x, 0, '#fff');
  }
  ctx.restore();
}

export function drawRegionWalls(ctx: CanvasRenderingContext2D, view: View, spans: Span[], o: WallOptions) {
  const foot = -horizonDip(o.height);
  const top = foot + o.rise;
  // Islands and jagged borders give one place many arcs: don't stack its name.
  const names = new Map<string, LabelSpace>();
  const labels: (() => void)[] = [];
  // Widest arcs first, so they get the name.
  for (const span of [...spans].sort((x, y) => y.to - y.from - (x.to - x.from))) {
    const hue = regionHue(span.region);
    const slices = Math.max(1, Math.ceil((span.to - span.from) / 2));
    const step = (span.to - span.from) / slices;
    // Split into unbroken on-camera runs; each becomes one polygon.
    let lower: Point[] = [];
    let upper: Point[] = [];
    let azimuths: number[] = [];
    const flush = () => {
      if (lower.length > 1) {
        const mid = azimuths[lower.length >> 1];
        const a = projectAzEl(view, mid, foot);
        const b = projectAzEl(view, mid, top);
        if (a && b) {
          ctx.beginPath();
          lower.forEach((p, i) => (i ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y)));
          for (let i = upper.length - 1; i >= 0; i--) ctx.lineTo(upper[i].x, upper[i].y);
          ctx.closePath();
          ctx.fillStyle = fade(ctx, a, b, hue, o.opacity);
          ctx.fill();
          // Edge at each end of the country.
          ctx.strokeStyle = fade(ctx, a, b, hue, 1);
          ctx.lineWidth = 2;
          ctx.beginPath();
          for (const i of [0, lower.length - 1]) {
            const atEnd = Math.abs(azimuths[i] - span.from) < 1e-6 || Math.abs(azimuths[i] - span.to) < 1e-6;
            if (!atEnd) continue;
            ctx.moveTo(lower[i].x, lower[i].y);
            ctx.lineTo(upper[i].x, upper[i].y);
          }
          ctx.stroke();
        }
      }
      lower = [];
      upper = [];
      azimuths = [];
    };
    for (let i = 0; i <= slices; i++) {
      const az = span.from + i * step;
      const a = projectAzEl(view, az, foot);
      const b = projectAzEl(view, az, top);
      // Far off-screen points are dropped to avoid huge perspective stretches.
      if (a && b && (onScreen(view, a, view.width) || onScreen(view, b, view.width))) {
        lower.push(a);
        upper.push(b);
        azimuths.push(az);
      } else flush();
    }
    flush();

    // Name the wall where it is on screen: at the middle, and every 25° if wide.
    const count = Math.max(1, Math.floor((span.to - span.from) / 25));
    const gap = (span.to - span.from) / count;
    // First choice is straight ahead (or as near as the wall gets), so a wall in
    // view is always named even when its middle is not.
    const margin = Math.min(5, (span.to - span.from) / 2);
    const middle = (span.from + span.to) / 2;
    const facing = middle + wrap180(azEl(view.pose.forward).az - middle);
    const ahead = Math.min(span.to - margin, Math.max(span.from + margin, facing));
    const spots = [ahead, ...Array.from({ length: count }, (_, i) => span.from + gap * (i + 0.5))];
    for (const az of spots) {
      const a = projectAzEl(view, az, foot);
      const b = projectAzEl(view, az, top);
      if (!a || !b || !onScreen(view, a, 40)) continue;
      let space = names.get(span.region.key);
      if (!space) names.set(span.region.key, (space = new LabelSpace()));
      if (space.claim(a.x - 40, 0, 80, 1)) labels.push(() => climbingText(ctx, span.region.name, a, b, 17));
    }
  }
  // Names go on last so a neighbouring wall never paints over them.
  labels.forEach((draw) => draw());
}

/** Returns how many towns in view had no room for their own wall. */
export function drawTownWalls(ctx: CanvasRenderingContext2D, view: View, towns: RingTown[], o: WallOptions): number {
  const foot = -horizonDip(o.height);
  const space = new LabelSpace();
  let crowded = 0;
  // `towns` is biggest first, so larger places win the space.
  for (const { town, azimuth, distance } of towns) {
    const a = projectAzEl(view, azimuth, foot);
    const b = projectAzEl(view, azimuth, foot + o.rise);
    if (!a || !b || !onScreen(view, a, 30)) continue;
    if (!space.claim(a.x - 12, 0, 24, 1)) {
      crowded++;
      continue;
    }
    const length = Math.hypot(b.x - a.x, b.y - a.y) || 1;
    const nx = (-(b.y - a.y) / length) * 11;
    const ny = ((b.x - a.x) / length) * 11;
    ctx.beginPath();
    ctx.moveTo(a.x - nx, a.y - ny);
    ctx.lineTo(a.x + nx, a.y + ny);
    ctx.lineTo(b.x + nx, b.y + ny);
    ctx.lineTo(b.x - nx, b.y - ny);
    ctx.closePath();
    ctx.fillStyle = fade(ctx, a, b, (azimuth * 2 + 180) % 360, o.opacity);
    ctx.fill();
    climbingText(ctx, town.name, a, b, 14);
    ctx.font = '10px system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'top';
    // Below the compass labels.
    outlinedText(ctx, formatDistance(distance), a.x, a.y + 24, '#fff');
  }
  return crowded;
}
