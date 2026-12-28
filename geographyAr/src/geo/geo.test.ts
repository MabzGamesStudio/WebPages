import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { parseCountries } from './countries';
import { findRegion, makeRegion, type PolygonEntry } from './regions';
import { DEFAULT_LAYERS, layersAt, MILE } from './layers';
import { assembleRings, parseOverpass } from './townBorders';
import { createIosCompass } from '../sensors/compass';
import { mergeSpans, regionAt, regionRing } from './ring';
import { azEl, destination, geodesic, horizonDip, horizonDistance, toEnu } from './wgs84';
import { poseFromEuler, rotateHeading } from '../sensors/orientationMath';
import { makeView, project } from '../ar/projection';

const atlas = JSON.parse(readFileSync(new URL('../../public/data/countries-10m.json', import.meta.url), 'utf8'));
const { countries } = parseCountries(atlas);
const at = (lat: number, lon: number) => findRegion(countries, lat, lon)?.name ?? null;

describe('earth geometry', () => {
  it('has the textbook horizon', () => {
    expect(horizonDistance(1.7) / 1000).toBeCloseTo(4.65, 1);
    expect(horizonDip(10_000)).toBeCloseTo(3.2, 1);
  });

  it('points a quarter of the way round the world 45 degrees into the ground', () => {
    const { az, el } = azEl(toEnu({ lat: 0, lon: 0, height: 0 }, 0, 90));
    expect(az).toBeCloseTo(90, 5);
    expect(el).toBeCloseTo(-45, 1);
  });

  it('round-trips bearing and distance', () => {
    const origin = { lat: 40.7, lon: -74 };
    const g = geodesic(origin, destination(origin, 63, 3_000_000));
    expect(g.bearing).toBeCloseTo(63, 5);
    expect(g.distance).toBeCloseTo(3_000_000, 0);
  });
});

describe('countries', () => {
  it('locates points, including awkward ones', () => {
    expect(at(48.85, 2.35)).toBe('France');
    expect(at(41.88, -87.63)).toBe('United States of America');
    expect(at(66, -175)).toBe('Russia'); // east of the antimeridian
    expect(at(64, 100)).toBe('Russia');
    expect(at(-85, 20)).toBe('Antarctica');
    expect(at(-17.8, 178)).toBe('Fiji');
    expect(at(0, -30)).toBeNull();
    expect(at(-29.6, 28.2)).toBe('Lesotho'); // an enclave
  });

  it('keeps a span that crosses north in one piece', () => {
    const c = countries[0];
    const spans = mergeSpans([c, null, null, c]);
    expect(spans).toHaveLength(1);
    expect(spans[0].to - spans[0].from).toBe(180);
  });
});

const read = (file: string) =>
  JSON.parse(readFileSync(new URL(`../../public/data/regions/${file}`, import.meta.url), 'utf8'));
const usa = (read('admin1/USA.json').states as PolygonEntry[]).map((s, i) =>
  makeRegion(`s${i}`, 'state', s.name, s.polygons),
);
const water = (read('water.json') as (PolygonEntry & { type: string })[]).map((w, i) => ({
  type: w.type,
  region: makeRegion(`w${i}`, 'water', w.name, w.polygons),
}));
const sources = {
  town: [],
  state: usa,
  country: countries,
  lakes: water.filter((w) => w.type === 'lake').map((w) => w.region),
  seas: water
    .filter((w) => w.type === 'sea')
    .map((w) => w.region)
    .sort((a, b) => a.area - b.area),
};
const name = (lat: number, lon: number, radius: number, showWater = true) =>
  regionAt({ lat, lon }, layersAt(DEFAULT_LAYERS, radius), sources, showWater)?.name ?? null;

describe('layers', () => {
  it('picks towns, then states, then countries by distance', () => {
    expect(layersAt(DEFAULT_LAYERS, 10 * MILE)[0]).toBe('town');
    expect(layersAt(DEFAULT_LAYERS, 300 * MILE)[0]).toBe('state');
    expect(layersAt(DEFAULT_LAYERS, 3000 * MILE)).toEqual(['country']);
  });

  it('honours an excluded layer', () => {
    const layers = { ...DEFAULT_LAYERS, state: { ...DEFAULT_LAYERS.state, on: false } };
    expect(layersAt(layers, 10 * MILE)).toEqual(['town', 'country']);
    expect(layersAt(layers, 300 * MILE)).toEqual(['country']);
  });

  it('names states, falls back to countries and names water', () => {
    expect(name(39.95, -75.17, 80 * MILE)).toBe('Pennsylvania');
    expect(name(39.95, -75.17, 3000 * MILE)).toBe('United States of America');
    expect(name(45.5, -73.57, 300 * MILE)).toBe('Canada'); // no states stored
    expect(name(43.5, -87, 300 * MILE)).toBe('Lake Michigan');
    expect(name(39, -70, 300 * MILE)).toBe('North Atlantic Ocean');
    expect(name(39, -70, 300 * MILE, false)).toBeNull();
  });

  it('leaves no gap in a ring that crosses the sea', () => {
    const spans = regionRing({ lat: 40.71, lon: -74 }, 200 * MILE, ['state', 'country'], sources, true);
    const total = spans.reduce((sum, s) => sum + s.to - s.from, 0);
    expect(total).toBeCloseTo(360, 5);
    const names = spans.map((s) => s.region.name);
    expect(names).toContain('Massachusetts');
    expect(names.some((n) => n.includes('Atlantic'))).toBe(true);
  });
});

describe('town borders', () => {
  const geometry = (...p: [number, number][]) => p.map(([lon, lat]) => ({ lat, lon }));

  it('joins boundary ways drawn in either direction', () => {
    const rings = assembleRings([
      [
        [0, 0],
        [1, 0],
      ],
      [
        [1, 1],
        [1, 0],
      ],
      [
        [1, 1],
        [0, 0],
      ],
    ]);
    expect(rings).toHaveLength(1);
    expect(rings[0][0]).toEqual(rings[0][rings[0].length - 1]);
  });

  it('reads an Overpass response', () => {
    const towns = parseOverpass({
      elements: [
        {
          type: 'relation',
          id: 1,
          tags: { name: 'Squareton', admin_level: '8' },
          members: [
            { type: 'way', ref: 10, role: 'outer' },
            { type: 'way', ref: 11, role: 'outer' },
          ],
        },
        { type: 'way', id: 10, geometry: geometry([0, 0], [1, 0], [1, 1]) },
        { type: 'way', id: 11, geometry: geometry([1, 1], [0, 1], [0, 0]) },
      ],
    });
    expect(towns).toMatchObject([{ name: 'Squareton', level: 8 }]);
    expect(towns[0].rings[0]).toHaveLength(5);
  });
});

describe('iOS compass', () => {
  it('replaces an upright first guess with the first flat reading', () => {
    const compass = createIosCompass();
    expect(compass(0, 90, 270).trusted).toBe(false); // flipped while upright
    const settled = compass(0, 30, 90);
    expect(settled.trusted).toBe(true);
    expect(-settled.alpha).toBeCloseTo(90);
  });

  it('jumps when the zero point moves', () => {
    const compass = createIosCompass();
    compass(0, 30, 90);
    let out = compass(0, 30, 90);
    for (let i = 0; i < 40; i++) out = compass(0, 30, 200);
    expect((-out.alpha + 360) % 360).toBeCloseTo(200);
  });
});

describe('camera', () => {
  it('looks north when the phone is held upright with alpha 0', () => {
    const pose = poseFromEuler(0, 90, 0, 0);
    expect(azEl(pose.forward).az).toBeCloseTo(0);
    expect(pose.right[0]).toBeCloseTo(1);
    expect(pose.up[2]).toBeCloseTo(1);
  });

  it('follows the W3C sign of alpha and a heading correction', () => {
    expect(azEl(poseFromEuler(90, 90, 0, 0).forward).az).toBeCloseTo(270);
    expect(azEl(rotateHeading(poseFromEuler(0, 90, 0, 0), 12).forward).az).toBeCloseTo(12);
  });

  it('stays level in landscape', () => {
    const pose = poseFromEuler(90, 0, -90, 90);
    expect(azEl(pose.forward).az).toBeCloseTo(0);
    expect(pose.up[2]).toBeCloseTo(1);
    expect(pose.right[0]).toBeCloseTo(1);
  });

  it('puts the edge of the field of view at the edge of the frame', () => {
    const view = makeView(poseFromEuler(0, 90, 0, 0), 400, 800, 60);
    const top = project(view, [0, Math.cos(Math.PI / 6), Math.sin(Math.PI / 6)])!;
    expect(top.y).toBeCloseTo(0, 5);
  });
});
