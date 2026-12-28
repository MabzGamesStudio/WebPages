// Builds the state/province and water-body files from Natural Earth (public domain).
// Their output is committed, so this only needs running to refresh the data:
//   npm run data:regions            (downloads from GitHub)
//   npm run data:regions -- <dir>   (uses .geojson files already in <dir>)
import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const BASE = 'https://raw.githubusercontent.com/nvkelso/natural-earth-vector/master/geojson';
const localDir = process.argv[2];
const out = new URL('../public/data/regions/', import.meta.url);

async function load(name) {
  if (localDir) return JSON.parse(readFileSync(join(localDir, `${name}.geojson`), 'utf8')).features;
  const response = await fetch(`${BASE}/${name}.geojson`);
  if (!response.ok) throw new Error(`${name}: HTTP ${response.status}`);
  return (await response.json()).features;
}

/** Douglas-Peucker line simplification; tolerance in degrees. */
function simplify(points, tolerance) {
  const keep = new Uint8Array(points.length);
  keep[0] = keep[points.length - 1] = 1;
  const stack = [[0, points.length - 1]];
  while (stack.length) {
    const [a, b] = stack.pop();
    const [ax, ay] = points[a];
    const dx = points[b][0] - ax;
    const dy = points[b][1] - ay;
    const length = dx * dx + dy * dy;
    let worst = 0;
    let index = -1;
    for (let i = a + 1; i < b; i++) {
      const [px, py] = points[i];
      const t = length ? Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / length)) : 0;
      const d = Math.hypot(px - ax - t * dx, py - ay - t * dy);
      if (d > worst) {
        worst = d;
        index = i;
      }
    }
    if (worst > tolerance) {
      keep[index] = 1;
      stack.push([a, index], [index, b]);
    }
  }
  return points.filter((_, i) => keep[i]).map(([x, y]) => [+x.toFixed(4), +y.toFixed(4)]);
}

/** All rings of a (multi)polygon, as a list of polygons. */
function polygons(geometry, tolerance) {
  const list = geometry.type === 'Polygon' ? [geometry.coordinates] : geometry.coordinates;
  return list
    .map((rings) => rings.map((ring) => simplify(ring, tolerance)).filter((ring) => ring.length >= 4))
    .filter((rings) => rings.length);
}

rmSync(out, { recursive: true, force: true });
mkdirSync(new URL('admin1/', out), { recursive: true });

const countries = new Map();
for (const f of await load('ne_10m_admin_1_states_provinces')) {
  const { adm0_a3: code, admin, name_en: english, name } = f.properties;
  if (!(english || name) || !f.geometry) continue;
  if (!countries.has(code)) countries.set(code, { code, country: admin, states: [] });
  const shapes = polygons(f.geometry, 0.004);
  if (shapes.length) countries.get(code).states.push({ name: name || english, polygons: shapes });
}

const index = [];
for (const entry of countries.values()) {
  // A single "state" is just the country again.
  if (entry.states.length < 2) continue;
  const text = JSON.stringify(entry);
  writeFileSync(new URL(`admin1/${entry.code}.json`, out), text);
  index.push({ code: entry.code, country: entry.country, count: entry.states.length, bytes: Buffer.byteLength(text) });
}
index.sort((a, b) => a.country.localeCompare(b.country));
writeFileSync(new URL('index.json', out), JSON.stringify(index));

const water = [];
const add = (features, type, tolerance) => {
  for (const f of features) {
    let name = f.properties.name || f.properties.name_en;
    // Lakes are sometimes listed as just "Michigan".
    if (name && type === 'lake') {
      const english = f.properties.name_en;
      if (english && /lake|sea|reservoir/i.test(english)) name = english;
      else if (!/lake|sea|reservoir|lago|lac |see$/i.test(name)) name = `Lake ${name}`;
    }
    if (!name || !f.geometry) continue;
    const shapes = polygons(f.geometry, tolerance);
    // Natural Earth writes some ocean names in capitals.
    const tidy = name === name.toUpperCase() ? name.toLowerCase().replace(/\b\w/g, (c) => c.toUpperCase()) : name;
    if (shapes.length) water.push({ name: tidy, type, polygons: shapes });
  }
};
add(await load('ne_10m_geography_marine_polys'), 'sea', 0.02);
add(
  (await load('ne_10m_lakes')).filter((f) => f.properties.scalerank <= 8),
  'lake',
  0.004,
);
writeFileSync(new URL('water.json', out), JSON.stringify(water));
console.log(`regions: ${index.length} countries with states, ${water.length} water bodies`);
