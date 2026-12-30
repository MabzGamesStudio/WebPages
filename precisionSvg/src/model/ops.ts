/** CAD-style editing operations that act on whole shapes. */
import { Vec, add, sub, mul, dot, cross, norm, dist, angleOf, wrap } from '../geom/vec';
import { Seg, SubPath, splitAt, nearest, startOf, endOf, tangentAt } from '../geom/segment';
import { simplify } from '../geom/clean';
import { intersect } from '../geom/intersect';
import { chain } from '../geom/region';
import { translation, rotation as rotationM } from '../geom/matrix';
import type { Shape } from './types';
import { toPaths, uid, transformShape, TYPE_NAMES } from './shapes';
import { cloneShapes } from './fills';

const pathFrom = (src: Shape, paths: SubPath[]): Shape => ({
  id: uid(), name: TYPE_NAMES.path, visible: true, locked: false, construction: src.construction,
  opacity: src.opacity, fills: structuredClone(src.fills), stroke: { ...src.stroke }, type: 'path', paths,
});

/** Remove the piece of `target` under `p`, bounded by intersections with other geometry. */
export function trim(target: Shape, others: Shape[], p: Vec): Shape[] | null {
  if (target.type === 'text') return null;
  const cutters = others.flatMap((s) => toPaths(s).flatMap((x) => x.segs));
  const pieces = toPaths(target).flatMap((path) => path.segs.flatMap((g) => splitAt(g, cutters.flatMap((c) => intersect(g, c).map((h) => h.t)))));
  if (!pieces.length) return null;
  let idx = 0, best = Infinity;
  pieces.forEach((g, i) => { const d = nearest(g, p).d; if (d < best) { best = d; idx = i; } });
  // Grow the removed run across neighbours that meet at a joint with no cutter.
  const onCutter = (q: Vec) => cutters.some((c) => nearest(c, q).d < 1e-5);
  // Only continue along the same edge: a corner ends it, so one side of a rectangle can go alone.
  const sameEdge = (a: Seg, b: Seg) => (a.k === 'C' && b.k === 'C'
    ? dot(tangentAt(a, 1), tangentAt(b, 0)) > 0.9999
    : simplify({ segs: [a, b], closed: false }).segs.length === 1);
  const joined = (i: number, j: number) => dist(endOf(pieces[i]), startOf(pieces[j])) < 1e-6
    && sameEdge(pieces[i], pieces[j]) && !onCutter(endOf(pieces[i]));
  const n = pieces.length, gone = new Set([idx]);
  for (let i = idx; ;) { const j = (i + 1) % n; if (gone.has(j) || !joined(i, j)) break; gone.add(j); i = j; }
  for (let i = idx; ;) { const j = (i - 1 + n) % n; if (gone.has(j) || !joined(j, i)) break; gone.add(j); i = j; }
  const rest = pieces.filter((_, i) => !gone.has(i));
  return chain(rest).map((sub) => {
    const only = sub.segs.length === 1 ? sub.segs[0] : null;
    const made = pathFrom(target, [sub]);
    const base = { ...made, fills: [] as Shape['fills'] };
    if (only?.k === 'L') return { ...base, type: 'line', name: TYPE_NAMES.line, p1: only.a, p2: only.b } as Shape;
    if (only?.k === 'A') return { ...base, type: 'arc', name: TYPE_NAMES.arc, c: only.c, r: only.r, start: (only.a0 * 180) / Math.PI, sweep: (only.da * 180) / Math.PI } as Shape;
    return base;
  });
}

/** Merge shapes into one path; touching ends become continuous runs. */
export function join(shapes: Shape[]): Shape | null {
  const usable = shapes.filter((s) => s.type !== 'text' && s.type !== 'xline');
  if (usable.length < 2) return null;
  const all = usable.flatMap(toPaths);
  const closed = all.filter((p) => p.closed);
  const open = chain(all.filter((p) => !p.closed).flatMap((p) => p.segs));
  return pathFrom(usable[0], [...closed, ...open]);
}

/** Break a shape into its individual lines, arcs and curves. */
export function explode(s: Shape): Shape[] {
  if (s.type === 'text') return [s];
  return toPaths(s).flatMap((p) => p.segs).map((g) => {
    const base = pathFrom(s, [{ segs: [g], closed: false }]);
    if (g.k === 'L') return { ...base, type: 'line', name: TYPE_NAMES.line, p1: g.a, p2: g.b } as Shape;
    if (g.k === 'A') return { ...base, type: 'arc', name: TYPE_NAMES.arc, c: g.c, r: g.r, start: (g.a0 * 180) / Math.PI, sweep: (g.da * 180) / Math.PI } as Shape;
    return base;
  });
}

/** Tangent arc of the given radius between two segments. Returns [trimmed1, arc, trimmed2]. */
export function fillet(a: Shape, pa: Vec, b: Shape, pb: Vec, radius: number): Shape[] | null {
  if (a.type !== 'line' || b.type !== 'line' || radius <= 0) return null;
  const r = sub(a.p2, a.p1), s = sub(b.p2, b.p1), d = cross(r, s);
  if (Math.abs(d) < 1e-9) return null;
  const corner = add(a.p1, mul(r, cross(sub(b.p1, a.p1), s) / d));
  // Keep the side of each line that was clicked.
  const side = (l: typeof a, click: Vec) => {
    const u = norm(sub(l.p2, l.p1));
    const forward = dot(sub(click, corner), u) >= 0;
    const dir = forward ? u : mul(u, -1);
    const far = dot(sub(l.p1, corner), dir) > dot(sub(l.p2, corner), dir) ? l.p1 : l.p2;
    return { dir, far };
  };
  const A = side(a, pa), B = side(b, pb);
  const half = Math.acos(Math.max(-1, Math.min(1, dot(A.dir, B.dir)))) / 2;
  const t = radius / Math.tan(half);
  const t1 = add(corner, mul(A.dir, t)), t2 = add(corner, mul(B.dir, t));
  const c = add(corner, mul(norm(add(A.dir, B.dir)), radius / Math.sin(half)));
  const a0 = angleOf(c, t1);
  let da = wrap(angleOf(c, t2) - a0);
  if (da > Math.PI) da -= Math.PI * 2;
  const arcShape = { ...pathFrom(a, []), type: 'arc', name: 'Fillet', c, r: radius, start: (a0 * 180) / Math.PI, sweep: (da * 180) / Math.PI } as Shape;
  return [{ ...a, p1: A.far, p2: t1 }, arcShape, { ...b, p1: t2, p2: B.far }];
}

export function linearArray(shapes: Shape[], count: number, dx: number, dy: number): Shape[] {
  return Array.from({ length: count - 1 }, (_, i) => cloneShapes(shapes, (s) => transformShape(s, translation(dx * (i + 1), dy * (i + 1))))).flat();
}

export function polarArray(shapes: Shape[], count: number, center: Vec, total: number): Shape[] {
  const step = ((total * Math.PI) / 180) / (Math.abs(total) >= 360 ? count : Math.max(1, count - 1));
  return Array.from({ length: count - 1 }, (_, i) => cloneShapes(shapes, (s) => transformShape(s, rotationM(step * (i + 1), center)))).flat();
}
