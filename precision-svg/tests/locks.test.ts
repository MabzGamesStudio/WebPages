import { describe, expect, it } from 'vitest';
import { v, dist, angleOf, deg } from '../src/geom/vec';
import { createShape, defaultStroke, transformShape } from '../src/model/shapes';
import { enforceShape } from '../src/model/locks';
import { translation, scaling } from '../src/geom/matrix';
import type { Shape } from '../src/model/types';

const style = { fills: [], stroke: defaultStroke() };
const lock = <T extends Shape>(s: T, ...keys: string[]): T => ({ ...s, fieldLocks: keys });
type Line = Extract<Shape, { type: 'line' }>;

describe('field locks', () => {
  const l = createShape({ type: 'line', p1: v(0, 0), p2: v(10, 0) }, style) as Line;

  it('keeps a length while either end is dragged', () => {
    const s = lock(l, 'length');
    const a = enforceShape(s, { ...s, p2: v(0, 50) }) as Line;
    expect(a.p1).toEqual(v(0, 0));
    expect(dist(a.p1, a.p2)).toBeCloseTo(10, 9);
    expect(deg(angleOf(a.p1, a.p2))).toBeCloseTo(90, 9);
    const b = enforceShape(s, { ...s, p1: v(10, 30) }) as Line;
    expect(b.p2).toEqual(v(10, 0));
    expect(dist(b.p1, b.p2)).toBeCloseTo(10, 9);
  });
  it('solves two locks together', () => {
    const s = lock(l, 'length', 'p1.x', 'p1.y');
    const a = enforceShape(s, transformShape(s, translation(5, 7))) as Line;
    expect(a.p1.x).toBeCloseTo(0, 6);
    expect(a.p1.y).toBeCloseTo(0, 6);
    expect(dist(a.p1, a.p2)).toBeCloseTo(10, 6);
  });
  it('refuses a change that contradicts a lock', () => {
    const s = lock(createShape({ type: 'circle', c: v(0, 0), r: 5 }, style), 'r');
    const scaled = enforceShape(s, transformShape(s, scaling(2, 2)));
    expect(scaled.type === 'circle' && scaled.r).toBe(5);
    const conflicting = lock(l, 'length', 'p1.x', 'p1.y', 'p2.x', 'p2.y');
    expect(enforceShape(conflicting, { ...conflicting, p2: v(3, 3) })).toEqual(conflicting);
  });
  it('keeps the dragged rectangle edge behaviour with a locked width', () => {
    const r = lock(createShape({ type: 'rect', c: v(50, 50), w: 100, h: 100, radius: 0, rotation: 0 }, style), 'w');
    const out = enforceShape(r, { ...r, c: v(75, 75), w: 150, h: 150 } as Shape);
    expect(out.type === 'rect' && [out.w, out.h, out.c.x]).toEqual([100, 150, 50]);
  });
  it('holds style values and lets other things change', () => {
    const s = lock(l, 'stroke.width');
    const out = enforceShape(s, { ...s, stroke: { ...s.stroke, width: 9, color: '#ff0000' } });
    expect(out.stroke.width).toBe(2);
    expect(out.stroke.color).toBe('#ff0000');
  });
});
