import geodesicLib from 'geographiclib-geodesic';

const { WGS84 } = geodesicLib.Geodesic;

export const DEG = Math.PI / 180;
export const EARTH_A = 6378137;
export const EARTH_F = 1 / 298.257223563;
const E2 = EARTH_F * (2 - EARTH_F);

export type Vec3 = [number, number, number];

export interface LatLon {
  lat: number;
  lon: number;
}

export interface Observer extends LatLon {
  /** Eye height above the ellipsoid surface, metres. */
  height: number;
}

/** Geodetic coordinates to Earth-centred Earth-fixed metres. */
export function toEcef(lat: number, lon: number, height = 0): Vec3 {
  const phi = lat * DEG;
  const lam = lon * DEG;
  const sin = Math.sin(phi);
  const n = EARTH_A / Math.sqrt(1 - E2 * sin * sin);
  const r = (n + height) * Math.cos(phi);
  return [r * Math.cos(lam), r * Math.sin(lam), (n * (1 - E2) + height) * sin];
}

/** Rows of the ECEF -> local East/North/Up rotation at a point. */
export function enuBasis(lat: number, lon: number): { east: Vec3; north: Vec3; up: Vec3 } {
  const sp = Math.sin(lat * DEG);
  const cp = Math.cos(lat * DEG);
  const sl = Math.sin(lon * DEG);
  const cl = Math.cos(lon * DEG);
  return {
    east: [-sl, cl, 0],
    north: [-sp * cl, -sp * sl, cp],
    up: [cp * cl, cp * sl, sp],
  };
}

/** Converter from surface points to East/North/Up metres around the observer. */
export function enuFrom(observer: Observer): (lat: number, lon: number, height?: number) => Vec3 {
  const o = toEcef(observer.lat, observer.lon, observer.height);
  const { east, north, up } = enuBasis(observer.lat, observer.lon);
  return (lat, lon, height = 0) => {
    const p = toEcef(lat, lon, height);
    const d: Vec3 = [p[0] - o[0], p[1] - o[1], p[2] - o[2]];
    return [dot(east, d), dot(north, d), dot(up, d)];
  };
}

export const toEnu = (observer: Observer, lat: number, lon: number, height = 0): Vec3 =>
  enuFrom(observer)(lat, lon, height);

export const dot = (a: Vec3, b: Vec3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];

export const wrap360 = (deg: number) => ((deg % 360) + 360) % 360;
export const wrap180 = (deg: number) => wrap360(deg + 180) - 180;

/** Compass azimuth and elevation (degrees) of an ENU vector. */
export function azEl(v: Vec3): { az: number; el: number } {
  return {
    az: wrap360(Math.atan2(v[0], v[1]) / DEG),
    el: Math.atan2(v[2], Math.hypot(v[0], v[1])) / DEG,
  };
}

/** Unit ENU vector for a compass azimuth and elevation in degrees. */
export function direction(az: number, el: number): Vec3 {
  const c = Math.cos(el * DEG);
  return [c * Math.sin(az * DEG), c * Math.cos(az * DEG), Math.sin(el * DEG)];
}

/** How far below level the sea horizon sits, degrees. */
export function horizonDip(height: number): number {
  return Math.acos(EARTH_A / (EARTH_A + Math.max(0, height))) / DEG;
}

/** Surface distance to the sea horizon, metres. */
export function horizonDistance(height: number): number {
  return EARTH_A * horizonDip(height) * DEG;
}

export function geodesic(a: LatLon, b: LatLon): { distance: number; bearing: number } {
  const r = WGS84.Inverse(a.lat, a.lon, b.lat, b.lon);
  return { distance: r.s12!, bearing: wrap360(r.azi1!) };
}

export function destination(from: LatLon, bearing: number, distance: number): LatLon {
  const r = WGS84.Direct(from.lat, from.lon, bearing, distance);
  return { lat: r.lat2!, lon: r.lon2! };
}

/** Quick spherical distance in metres, for pre-filtering large lists. */
export function haversine(a: LatLon, b: LatLon): number {
  const s1 = Math.sin(((b.lat - a.lat) * DEG) / 2);
  const s2 = Math.sin(((b.lon - a.lon) * DEG) / 2);
  const h = s1 * s1 + Math.cos(a.lat * DEG) * Math.cos(b.lat * DEG) * s2 * s2;
  return 2 * 6371008.8 * Math.asin(Math.min(1, Math.sqrt(h)));
}

export type Units = 'mi' | 'km';
let units: Units = 'km';
export const setUnits = (u: Units) => {
  units = u;
};

export function formatDistance(m: number): string {
  if (units === 'mi') {
    const miles = m / 1609.344;
    if (miles < 0.1) return `${Math.round(m * 3.28084)} ft`;
    if (miles < 100) return `${+miles.toFixed(1)} mi`;
    return `${Math.round(miles).toLocaleString('en-US')} mi`;
  }
  if (m < 1000) return `${Math.round(m)} m`;
  if (m < 100_000) return `${(m / 1000).toFixed(1)} km`;
  return `${Math.round(m / 1000).toLocaleString('en-US')} km`;
}
