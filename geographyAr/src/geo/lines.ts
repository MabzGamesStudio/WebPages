import type { Position } from 'geojson';
import { DEG, enuBasis, toEcef, type Observer } from './wgs84';

const CHUNK = 64;
const MAX_STEP = 0.1; // degrees; keeps straight chords from sinking below the surface

/** A run of consecutive points with a bounding cone, so off-screen runs are skipped. */
export interface Chunk {
  start: number;
  count: number;
  axis: [number, number, number];
  spread: number; // radians
  distance: number;
}

export interface LineSet {
  ecef: Float64Array;
  enu: Float32Array;
  /** 1 where the surface point is above the observer's horizon. */
  seen: Uint8Array;
  chunks: Chunk[];
}

export function buildLineSet(lines: Position[][]): LineSet {
  const xyz: number[] = [];
  const chunks: Chunk[] = [];
  for (const line of lines) {
    let start = xyz.length / 3;
    let count = 0;
    const push = (lat: number, lon: number) => {
      xyz.push(...toEcef(lat, lon));
      count++;
      if (count === CHUNK) {
        chunks.push({ start, count, axis: [0, 0, 1], spread: Math.PI, distance: 0 });
        // Repeat the last point so neighbouring chunks stay joined.
        start = xyz.length / 3;
        xyz.push(...toEcef(lat, lon));
        count = 1;
      }
    };
    for (let i = 0; i < line.length; i++) {
      const [lon, lat] = line[i];
      if (i > 0) {
        const [plon, plat] = line[i - 1];
        let dLon = lon - plon;
        if (dLon > 180) dLon -= 360;
        if (dLon < -180) dLon += 360;
        const steps = Math.ceil(Math.max(Math.abs(dLon) * Math.cos(lat * DEG), Math.abs(lat - plat)) / MAX_STEP);
        for (let s = 1; s < steps; s++) push(plat + ((lat - plat) * s) / steps, plon + (dLon * s) / steps);
      }
      push(lat, lon);
    }
    if (count > 1) chunks.push({ start, count, axis: [0, 0, 1], spread: Math.PI, distance: 0 });
  }
  const ecef = Float64Array.from(xyz);
  return { ecef, enu: new Float32Array(ecef.length), seen: new Uint8Array(ecef.length / 3), chunks };
}

/** Re-expresses every point relative to a new observer position. */
export function rebase(set: LineSet, observer: Observer): void {
  const [ox, oy, oz] = toEcef(observer.lat, observer.lon, observer.height);
  const { east, north, up } = enuBasis(observer.lat, observer.lon);
  const { ecef, enu, seen } = set;
  for (let i = 0; i < ecef.length; i += 3) {
    const x = ecef[i];
    const y = ecef[i + 1];
    const z = ecef[i + 2];
    const dx = x - ox;
    const dy = y - oy;
    const dz = z - oz;
    enu[i] = east[0] * dx + east[1] * dy;
    enu[i + 1] = north[0] * dx + north[1] * dy + north[2] * dz;
    enu[i + 2] = up[0] * dx + up[1] * dy + up[2] * dz;
    // Visible when the observer is above the tangent plane at that point.
    seen[i / 3] = x * dx + y * dy + z * dz <= 0 ? 1 : 0;
  }
  for (const chunk of set.chunks) {
    let ax = 0;
    let ay = 0;
    let az = 0;
    const end = (chunk.start + chunk.count) * 3;
    for (let i = chunk.start * 3; i < end; i += 3) {
      const l = Math.hypot(enu[i], enu[i + 1], enu[i + 2]) || 1;
      ax += enu[i] / l;
      ay += enu[i + 1] / l;
      az += enu[i + 2] / l;
    }
    const al = Math.hypot(ax, ay, az) || 1;
    chunk.axis = [ax / al, ay / al, az / al];
    let minCos = 1;
    let near = Infinity;
    for (let i = chunk.start * 3; i < end; i += 3) {
      const l = Math.hypot(enu[i], enu[i + 1], enu[i + 2]) || 1;
      const c = (enu[i] * ax + enu[i + 1] * ay + enu[i + 2] * az) / (al * l);
      minCos = Math.min(minCos, c);
      near = Math.min(near, l);
    }
    chunk.spread = Math.acos(Math.max(-1, Math.min(1, minCos)));
    chunk.distance = near;
  }
}

/** Meridians and parallels every `step` degrees. */
export function graticule(step = 10): Position[][] {
  const lines: Position[][] = [];
  for (let lon = -180; lon < 180; lon += step) {
    const line: Position[] = [];
    for (let lat = -80; lat <= 80; lat += 1) line.push([lon, lat]);
    lines.push(line);
  }
  for (let lat = -80; lat <= 80; lat += step) {
    const line: Position[] = [];
    for (let lon = -180; lon <= 180; lon += 1) line.push([lon, lat]);
    lines.push(line);
  }
  return lines;
}
