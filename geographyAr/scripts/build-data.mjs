// Turns the npm geodata packages into the static files the app fetches.
import { copyFileSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const out = new URL('../public/data/', import.meta.url);
mkdirSync(out, { recursive: true });

for (const file of ['countries-10m.json', 'countries-50m.json', 'countries-110m.json']) {
  copyFileSync(require.resolve(`world-atlas/${file}`), new URL(file, out));
}

const cities = require('all-the-cities');
const admin1 = JSON.parse(readFileSync(new URL('../node_modules/cities.json/admin1.json', import.meta.url)));
const regionNames = new Map(admin1.map((a) => [a.code, a.name]));

const countries = [];
const regions = [''];
const indexOf = (list, map, value) => {
  if (!map.has(value)) map.set(value, list.push(value) - 1);
  return map.get(value);
};
const countryMap = new Map();
const regionMap = new Map([['', 0]]);

// Row: [name, countryIndex, regionIndex, lat, lon, population]
const towns = cities
  .filter((c) => c.name && c.featureCode !== 'PPLX') // PPLX = a district inside another town
  .sort((a, b) => b.population - a.population)
  .map((c) => [
    c.name,
    indexOf(countries, countryMap, c.country),
    indexOf(regions, regionMap, regionNames.get(`${c.country}.${c.adminCode}`) ?? ''),
    c.loc.coordinates[1],
    c.loc.coordinates[0],
    c.population,
  ]);

writeFileSync(new URL('towns.json', out), JSON.stringify({ countries, regions, towns }));
console.log(`data: ${towns.length} towns, borders copied`);
