import { describe, expect, it } from 'vitest';
import { fitToBounds, panBy, partScale, screenToWorld, visibleWorldRect, worldToScreen, zoomAt } from './viewport';

const limits = { min: 0.1, max: 8 };

describe('viewport transforms', () => {
  it('converts between world and screen and back', () => {
    const v = { x: 40, y: -20, zoom: 2.5 };
    const world = { x: 13, y: -7 };
    expect(worldToScreen(v, world)).toEqual({ x: 72.5, y: -37.5 });
    const back = screenToWorld(v, worldToScreen(v, world));
    expect(back.x).toBeCloseTo(13);
    expect(back.y).toBeCloseTo(-7);
  });

  it('pans by a screen delta', () => {
    expect(panBy({ x: 1, y: 2, zoom: 3 }, { x: 10, y: -4 })).toEqual({ x: 11, y: -2, zoom: 3 });
  });

  it('computes the visible world rectangle', () => {
    expect(visibleWorldRect({ x: -100, y: 50, zoom: 2 }, { w: 800, h: 600 })).toEqual({ x: 50, y: -25, w: 400, h: 300 });
  });
});

describe('zoomAt', () => {
  it('keeps the world point under the anchor fixed', () => {
    const v = { x: 30, y: 10, zoom: 1 };
    const anchor = { x: 200, y: 120 };
    const before = screenToWorld(v, anchor);
    const next = zoomAt(v, anchor, 1.5, limits);
    expect(next.zoom).toBeCloseTo(1.5);
    const after = screenToWorld(next, anchor);
    expect(after.x).toBeCloseTo(before.x);
    expect(after.y).toBeCloseTo(before.y);
  });

  it('clamps to the limits and stays put once a limit is reached', () => {
    const v = { x: 5, y: 5, zoom: 7 };
    const capped = zoomAt(v, { x: 10, y: 10 }, 10, limits);
    expect(capped.zoom).toBe(8);
    expect(zoomAt(capped, { x: 10, y: 10 }, 2, limits)).toBe(capped); // nothing left to zoom: identical object
    expect(zoomAt({ x: 0, y: 0, zoom: 0.11 }, { x: 0, y: 0 }, 0.01, limits).zoom).toBe(0.1);
  });

  it('ignores factors that are not positive finite numbers', () => {
    const v = { x: 1, y: 2, zoom: 1 };
    for (const factor of [0, -2, Number.NaN, Infinity]) expect(zoomAt(v, { x: 0, y: 0 }, factor, limits)).toBe(v);
  });
});

describe('fitToBounds', () => {
  it('fits and centers the bounds with padding', () => {
    const v = fitToBounds({ x: 100, y: 100, w: 400, h: 200 }, { w: 1000, h: 600 }, 50, limits);
    expect(v.zoom).toBeCloseTo(2.25); // width: 900 / 400 = 2.25, height: 500 / 200 = 2.5 -> the smaller wins
    const center = worldToScreen(v, { x: 300, y: 200 });
    expect(center.x).toBeCloseTo(500);
    expect(center.y).toBeCloseTo(300);
  });

  it('respects the zoom limits and handles zero-size and tiny canvases', () => {
    expect(fitToBounds({ x: 0, y: 0, w: 1, h: 1 }, { w: 1000, h: 1000 }, 0, limits).zoom).toBe(8);
    expect(fitToBounds({ x: 0, y: 0, w: 1e6, h: 1e6 }, { w: 100, h: 100 }, 0, limits).zoom).toBe(0.1);

    const point = fitToBounds({ x: 40, y: 60, w: 0, h: 0 }, { w: 200, h: 100 }, 10, limits);
    expect(point.zoom).toBe(1);
    expect(worldToScreen(point, { x: 40, y: 60 })).toEqual({ x: 100, y: 50 });

    const tiny = fitToBounds({ x: 0, y: 0, w: 100, h: 100 }, { w: 10, h: 10 }, 50, limits);
    expect(Number.isFinite(tiny.zoom) && Number.isFinite(tiny.x)).toBe(true);
  });
});

describe('partScale', () => {
  it('is 1 for parts that scale with the plane and 1/zoom for constant-size parts', () => {
    expect(partScale(true, 4)).toBe(1);
    expect(partScale(false, 4)).toBe(0.25);
    expect(partScale(false, 0)).toBe(1); // never divide by a non-positive zoom
  });
});
