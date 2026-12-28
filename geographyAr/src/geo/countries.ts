import { feature, mesh } from 'topojson-client';
import { geoArea, geoCentroid } from 'd3-geo';
import type { Topology, GeometryCollection } from 'topojson-specification';
import type { Feature, MultiPolygon, Polygon, Position } from 'geojson';

/** Natural Earth abbreviates long names; spell them out for labels and search. */
const FULL_NAMES: Record<string, string> = {
  'S. Sudan': 'South Sudan',
  'W. Sahara': 'Western Sahara',
  'Dem. Rep. Congo': 'Democratic Republic of the Congo',
  'Central African Rep.': 'Central African Republic',
  'Dominican Rep.': 'Dominican Republic',
  'Bosnia and Herz.': 'Bosnia and Herzegovina',
  'Eq. Guinea': 'Equatorial Guinea',
  'N. Cyprus': 'Northern Cyprus',
  'Solomon Is.': 'Solomon Islands',
  'Marshall Is.': 'Marshall Islands',
  'St. Vin. and Gren.': 'Saint Vincent and the Grenadines',
  'Antigua and Barb.': 'Antigua and Barbuda',
  'St. Kitts and Nevis': 'Saint Kitts and Nevis',
  'Fr. Polynesia': 'French Polynesia',
  'Falkland Is.': 'Falkland Islands',
  'Faeroe Is.': 'Faroe Islands',
  'Cayman Is.': 'Cayman Islands',
  'U.S. Virgin Is.': 'U.S. Virgin Islands',
  'British Virgin Is.': 'British Virgin Islands',
};

/** One polygon ring edge table, bucketed by latitude for fast point-in-country tests. */
interface Hit {
  bins: Map<number, number[]>; // latitude degree -> [x1,y1,x2,y2, ...]
  minLat: number;
  maxLat: number;
  minLon: number;
  maxLon: number;
}

export interface Country {
  index: number;
  name: string;
  /** Label point: centroid of the largest landmass. */
  lat: number;
  lon: number;
  rings: Position[][];
  parts: Hit[];
}

function buildHit(rings: Position[][]): Hit {
  const hit: Hit = { bins: new Map(), minLat: 90, maxLat: -90, minLon: Infinity, maxLon: -Infinity };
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
    }
    for (let i = 1; i < pts.length; i++) {
      const [x1, y1] = pts[i - 1];
      const [x2, y2] = pts[i];
      const lo = Math.min(y1, y2);
      const hi = Math.max(y1, y2);
      hit.minLat = Math.min(hit.minLat, lo);
      hit.maxLat = Math.max(hit.maxLat, hi);
      hit.minLon = Math.min(hit.minLon, x1, x2);
      hit.maxLon = Math.max(hit.maxLon, x1, x2);
      for (let b = Math.floor(lo); b <= Math.floor(hi); b++) {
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
  const edges = hit.bins.get(Math.floor(lat));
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

export function findCountry(countries: Country[], lat: number, lon: number): Country | null {
  for (const c of countries) {
    for (const part of c.parts) if (inside(part, lat, lon)) return c;
  }
  return null;
}

type Atlas = Topology<{ countries: GeometryCollection<{ name: string }> }>;

export function parseCountries(topology: Atlas): { countries: Country[]; borders: Position[][] } {
  const collection = feature(topology, topology.objects.countries);
  const countries = (collection.features as Feature<Polygon | MultiPolygon, { name: string }>[]).map(
    (f, index): Country => {
      const polygons = f.geometry.type === 'Polygon' ? [f.geometry.coordinates] : f.geometry.coordinates;
      let largest = polygons[0];
      let area = -1;
      for (const coordinates of polygons) {
        const a = geoArea({ type: 'Polygon', coordinates });
        // Wrongly wound slivers report the rest of the globe; ignore those.
        if (a > area && a < 2 * Math.PI) {
          area = a;
          largest = coordinates;
        }
      }
      const [lon, lat] = geoCentroid({ type: 'Polygon', coordinates: largest });
      return {
        index,
        name: FULL_NAMES[f.properties.name] ?? f.properties.name,
        lat,
        lon,
        rings: polygons.flat(),
        parts: polygons.map(buildHit),
      };
    },
  );
  // mesh() yields every shared border exactly once.
  const borders = mesh(topology, topology.objects.countries).coordinates;
  return { countries, borders };
}
