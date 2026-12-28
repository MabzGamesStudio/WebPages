import { useDeferredValue, useMemo, useState } from 'react';
import type { Target } from '../ar/drawPlaces';
import type { Country } from '../geo/countries';
import { searchKey, searchTowns, type Town } from '../geo/towns';
import { formatDistance, haversine, type LatLon } from '../geo/wgs84';

const ALIASES: Record<string, string> = {
  'United States of America': 'usa us america',
  'United Kingdom': 'uk britain england scotland wales',
  Czechia: 'czech republic',
  "Côte d'Ivoire": 'ivory',
  'United Arab Emirates': 'uae',
};

interface Props {
  countries: Country[];
  towns: Town[];
  origin: LatLon | null;
  onSelect: (target: Target) => void;
  onStandHere: (place: Target) => void;
  onClose: () => void;
}

export default function SearchPanel({ countries, towns, origin, onSelect, onStandHere, onClose }: Props) {
  const [query, setQuery] = useState('');
  const deferred = useDeferredValue(query);

  const results = useMemo<Target[]>(() => {
    const key = searchKey(deferred);
    if (key.length < 2) return [];
    const nations = countries
      .filter((c) => searchKey(c.name).includes(key) || ALIASES[c.name]?.split(' ').includes(key))
      .sort((a, b) => Number(searchKey(b.name).startsWith(key)) - Number(searchKey(a.name).startsWith(key)))
      .slice(0, 5)
      .map((c) => ({ name: c.name, detail: 'Country', lat: c.lat, lon: c.lon, countryIndex: c.index }));
    const places = searchTowns(towns, deferred).map((t) => ({
      name: t.name,
      detail: [t.region, t.country].filter(Boolean).join(', '),
      lat: t.lat,
      lon: t.lon,
    }));
    return [...nations, ...places];
  }, [deferred, countries, towns]);

  return (
    <div className="panel search">
      <div className="search__bar">
        <input
          autoFocus
          type="search"
          aria-label="Search for a country or town"
          placeholder="Country or town, e.g. Paris, Texas"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
        />
        <button onClick={onClose}>Close</button>
      </div>
      {!towns.length && <p className="hint">Loading town list…</p>}
      <ul>
        {results.map((r) => (
          <li key={`${r.name}${r.lat}${r.lon}${r.detail}`}>
            <button className="search__result" onClick={() => onSelect(r)}>
              <strong>{r.name}</strong>
              <span>
                {r.detail}
                {origin && ` · ${formatDistance(haversine(origin, r))}`}
              </span>
            </button>
            <button className="search__stand" title="Use this as my location" onClick={() => onStandHere(r)}>
              Stand here
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}
