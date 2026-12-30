import { describe, expect, it } from 'vitest';
import { v, dist } from '../src/geom/vec';
import { signedArea } from '../src/geom/region';
import { length, nearest, pointAt, SubPath } from '../src/geom/segment';
import { booleanOp } from '../src/geom/boolean';
import { offsetPaths } from '../src/geom/offset';
import { insidePaths } from '../src/geom/inside';
import { createShape, defaultStroke, toPaths, transformShape } from '../src/model/shapes';
import { makeRegion, syncFills, cloneShapes } from '../src/model/fills';
import { translation, rotation } from '../src/geom/matrix';
import type { Doc, Shape } from '../src/model/types';

const style = { fills: [], stroke: defaultStroke() };
const circle = (x: number, y: number, r: number) => createShape({ type: 'circle', c: v(x, y), r }, style);
const rect = (x: number, y: number, w: number, h: number) => createShape({ type: 'rect', c: v(x, y), w, h, radius: 0, rotation: 0 }, style);
/** Filled area of an even-odd result. */
const area = (paths: SubPath[]) => paths.reduce((total, p, i) => {
  const probe = pointAt(p.segs[0], 0.5);
  const depth = paths.filter((o, j) => j !== i && insidePaths([o], probe)).length;
  return total + (depth % 2 ? -1 : 1) * Math.abs(signedArea(p.segs));
}, 0);

const lens = 2 * 100 * Math.acos(0.5) - 5 * Math.sqrt(300);
const disc = Math.PI * 100;

describe('booleans', () => {
  const two = [toPaths(circle(0, 0, 10)), toPaths(circle(10, 0, 10))];
  it('combines circles with exact arcs', () => {
    expect(area(booleanOp(two, 'union'))).toBeCloseTo(2 * disc - lens, 6);
    expect(area(booleanOp(two, 'subtract'))).toBeCloseTo(disc - lens, 6);
    expect(area(booleanOp(two, 'intersect'))).toBeCloseTo(lens, 6);
    expect(area(booleanOp(two, 'exclude'))).toBeCloseTo(2 * (disc - lens), 6);
    expect(booleanOp(two, 'union')[0].segs.every((s) => s.k === 'A')).toBe(true);
  });
  it('handles holes, shared edges and disjoint inputs', () => {
    expect(area(booleanOp([toPaths(rect(0, 0, 40, 40)), toPaths(circle(0, 0, 10))], 'subtract'))).toBeCloseTo(1600 - disc, 6);
    const joined = booleanOp([toPaths(rect(5, 5, 10, 10)), toPaths(rect(15, 5, 10, 10))], 'union');
    expect(joined).toHaveLength(1);
    expect(joined[0].segs).toHaveLength(4);
    expect(area(joined)).toBeCloseTo(200, 8);
    expect(booleanOp([toPaths(circle(0, 0, 5)), toPaths(circle(100, 0, 5))], 'intersect')).toHaveLength(0);
  });
});

describe('offset', () => {
  const square = toPaths(rect(0, 0, 20, 20));
  it('grows and shrinks outlines', () => {
    expect(area(offsetPaths(square, 5, 'miter'))).toBeCloseTo(900, 4);
    expect(area(offsetPaths(square, 5, 'round'))).toBeCloseTo(400 + 400 + Math.PI * 25, 4);
    expect(area(offsetPaths(square, -5, 'round'))).toBeCloseTo(100, 4);
    expect(offsetPaths(square, -15)).toHaveLength(0);
  });
  it('stays at the requested distance from concave and curved outlines', () => {
    const shapes: Shape[] = [
      createShape({ type: 'polygon', c: v(0, 0), r: 100, inner: 40, sides: 5, rotation: 0, star: true, corner: 0 }, style),
      createShape({ type: 'ellipse', c: v(0, 0), rx: 100, ry: 50, rotation: 20 }, style),
    ];
    for (const shape of shapes) {
      for (const d of [12, -8]) {
        const source = toPaths(shape);
        const out = offsetPaths(source, d);
        expect(out.length).toBeGreaterThan(0);
        for (const g of out.flatMap((p) => p.segs)) {
          if (length(g) < 1e-3) continue;
          const m = pointAt(g, 0.5);
          expect(Math.min(...source.flatMap((p) => p.segs).map((s) => nearest(s, m).d))).toBeCloseTo(Math.abs(d), 2);
        }
      }
    }
  });
  it('offsets an open polyline to one side', () => {
    const path: SubPath[] = [{ closed: false, segs: [{ k: 'L', a: v(0, 0), b: v(100, 0) }, { k: 'L', a: v(100, 0), b: v(100, 100) }] }];
    const [out] = offsetPaths(path, 10);
    expect(out.segs).toHaveLength(2);
    expect(dist(pointAt(out.segs[0], 1), v(90, 10))).toBeLessThan(1e-6);
  });
});

describe('linked fills', () => {
  const board = { width: 200, height: 200, background: '#ffffff', transparent: false };
  const build = (p: { x: number; y: number }) => {
    const a = circle(0, 0, 10), b = circle(10, 0, 10);
    const found = makeRegion({ artboard: board, shapes: [a, b] }, p)!;
    const fill = createShape({ type: 'path', ...found }, style);
    return { a, b, fill, doc: { artboard: board, shapes: [fill, a, b] } as Doc };
  };
  const paths = (doc: Doc) => (doc.shapes[0] as Extract<Shape, { type: 'path' }>).paths;
  const edit = (doc: Doc, id: string, fn: (s: Shape) => Shape) => {
    const next = { ...doc, shapes: doc.shapes.map((s) => (s.id === id ? fn(s) : s)) };
    return syncFills(doc, doc, next);
  };

  it('follows a radius change and keeps to the same side', () => {
    const { a, doc } = build(v(-5, 0));
    const out = edit(doc, a.id, (s) => ({ ...s, r: 12 }) as Shape);
    expect(insidePaths(paths(out), v(-11, 0))).toBe(true);
    expect(insidePaths(paths(out), v(5, 0))).toBe(false);
  });
  it('empties when the overlap disappears and returns when it closes again', () => {
    const { b, doc } = build(v(5, 0));
    const apart = edit(doc, b.id, (s) => transformShape(s, translation(100, 0)));
    expect(paths(apart)).toHaveLength(0);
    const back = edit(apart, b.id, (s) => transformShape(s, translation(-95, 0)));
    expect(insidePaths(paths(back), v(8, 0))).toBe(true);
  });
  it('survives moving and rotating everything together', () => {
    const { doc } = build(v(15, 0));
    const next = { ...doc, shapes: doc.shapes.map((s) => transformShape(transformShape(s, rotation(Math.PI / 2)), translation(300, 40))) };
    const out = syncFills(doc, doc, next);
    expect(Math.abs(signedArea(paths(out)[0].segs))).toBeCloseTo(disc - lens, 6);
    expect(insidePaths(paths(out), v(300, 55))).toBe(true);
  });
  it('detaches when moved alone, and copies relink to copied boundaries', () => {
    const { fill, doc } = build(v(5, 0));
    const out = edit(doc, fill.id, (s) => transformShape(s, translation(1, 1)));
    expect((out.shapes[0] as { link?: unknown }).link).toBeUndefined();
    const copies = cloneShapes(doc.shapes);
    expect((copies[0] as Extract<Shape, { type: 'path' }>).link!.ids).toEqual(expect.arrayContaining([copies[1].id, copies[2].id]));
  });
});
