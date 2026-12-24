import { describe, expect, it } from 'vitest';
import { v, TAU } from '../src/geom/vec';
import { line, arc, cubic, arcThrough, length, ellipseCubics, Seg } from '../src/geom/segment';
import { intersect } from '../src/geom/intersect';
import { findRegion, signedArea } from '../src/geom/region';
import { evaluate } from '../src/geom/expr';
import { rotation } from '../src/geom/matrix';
import { parsePath } from '../src/io/pathParse';
import { pathData, toSVG } from '../src/io/svgExport';
import { createShape, defaultStroke, toPaths, transformShape } from '../src/model/shapes';
import { fillet, trim } from '../src/model/ops';

const circle = (x: number, y: number, r: number): Seg[] => [arc(v(x, y), r, 0, Math.PI), arc(v(x, y), r, Math.PI, Math.PI)];
const square = (x: number, y: number, s: number) => [line(v(x, y), v(x + s, y)), line(v(x + s, y), v(x + s, y + s)), line(v(x + s, y + s), v(x, y + s)), line(v(x, y + s), v(x, y))];
const area = (segs: Seg[], p: { x: number; y: number }) => findRegion(segs, p)?.reduce((a, s) => a + signedArea(s.segs), 0);
const style = { fills: [], stroke: defaultStroke() };

describe('expressions', () => {
  it('evaluates math safely', () => {
    expect(evaluate('100/3')).toBeCloseTo(33.333333, 5);
    expect(evaluate('2pi*10')).toBeCloseTo(62.831853, 5);
    expect(evaluate('-2^2')).toBe(-4);
    expect(evaluate('sqrt(2)*sqrt(2)')).toBeCloseTo(2, 12);
    expect(evaluate('alert(1)')).toBeNull();
    expect(evaluate('1/0')).toBeNull();
    expect(evaluate('5 +')).toBeNull();
  });
});

describe('intersections', () => {
  it('finds exact line/circle and circle/circle points', () => {
    expect(intersect(line(v(-20, 0), v(20, 0)), arc(v(0, 0), 10, -0.5, TAU - 0.001)).length).toBeGreaterThanOrEqual(1);
    const hits = intersect(arc(v(0, 0), 10, -Math.PI / 2, Math.PI), arc(v(10, 0), 10, Math.PI / 2, Math.PI));
    expect(hits).toHaveLength(2);
    expect(hits[0].p.x).toBeCloseTo(5, 10);
    expect(Math.abs(hits[0].p.y)).toBeCloseTo(Math.sqrt(75), 10);
  });
  it('handles tangency and Bézier crossings', () => {
    expect(intersect(line(v(-20, 10), v(20, 10)), arc(v(0, 0), 10, 0, Math.PI))).toHaveLength(1);
    const c = cubic(v(0, 0), v(10, 20), v(20, -20), v(30, 0));
    const hits = intersect(c, line(v(-5, 0), v(35, 0)));
    expect(hits.length).toBe(3);
    hits.forEach((h) => expect(h.p.y).toBeCloseTo(0, 6));
  });
});

describe('lengths', () => {
  it('measures arcs exactly and curves accurately', () => {
    expect(length(arc(v(0, 0), 5, 0, Math.PI))).toBeCloseTo(5 * Math.PI, 12);
    const circ = ellipseCubics(v(0, 0), 100, 100, 0, 0, TAU).reduce((a, s) => a + length(s), 0);
    expect(circ).toBeCloseTo(TAU * 100, 2);
    expect(arcThrough(v(10, 0), v(0, 10), v(-10, 0))!.r).toBeCloseTo(10, 12);
    expect(arcThrough(v(0, 0), v(1, 1), v(2, 2))).toBeNull();
  });
});

describe('region fill', () => {
  it('fills a simple square and reports nothing outside', () => {
    expect(area(square(0, 0, 10), v(5, 5))).toBeCloseTo(100, 8);
    expect(findRegion(square(0, 0, 10), v(50, 50))).toBeNull();
  });
  it('fills the lens between two circles with exact arcs', () => {
    const segs = [...circle(0, 0, 10), ...circle(10, 0, 10)];
    const lens = findRegion(segs, v(5, 0))!;
    expect(lens[0].segs.every((s) => s.k === 'A')).toBe(true);
    const exact = 2 * 100 * Math.acos(0.5) - 5 * Math.sqrt(300);
    expect(area(segs, v(5, 0))).toBeCloseTo(exact, 8);
    expect(area(segs, v(-5, 0))).toBeCloseTo(Math.PI * 100 - exact, 8);
  });
  it('cuts holes for islands and picks the innermost face', () => {
    const segs = [...circle(0, 0, 20), ...circle(0, 0, 5)];
    expect(area(segs, v(10, 0))).toBeCloseTo(Math.PI * (400 - 25), 8);
    expect(area(segs, v(0, 0))).toBeCloseTo(Math.PI * 25, 8);
  });
  it('ignores dangling lines and works with crossing overshoots', () => {
    const grid = [line(v(-5, 0), v(15, 0)), line(v(10, -5), v(10, 15)), line(v(15, 10), v(-5, 10)), line(v(0, 15), v(0, -5))];
    expect(area(grid, v(5, 5))).toBeCloseTo(100, 8);
  });
  it('handles a circle split by a line and by a Bézier', () => {
    expect(area([...circle(0, 0, 10), line(v(-20, 0), v(20, 0))], v(0, 5))).toBeCloseTo(50 * Math.PI, 8);
    const segs = [...square(0, 0, 100), cubic(v(0, 50), v(30, 0), v(70, 100), v(100, 50))];
    expect(area(segs, v(50, 10))).toBeCloseTo(5000, 4);
  });
});

describe('editing operations', () => {
  it('trims a segment between cutters', () => {
    const l = createShape({ type: 'line', p1: v(0, 0), p2: v(30, 0) }, style);
    const cut = [10, 20].map((x) => createShape({ type: 'line', p1: v(x, -5), p2: v(x, 5) }, style));
    const out = trim(l, cut, v(15, 0))!;
    expect(out.map((s) => s.type)).toEqual(['line', 'line']);
  });
  it('trims a circle into an arc', () => {
    const c = createShape({ type: 'circle', c: v(0, 0), r: 10 }, style);
    const l = createShape({ type: 'line', p1: v(-20, 0), p2: v(20, 0) }, style);
    const out = trim(c, [l], v(0, 10))!;
    expect(out).toHaveLength(1);
    expect(out[0].type).toBe('arc');
    if (out[0].type === 'arc') expect(Math.abs(out[0].sweep)).toBeCloseTo(180, 8);
  });
  it('fillets two segments tangentially', () => {
    const a = createShape({ type: 'line', p1: v(0, 0), p2: v(100, 0) }, style);
    const b = createShape({ type: 'line', p1: v(0, 0), p2: v(0, 100) }, style);
    const [t1, f, t2] = fillet(a, v(50, 0), b, v(0, 50), 10)!;
    if (f.type !== 'arc' || t1.type !== 'line' || t2.type !== 'line') throw new Error('types');
    expect(f.c.x).toBeCloseTo(10, 9);
    expect(f.c.y).toBeCloseTo(10, 9);
    expect(t1.p2.x).toBeCloseTo(10, 9);
    expect(t2.p1.y).toBeCloseTo(10, 9);
    expect(Math.abs(f.sweep)).toBeCloseTo(90, 9);
  });
  it('keeps types under rotation', () => {
    const r = createShape({ type: 'rect', c: v(10, 0), w: 4, h: 2, radius: 0, rotation: 0 }, style);
    const out = transformShape(r, rotation(Math.PI / 2));
    expect(out.type).toBe('rect');
    if (out.type === 'rect') { expect(out.c.y).toBeCloseTo(10, 9); expect(out.rotation).toBeCloseTo(90, 9); }
  });
});

describe('SVG', () => {
  it('round-trips path data including arcs', () => {
    const shape = createShape({ type: 'rect', c: v(50, 50), w: 80, h: 40, radius: 10, rotation: 15 }, style);
    const before = toPaths(shape);
    const after = parsePath(pathData(before));
    const total = (p: typeof before) => p.flatMap((s) => s.segs).reduce((a, s) => a + length(s), 0);
    expect(total(after)).toBeCloseTo(total(before), 4);
    expect(after[0].segs.filter((s) => s.k === 'A')).toHaveLength(4);
  });
  it('exports native elements, gradients, and skips construction geometry', () => {
    const c = createShape({ type: 'circle', c: v(1, 2), r: 3 }, {
      stroke: defaultStroke(),
      fills: [{ type: 'linear', angle: 0, opacity: 1, spread: 'pad', stops: [{ offset: 0, color: '#000000', opacity: 1 }, { offset: 1, color: '#ffffff', opacity: 1 }] }],
    });
    const guide = createShape({ type: 'xline', p: v(0, 0), angle: 0 }, style);
    const svg = toSVG({ artboard: { width: 10, height: 10, background: '#ffffff', transparent: true }, shapes: [c, guide] });
    expect(svg).toContain('<circle cx="1" cy="2" r="3"');
    expect(svg).toContain('<linearGradient');
    expect(svg).not.toContain('<line ');
  });
});
