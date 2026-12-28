import { useEffect, useState } from 'react';
import { feature } from 'topojson-client';
import type { FeatureCollection } from 'geojson';
import { parseCountries, type Country } from './geo/countries';
import { buildLineSet, graticule, type LineSet } from './geo/lines';
import { parseTowns, type Town } from './geo/towns';

export interface WorldData {
  countries: Country[];
  borders: LineSet;
  grid: LineSet;
  /** Minimap land at three levels of detail. */
  land: { fine: FeatureCollection; medium: FeatureCollection; coarse: FeatureCollection };
}

const shapes = (topology: any) => feature(topology, topology.objects.countries) as unknown as FeatureCollection;

async function load(file: string) {
  const response = await fetch(`${import.meta.env.BASE_URL}data/${file}`);
  if (!response.ok) throw new Error(`Could not load ${file} (${response.status})`);
  return response.json();
}

export function useWorldData() {
  const [world, setWorld] = useState<WorldData | null>(null);
  const [towns, setTowns] = useState<Town[]>([]);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const fail = (e: Error) => setError(e.message);
    Promise.all(['10m', '50m', '110m'].map((size) => load(`countries-${size}.json`)))
      .then(([detail, medium, small]) => {
        const { countries, borders } = parseCountries(detail);
        setWorld({
          countries,
          borders: buildLineSet(borders),
          grid: buildLineSet(graticule()),
          land: { fine: shapes(detail), medium: shapes(medium), coarse: shapes(small) },
        });
      })
      .catch(fail);
    load('towns.json')
      .then((file) => setTowns(parseTowns(file)))
      .catch(fail);
  }, []);

  return { world, towns, error };
}
