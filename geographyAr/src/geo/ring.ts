import { findRegion, type Region } from './regions';
import type { LayerKey } from './layers';
import type { Town } from './towns';
import { destination, geodesic, haversine, type LatLon } from './wgs84';

export interface Span {
  region: Region;
  from: number; // azimuth degrees
  to: number; // may exceed 360 when the span crosses north
}

export interface RingTown {
  town: Town;
  azimuth: number;
  distance: number;
}

export interface RingSources {
  town: Region[];
  state: Region[];
  country: Region[];
  lakes: Region[];
  /** Smallest first, so a bay wins over the ocean around it. */
  seas: Region[];
}

export const OPEN_WATER: Region = {
  key: 'water:open',
  kind: 'water',
  name: 'Water',
  lat: 0,
  lon: 0,
  area: 0,
  rings: [],
  parts: [],
};

/** What to name at one point of the ring. `order` comes from layersAt(). */
export function regionAt(p: LatLon, order: LayerKey[], sources: RingSources, water: boolean): Region | null {
  const country = findRegion(sources.country, p.lat, p.lon);
  if (water) {
    const lake = findRegion(sources.lakes, p.lat, p.lon);
    if (lake) return lake;
    if (!country) return findRegion(sources.seas, p.lat, p.lon) ?? OPEN_WATER;
  }
  for (const layer of order) {
    const hit = layer === 'country' ? country : findRegion(sources[layer], p.lat, p.lon);
    if (hit) return hit;
  }
  return null;
}

/** Turns one region (or null) per azimuth step into continuous spans. */
export function mergeSpans(samples: (Region | null)[]): Span[] {
  const n = samples.length;
  const step = 360 / n;
  // Start at a change so a span crossing north is not split in two.
  let start = samples.findIndex((c, i) => c !== samples[(i - 1 + n) % n]);
  if (start < 0) start = 0;
  const spans: Span[] = [];
  let open: Span | null = null;
  for (let k = 0; k < n; k++) {
    const i = start + k;
    const region = samples[i % n];
    if (!region) {
      open = null;
    } else if (open && open.region === region) {
      open.to = (i + 0.5) * step;
    } else {
      open = { region, from: (i - 0.5) * step, to: (i + 0.5) * step };
      spans.push(open);
    }
  }
  return spans;
}

export function regionRing(
  origin: LatLon,
  radius: number,
  order: LayerKey[],
  sources: RingSources,
  water: boolean,
  samples = 1440,
): Span[] {
  if (!order.length) return [];
  const hits: (Region | null)[] = [];
  for (let i = 0; i < samples; i++) {
    hits.push(regionAt(destination(origin, (i * 360) / samples, radius), order, sources, water));
  }
  return mergeSpans(hits);
}

/** Towns whose distance is within `band` metres of the ring, biggest first. */
export function townRing(origin: LatLon, radius: number, band: number, towns: Town[], limit = 250): RingTown[] {
  const found: RingTown[] = [];
  // The sphere and the ellipsoid differ by up to ~0.6%, so pre-filter loosely.
  const slack = band + radius * 0.01;
  for (const town of towns) {
    if (Math.abs(haversine(origin, town) - radius) > slack) continue;
    const g = geodesic(origin, town);
    if (Math.abs(g.distance - radius) > band) continue;
    found.push({ town, azimuth: g.bearing, distance: g.distance });
    if (found.length >= limit) break;
  }
  return found;
}

export const defaultBand = (radius: number) => Math.max(500, radius * 0.05);
