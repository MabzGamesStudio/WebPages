import { describe, expect, it } from 'vitest';
import { v } from '../src/geom/vec';
import { line, arc } from '../src/geom/segment';
import { createShape, defaultStroke, toPaths } from '../src/model/shapes';
import { extrude, pickHandle } from '../src/model/extend';
import { trim } from '../src/model/ops';
import type { Geometry, Shape } from '../src/model/types';

const make = (g: Geometry) => createShape(g, { fills: [], stroke: defaultStroke() });
const rect = () => make({ type: 'rect', c: v(50, 50), w: 100, h: 100, radius: 0, rotation: 0 });
const run = (s: Shape, pick: { x: number; y: number }, target: Parameters<typeof extrude>[2], others = [] as ReturnType<typeof line>[]) =>
  extrude(s, pickHandle(s, pick)!, target, others) as any;

describe('trim', () => {
  it('removes a single rectangle edge', () => {
    const out = trim(rect(), [], v(50, 0))!;
    expect(out).toHaveLength(1);
    expect(toPaths(out[0])[0].segs).toHaveLength(3);
    expect(toPaths(out[0])[0].closed).toBe(false);
  });
  it('removes only the piece of an edge between crossings', () => {
    const cut = [30, 70].map((x) => make({ type: 'line', p1: v(x, -10), p2: v(x, 10) }));
    const out = trim(rect(), cut, v(50, 0))!;
    expect(toPaths(out[0]).flatMap((p) => p.segs)).toHaveLength(5);
  });
});

describe('extrude', () => {
  const l = () => make({ type: 'line', p1: v(0, 0), p2: v(10, 0) });
  it('extends a line to a point, a curve and the next intersection', () => {
    expect(run(l(), v(9, 0), { p: v(40, 7) }).p2).toEqual(v(40, 0));
    expect(run(l(), v(9, 0), { p: v(50, 30), curve: line(v(50, 10), v(50, 40)) }).p2.x).toBeCloseTo(50, 9);
    expect(run(l(), v(9, 0), null, [line(v(80, -5), v(80, 5)), line(v(30, -5), v(30, 5))]).p2.x).toBeCloseTo(30, 9);
    expect(run(l(), v(1, 0), { p: v(-20, 0) }).p1.x).toBeCloseTo(-20, 9);
    expect(run(l(), v(9, 0), { p: v(0, 5), curve: line(v(-10, 5), v(10, 5)) })).toBeNull();
  });
  it('extends an arc to a line', () => {
    const a = make({ type: 'arc', c: v(0, 0), r: 10, start: 0, sweep: 45 });
    const out = run(a, v(7, 7), { p: v(-10, 0), curve: line(v(-20, 0), v(-5, 0)) });
    expect(out.sweep).toBeCloseTo(180, 8);
    expect(out.start).toBeCloseTo(0, 8);
  });
  it('pushes a rectangle side to a point, a line and an arc', () => {
    const a = run(rect(), v(100, 50), { p: v(160, 0) });
    expect([a.w, a.h, a.c.x]).toEqual([160, 100, 80]);
    const b = run(rect(), v(50, 100), { p: v(50, 140), curve: line(v(0, 130), v(100, 150)) });
    expect(b.h).toBeCloseTo(130, 8);
    const c = run(rect(), v(100, 50), { p: v(150, 50), curve: arc(v(200, 50), 40, Math.PI / 2, Math.PI) });
    expect(c.w).toBeCloseTo(160, 8);
    const d = run(rect(), v(100, 50), null, [line(v(130, 0), v(130, 100))]);
    expect(d.w).toBeCloseTo(130, 8);
  });
  it('pushes a side of a closed path, keeping neighbours on their lines', () => {
    const quad = [v(0, 0), v(100, 0), v(80, 50), v(20, 50)];
    const s = make({ type: 'path', paths: [{ closed: true, segs: quad.map((p, i) => line(p, quad[(i + 1) % 4])) }] });
    const out = run(s, v(50, 50), { p: v(50, 75) });
    const bottom = out.paths[0].segs[2];
    expect(bottom.a.x).toBeCloseTo(70, 8);
    expect(bottom.b.x).toBeCloseTo(30, 8);
    expect(bottom.a.y).toBeCloseTo(75, 8);
  });
});
