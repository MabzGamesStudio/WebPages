import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { findCountry, parseCountries } from './countries';
import { countryRing, mergeSpans } from './ring';
import { azEl, destination, geodesic, horizonDip, horizonDistance, toEnu } from './wgs84';
import { poseFromEuler, rotateHeading } from '../sensors/orientationMath';
import { makeView, project } from '../ar/projection';

const atlas = JSON.parse(readFileSync(new URL('../../public/data/countries-10m.json', import.meta.url), 'utf8'));
const { countries } = parseCountries(atlas);
const at = (lat: number, lon: number) => findCountry(countries, lat, lon)?.name ?? null;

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

  it('builds a ring with the neighbours of New York', () => {
    const names = countryRing({ lat: 40.71, lon: -74 }, 600_000, countries).map((s) => s.country.name);
    expect(names).toContain('Canada');
    expect(names).toContain('United States of America');
  });

  it('keeps a span that crosses north in one piece', () => {
    const c = countries[0];
    const spans = mergeSpans([c, null, null, c]);
    expect(spans).toHaveLength(1);
    expect(spans[0].to - spans[0].from).toBe(180);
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
