import { afterEach, describe, expect, it, vi } from 'vitest';
import type { NodeShape, ShapeParams, Size2 } from '../../types';
import {
  buildShapePath,
  footprintOutline,
  outlineBounds,
  pointInOutline,
  shapeBoundaryPoint,
  shapeOutline,
} from './shapes';

const origin = { x: 0, y: 0 };
const size100 = { w: 100, h: 100 };

/** Minimal stand-in for Path2D (Node has none): records which drawing calls were made. */
class RecordingPath {
  calls: string[] = [];
  moveTo() { this.calls.push('moveTo'); }
  lineTo() { this.calls.push('lineTo'); }
  closePath() { this.calls.push('closePath'); }
  rect() { this.calls.push('rect'); }
  ellipse() { this.calls.push('ellipse'); }
  arcTo() { this.calls.push('arcTo'); }
  bezierCurveTo() { this.calls.push('bezierCurveTo'); }
}

afterEach(() => vi.unstubAllGlobals());

describe('shapeOutline', () => {
  it('builds each shape from the box it is given', () => {
    expect(shapeOutline('circle', { x: 10, y: 20 }, { w: 100, h: 40 }, {})).toEqual({ kind: 'ellipse', cx: 10, cy: 20, rx: 20, ry: 20 }); // circle = smaller side
    expect(shapeOutline('ellipse', origin, { w: 100, h: 40 }, {})).toEqual({ kind: 'ellipse', cx: 0, cy: 0, rx: 50, ry: 20 });
    expect(shapeOutline('rect', origin, { w: 100, h: 40 }, {})).toEqual({ kind: 'rect', x: -50, y: -20, w: 100, h: 40, r: 0 });
    expect(shapeOutline('none', origin, size100, {})).toEqual({ kind: 'none' });
  });

  it('clamps corner radius, side counts and star ratio', () => {
    expect(shapeOutline('roundRect', origin, size100, { cornerRadius: 999 })).toMatchObject({ r: 50 });
    expect(shapeOutline('roundRect', origin, size100, {})).toMatchObject({ r: 20 }); // 20% default
    const sides = (n: number) => (shapeOutline('polygon', origin, size100, { sides: n }) as { points: unknown[] }).points.length;
    expect([sides(1), sides(5), sides(500)]).toEqual([3, 5, 64]);
    const star = shapeOutline('star', origin, size100, { sides: 6, innerRadiusRatio: 0.5 }) as { points: Array<{ x: number; y: number }> };
    expect(star.points).toHaveLength(12); // alternating tips and notches
    expect(Math.hypot(star.points[0].x, star.points[0].y)).toBeCloseTo(50);
    expect(Math.hypot(star.points[1].x, star.points[1].y)).toBeCloseTo(25);
  });

  it('survives hostile sizes', () => {
    for (const w of [-10, Number.NaN, Infinity, 0]) {
      expect(() => shapeOutline('roundRect', origin, { w, h: w }, {})).not.toThrow();
      expect(() => shapeBoundaryPoint('star', origin, { w, h: w }, {}, { x: 5, y: 5 })).not.toThrow();
    }
  });

  it('gives an invisible shape a hit box via its footprint', () => {
    const frame = { shape: 'none' as const, params: {}, center: origin, size: size100 };
    expect(pointInOutline(footprintOutline(frame), { x: 40, y: 40 })).toBe(true);
    expect(outlineBounds(shapeOutline('none', origin, size100, {}))).toBeNull();
  });
});

describe('pointInOutline', () => {
  it('cuts the corners of a rounded rectangle', () => {
    const outline = shapeOutline('roundRect', origin, size100, { cornerRadius: 20 });
    expect(pointInOutline(outline, { x: 49, y: 0 })).toBe(true);
    expect(pointInOutline(outline, { x: 49, y: 49 })).toBe(false);
    expect(pointInOutline(outline, { x: 40, y: 40 })).toBe(true);
    expect(pointInOutline(shapeOutline('rect', origin, size100, {}), { x: 49, y: 49 })).toBe(true);
  });

  it('respects the notches of a star and the slopes of a triangle', () => {
    const star = shapeOutline('star', origin, size100, {});
    const between = -Math.PI / 2 + Math.PI / 5; // direction of a notch
    const at = (radius: number) => ({ x: Math.cos(between) * radius, y: Math.sin(between) * radius });
    expect(pointInOutline(star, at(20))).toBe(true);
    expect(pointInOutline(star, at(40))).toBe(false);
    expect(pointInOutline(star, { x: 0, y: -45 })).toBe(true); // tip

    const triangle = shapeOutline('triangle', origin, size100, {});
    expect(pointInOutline(triangle, { x: 0, y: 40 })).toBe(true);
    expect(pointInOutline(triangle, { x: -45, y: -40 })).toBe(false);
  });

  it('is false for degenerate outlines', () => {
    expect(pointInOutline(shapeOutline('ellipse', origin, { w: 0, h: 50 }, {}), origin)).toBe(false);
    expect(pointInOutline({ kind: 'none' }, origin)).toBe(false);
  });
});

describe('shapeBoundaryPoint', () => {
  const at = (shape: NodeShape, target: { x: number; y: number }, size: Size2 = size100, params: ShapeParams = {}) =>
    shapeBoundaryPoint(shape, origin, size, params, target);

  it('lands on the known outline points', () => {
    expect(at('circle', { x: 500, y: 0 })).toEqual({ x: 50, y: 0 });
    const diagonal = at('circle', { x: 3, y: 3 });
    expect(diagonal.x).toBeCloseTo(50 / Math.SQRT2);
    expect(diagonal.y).toBeCloseTo(50 / Math.SQRT2);

    expect(at('rect', { x: 10, y: 0 }, { w: 100, h: 50 })).toEqual({ x: 50, y: 0 });
    expect(at('rect', { x: 1, y: 1 }, { w: 100, h: 50 })).toEqual({ x: 25, y: 25 }); // exits through the long side first

    const corner = at('roundRect', { x: 1, y: 1 }, size100, { cornerRadius: 20 });
    expect(corner.x).toBeCloseTo(30 + 20 / Math.SQRT2); // corner circle centered (30, 30), radius 20
    expect(corner.y).toBeCloseTo(30 + 20 / Math.SQRT2);

    const diamond = at('diamond', { x: 1, y: 1 });
    expect(diamond.x).toBeCloseTo(25);
    expect(diamond.y).toBeCloseTo(25);

    expect(at('triangle', { x: 0, y: 9 })).toEqual({ x: 0, y: 50 }); // base
    expect(at('triangle', { x: 0, y: -9 }).y).toBeCloseTo(-50); // apex
    expect(at('hexagon', { x: 1, y: 0 }).x).toBeCloseTo(50); // corner
  });

  it('points right when the target is the center, and stays at the center for an invisible shape', () => {
    expect(at('circle', origin)).toEqual({ x: 50, y: 0 });
    expect(at('none', { x: 9, y: 9 })).toEqual(origin);
  });

  it('puts the attachment point exactly on the outline for every shape, size and direction', () => {
    const cases: Array<[NodeShape, Size2, ShapeParams]> = [
      ['circle', { w: 80, h: 80 }, {}],
      ['ellipse', { w: 160, h: 50 }, {}],
      ['rect', { w: 120, h: 40 }, {}],
      ['roundRect', { w: 120, h: 60 }, { cornerRadius: 25 }],
      ['roundRect', { w: 60, h: 60 }, { cornerRadius: 999 }], // a pill / circle
      ['diamond', { w: 100, h: 60 }, {}],
      ['triangle', { w: 90, h: 70 }, {}],
      ['hexagon', { w: 110, h: 80 }, {}],
      ['polygon', { w: 100, h: 100 }, { sides: 7 }],
      ['star', { w: 100, h: 100 }, { sides: 5, innerRadiusRatio: 0.4 }],
      ['star', { w: 140, h: 60 }, { sides: 8 }],
    ];
    for (const [shape, size, params] of cases) {
      const outline = shapeOutline(shape, origin, size, params);
      for (let degrees = 0; degrees < 360; degrees += 7) {
        const angle = (degrees * Math.PI) / 180;
        const p = shapeBoundaryPoint(shape, origin, size, params, { x: Math.cos(angle) * 500, y: Math.sin(angle) * 500 });
        const inside = { x: p.x * 0.995, y: p.y * 0.995 };
        const outside = { x: p.x * 1.005, y: p.y * 1.005 };
        expect(pointInOutline(outline, inside), `${shape} ${degrees} deg: just inside`).toBe(true);
        expect(pointInOutline(outline, outside), `${shape} ${degrees} deg: just outside`).toBe(false);
      }
    }
  });
});

describe('buildShapePath', () => {
  it('draws each outline kind with the matching Path2D calls', () => {
    vi.stubGlobal('Path2D', RecordingPath);
    const calls = (shape: NodeShape, params: ShapeParams = {}) => (buildShapePath(shape, origin, size100, params) as unknown as RecordingPath).calls;

    expect(calls('circle')).toEqual(['ellipse']);
    expect(calls('rect')).toEqual(['rect']);
    expect(calls('roundRect', { cornerRadius: 10 })).toEqual(['moveTo', 'arcTo', 'arcTo', 'arcTo', 'arcTo', 'closePath']);
    expect(calls('diamond')).toEqual(['moveTo', 'lineTo', 'lineTo', 'lineTo', 'closePath']);
    expect(calls('none')).toEqual([]);
  });
});
