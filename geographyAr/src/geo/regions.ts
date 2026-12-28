import type { Position } from 'geojson';

export type RegionKind = 'town' | 'state' | 'country' | 'water';

/** One polygon's edge table, bucketed by latitude for fast point-in-polygon tests. */
export interface Hit {
  bins: Map<number, number[]>; // bin -> [x1,y1,x2,y2, ...]
  /** Bins per degree of latitude: small shapes need finer bins. */
  scale: number;
  minLat: number;
  maxLat: number;
  minLon: number;
  maxLon: number;
}

/** Anything a wall can name: town, state/province, country or water body. */
export interface Region {
  /** Unique across all kinds. */
  key: string;
  kind: RegionKind;
  name: string;
  /** Label point. */
  lat: number;
  lon: number;
  rings: Position[][];
  parts: Hit[];
  /** Rough planar size, for choosing the most specific of overlapping shapes. */
  area: number;
}

export function buildHit(rings: Position[][]): Hit {
  let lowest = 90;
  let highest = -90;
  for (const ring of rings) {
    for (const [, lat] of ring) {
      lowest = Math.min(lowest, lat);
      highest = Math.max(highest, lat);
    }
  }
  const scale = highest - lowest < 2 ? 100 : 1;
  const hit: Hit = { bins: new Map(), scale, minLat: lowest, maxLat: highest, minLon: Infinity, maxLon: -Infinity };
  for (const ring of rings) {
    // Unwrap longitudes so no edge jumps across the whole map at the antimeridian.
    const pts: number[][] = [];
    let prev = ring[0][0];
    for (const [lon, lat] of ring) {
      let x = lon;
      while (x - prev > 180) x -= 360;
      while (x - prev < -180) x += 360;
      pts.push([x, lat]);
      prev = x;
    }
    // A ring that circles a pole (Antarctica) is closed via that pole.
    const first = pts[0];
    const last = pts[pts.length - 1];
    if (Math.abs(last[0] - first[0]) > 180) {
      const pole = first[1] < 0 ? -90 : 90;
      pts.push([last[0], pole], [first[0], pole], first);
      hit.minLat = Math.min(hit.minLat, pole);
      hit.maxLat = Math.max(hit.maxLat, pole);
    }
    for (let i = 1; i < pts.length; i++) {
      const [x1, y1] = pts[i - 1];
      const [x2, y2] = pts[i];
      hit.minLon = Math.min(hit.minLon, x1, x2);
      hit.maxLon = Math.max(hit.maxLon, x1, x2);
      for (let b = Math.floor(Math.min(y1, y2) * scale); b <= Math.floor(Math.max(y1, y2) * scale); b++) {
        let list = hit.bins.get(b);
        if (!list) hit.bins.set(b, (list = []));
        list.push(x1, y1, x2, y2);
      }
    }
  }
  return hit;
}

function inside(hit: Hit, lat: number, lon: number): boolean {
  if (lat < hit.minLat || lat > hit.maxLat) return false;
  const edges = hit.bins.get(Math.floor(lat * hit.scale));
  if (!edges) return false;
  // Even-odd ray casting, repeated for the unwrapped copies of this longitude.
  for (const x of [lon, lon - 360, lon + 360]) {
    if (x < hit.minLon || x > hit.maxLon) continue;
    let odd = false;
    for (let i = 0; i < edges.length; i += 4) {
      const y1 = edges[i + 1];
      const y2 = edges[i + 3];
      if (y1 > lat !== y2 > lat && x < edges[i] + ((lat - y1) / (y2 - y1)) * (edges[i + 2] - edges[i])) {
        odd = !odd;
      }
    }
    if (odd) return true;
  }
  return false;
}

export function findRegion<T extends Region>(regions: T[], lat: number, lon: number): T | null {
  for (const region of regions) {
    for (const part of region.parts) if (inside(part, lat, lon)) return region;
  }
  return null;
}

/** Shoelace area in square degrees, scaled for latitude. */
function ringArea(ring: Position[]): number {
  let sum = 0;
  for (let i = 1; i < ring.length; i++) {
    let dx = ring[i][0] - ring[i - 1][0];
    if (dx > 180) dx -= 360;
    if (dx < -180) dx += 360;
    sum += dx * ((ring[i][1] + ring[i - 1][1]) / 2);
  }
  return Math.abs(sum) * Math.cos((ring[0][1] * Math.PI) / 180);
}

/** Area-weighted centre of a ring, so detailed coastlines do not drag it sideways. */
function centroid(ring: Position[]): { lat: number; lon: number } {
  const [x0, y0] = ring[0];
  let sum = 0;
  let cx = 0;
  let cy = 0;
  let px = 0;
  let py = 0;
  for (const [x, y] of ring) {
    let dx = x - x0;
    if (dx > 180) dx -= 360;
    if (dx < -180) dx += 360;
    const dy = y - y0;
    const cross = px * dy - dx * py;
    sum += cross;
    cx += (px + dx) * cross;
    cy += (py + dy) * cross;
    px = dx;
    py = dy;
  }
  if (Math.abs(sum) < 1e-12) return { lat: y0, lon: x0 };
  return { lat: y0 + cy / (3 * sum), lon: ((x0 + cx / (3 * sum) + 540) % 360) - 180 };
}

/** A region from GeoJSON-style polygons (each a list of rings, outer and holes). */
export function makeRegion(key: string, kind: RegionKind, name: string, polygons: Position[][][]): Region {
  let largest = polygons[0][0];
  let biggest = -1;
  let area = 0;
  for (const rings of polygons) {
    const a = ringArea(rings[0]);
    area += a;
    if (a > biggest) {
      biggest = a;
      largest = rings[0];
    }
  }
  const { lat, lon } = centroid(largest);
  return { key, kind, name, lat, lon, area, rings: polygons.flat(), parts: polygons.map(buildHit) };
}

export interface PolygonEntry {
  name: string;
  polygons: Position[][][];
}
