import type { Position } from 'geojson';
import { DEG, type LatLon } from './wgs84';

/** Town outlines come from OpenStreetMap through an Overpass API server. */
export const DEFAULT_SERVER = 'https://overpass-api.de/api/interpreter';

export type Bbox = [south: number, west: number, north: number, east: number];

export interface TownShape {
  id: number;
  name: string;
  level: number;
  rings: Position[][];
}

export function bboxAround(at: LatLon, radius: number): Bbox {
  const dLat = radius / 111_000;
  const dLon = dLat / Math.max(0.05, Math.cos(at.lat * DEG));
  const round = (v: number) => Math.round(v * 1000) / 1000;
  return [
    round(Math.max(-90, at.lat - dLat)),
    round(Math.max(-180, at.lon - dLon)),
    round(Math.min(90, at.lat + dLat)),
    round(Math.min(180, at.lon + dLon)),
  ];
}

export const bboxCovers = (outer: Bbox, inner: Bbox) =>
  outer[0] <= inner[0] && outer[1] <= inner[1] && outer[2] >= inner[2] && outer[3] >= inner[3];

/** Admin levels 7 and 8 are townships, cities and villages in most countries. */
export function overpassQuery(bbox: Bbox): string {
  return `[out:json][timeout:90][maxsize:134217728];
relation["boundary"="administrative"]["admin_level"~"^(7|8)$"](${bbox.join(',')});
out body qt;
way(r);
out skel geom qt;`;
}

interface Element {
  type: string;
  id: number;
  tags?: Record<string, string>;
  members?: { type: string; ref: number; role: string }[];
  geometry?: { lat: number; lon: number }[];
}

const same = (a: Position, b: Position) => a[0] === b[0] && a[1] === b[1];

/** Joins boundary ways end to end into closed rings; broken chains are dropped. */
export function assembleRings(ways: Position[][]): Position[][] {
  const pool = ways.filter((w) => w.length > 1);
  const rings: Position[][] = [];
  while (pool.length) {
    let line = [...pool.pop()!];
    while (!same(line[0], line[line.length - 1])) {
      const end = line[line.length - 1];
      const i = pool.findIndex((w) => same(w[0], end) || same(w[w.length - 1], end));
      if (i < 0) break;
      const [next] = pool.splice(i, 1);
      line = line.concat(same(next[0], end) ? next.slice(1) : next.slice(0, -1).reverse());
    }
    if (line.length >= 4 && same(line[0], line[line.length - 1])) rings.push(line);
  }
  return rings;
}

/** Drops points closer than about 25 m to keep storage small. */
function thin(ring: Position[]): Position[] {
  const out = [ring[0]];
  for (let i = 1; i < ring.length - 1; i++) {
    const [x, y] = out[out.length - 1];
    if (Math.hypot(ring[i][0] - x, ring[i][1] - y) > 0.00025) out.push(ring[i]);
  }
  out.push(ring[ring.length - 1]);
  return out;
}

export function parseOverpass(json: { elements: Element[]; remark?: string }): TownShape[] {
  // Overpass reports a timeout inside a successful response.
  if (json.remark?.includes('error')) throw new Error('The town border server ran out of time. Try again.');
  const ways = new Map<number, Position[]>();
  for (const e of json.elements) {
    if (e.type === 'way' && e.geometry)
      ways.set(
        e.id,
        e.geometry.map((p) => [p.lon, p.lat]),
      );
  }
  const towns: TownShape[] = [];
  for (const e of json.elements) {
    if (e.type !== 'relation') continue;
    const name = e.tags?.['name:en'] ?? e.tags?.name;
    if (!name) continue;
    // Outer and inner ways together: even-odd testing turns inner rings into holes.
    const parts = (e.members ?? [])
      .filter((m) => m.type === 'way' && (m.role === 'outer' || m.role === 'inner' || m.role === ''))
      .map((m) => ways.get(m.ref))
      .filter((w): w is Position[] => Boolean(w));
    const rings = assembleRings(parts)
      .map(thin)
      .filter((r) => r.length >= 4);
    if (rings.length) towns.push({ id: e.id, name, level: Number(e.tags?.admin_level), rings });
  }
  return towns;
}

export async function fetchTownShapes(bbox: Bbox, server: string, signal: AbortSignal): Promise<TownShape[]> {
  const response = await fetch(server, {
    method: 'POST',
    body: new URLSearchParams({ data: overpassQuery(bbox) }),
    signal,
  });
  if (!response.ok) {
    const busy = response.status === 429 || response.status === 504;
    throw new Error(busy ? 'The town border server is busy.' : `Town border server error ${response.status}.`);
  }
  return parseOverpass(await response.json());
}
