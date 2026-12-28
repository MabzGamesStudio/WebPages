import { findCountry, type Country } from './countries';
import type { Town } from './towns';
import { destination, geodesic, haversine, type LatLon } from './wgs84';

export interface CountrySpan {
  country: Country;
  from: number; // azimuth degrees
  to: number; // may exceed 360 when the span crosses north
}

export interface RingTown {
  town: Town;
  azimuth: number;
  distance: number;
}

/** Turns one country (or null for sea) per azimuth step into continuous spans. */
export function mergeSpans(samples: (Country | null)[]): CountrySpan[] {
  const n = samples.length;
  const step = 360 / n;
  // Start at a change so a span crossing north is not split in two.
  let start = samples.findIndex((c, i) => c !== samples[(i - 1 + n) % n]);
  if (start < 0) start = 0;
  const spans: CountrySpan[] = [];
  let open: CountrySpan | null = null;
  for (let k = 0; k < n; k++) {
    const i = start + k;
    const country = samples[i % n];
    if (!country) {
      open = null;
    } else if (open && open.country === country) {
      open.to = (i + 0.5) * step;
    } else {
      open = { country, from: (i - 0.5) * step, to: (i + 0.5) * step };
      spans.push(open);
    }
  }
  return spans;
}

export function countryRing(origin: LatLon, radius: number, countries: Country[], samples = 1440): CountrySpan[] {
  const hits: (Country | null)[] = [];
  for (let i = 0; i < samples; i++) {
    const p = destination(origin, (i * 360) / samples, radius);
    hits.push(findCountry(countries, p.lat, p.lon));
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
