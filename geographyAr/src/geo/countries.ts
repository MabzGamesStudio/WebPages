import { feature, mesh } from 'topojson-client';
import { geoArea, geoCentroid } from 'd3-geo';
import type { Topology, GeometryCollection } from 'topojson-specification';
import type { Feature, MultiPolygon, Polygon, Position } from 'geojson';
import { buildHit, type Region } from './regions';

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

export interface Country extends Region {
  kind: 'country';
  index: number;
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
        key: `country:${index}`,
        kind: 'country',
        area,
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
