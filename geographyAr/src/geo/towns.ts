export interface Town {
  name: string;
  region: string;
  country: string;
  lat: number;
  lon: number;
  population: number;
  /** Lower-case, accent-free name for search. */
  key: string;
}

export interface TownFile {
  countries: string[];
  regions: string[];
  towns: [string, number, number, number, number, number][];
}

export const searchKey = (s: string) =>
  s
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim();

export function parseTowns(file: TownFile): Town[] {
  const display = new Intl.DisplayNames(['en'], { type: 'region' });
  const countryNames = file.countries.map((code) => {
    try {
      return display.of(code) ?? code;
    } catch {
      return code;
    }
  });
  return file.towns.map(([name, c, r, lat, lon, population]) => ({
    name,
    country: countryNames[c],
    region: file.regions[r],
    lat,
    lon,
    population,
    key: searchKey(name),
  }));
}

/**
 * Exact matches first, then prefixes; `towns` is already ordered by population.
 * Text after a comma narrows by region or country: "paris, texas".
 */
export function searchTowns(towns: Town[], query: string, limit = 12): Town[] {
  const [name, ...rest] = query.split(',').map(searchKey);
  if (name.length < 2) return [];
  const qualifier = rest.join(' ').trim();
  const exact: Town[] = [];
  const prefix: Town[] = [];
  for (const town of towns) {
    if (!town.key.startsWith(name)) continue;
    if (qualifier && !searchKey(`${town.region} ${town.country}`).includes(qualifier)) continue;
    if (town.key === name) exact.push(town);
    else if (prefix.length < limit) prefix.push(town);
  }
  return [...exact, ...prefix].slice(0, limit);
}
