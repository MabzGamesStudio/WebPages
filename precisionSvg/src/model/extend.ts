/** Extrude: stretch the end of a line or arc, or push a straight side, to a target. */
import { Vec, v, add, sub, mul, dot, cross, dist, norm, angleOf, wrap, rad, deg, polar, rotate, TAU } from '../geom/vec';
import { Seg, line, arc, startOf, endOf, pointAt, nearest } from '../geom/segment';
import { intersect } from '../geom/intersect';
import type { Shape } from './types';
import { toPathShape } from './shapes';
import { setSegment } from './pathEdit';

/** `curve` means "until it meets this"; without it the target is the point. */
export interface Target { p: Vec; curve?: Seg }

type End = { kind: 'end'; which: 'start' | 'end'; seg: Extract<Seg, { k: 'L' | 'A' }> };
type Side = { kind: 'side'; a: Vec; b: Vec; out: Vec };
export type Handle = (End | Side) & { path?: [number, number]; rectSide?: number };

const FAR = 1e5;
const longLine = (p: Vec, dir: Vec) => line(sub(p, mul(dir, FAR)), add(p, mul(dir, FAR)));
/** The unbounded version of a target, tried when the drawn part is missed. */
function unbounded(g: Seg): Seg[] {
  if (g.k === 'L') return [longLine(g.a, norm(sub(g.b, g.a)))];
  if (g.k === 'A') return [arc(g.c, g.r, 0, Math.PI), arc(g.c, g.r, Math.PI, Math.PI)];
  return [g];
}

function rectSide(s: Extract<Shape, { type: 'rect' }>, i: number): Side {
  const a = rad(s.rotation);
  const out = rotate([v(0, -1), v(1, 0), v(0, 1), v(-1, 0)][i], v(0, 0), a);
  const along = v(-out.y, out.x);
  const [hn, ht] = i % 2 ? [s.w / 2, s.h / 2] : [s.h / 2, s.w / 2];
  const mid = add(s.c, mul(out, hn));
  return { kind: 'side', a: sub(mid, mul(along, ht)), b: add(mid, mul(along, ht)), out };
}

/** Which end or side of `s` a click at `p` refers to. */
export function pickHandle(s: Shape, p: Vec): Handle | null {
  const endFor = (g: Seg, which?: 'start' | 'end'): Handle | null => {
    if (g.k === 'C') return null;
    return { kind: 'end', seg: g, which: which ?? (dist(p, startOf(g)) < dist(p, endOf(g)) ? 'start' : 'end') };
  };
  if (s.type === 'line') return endFor(line(s.p1, s.p2));
  if (s.type === 'arc') return endFor(arc(s.c, s.r, rad(s.start), rad(s.sweep)));
  if (s.type === 'rect') {
    const sides = [0, 1, 2, 3].map((i) => rectSide(s, i));
    let best = 0;
    sides.forEach((x, i) => { if (nearest(line(x.a, x.b), p).d < nearest(line(sides[best].a, sides[best].b), p).d) best = i; });
    return { ...sides[best], rectSide: best };
  }
  if (s.type !== 'path' && s.type !== 'polygon') return null;
  const shape = toPathShape(s) as Extract<Shape, { type: 'path' }>;
  let at = null as [number, number] | null, best = Infinity;
  shape.paths.forEach((path, i) => path.segs.forEach((g, j) => { const d = nearest(g, p).d; if (d < best) { best = d; at = [i, j]; } }));
  if (!at) return null;
  const [i, j] = at;
  const path = shape.paths[i], g = path.segs[j];
  if (!path.closed) {
    const free = path.segs.length === 1 ? undefined : j === 0 ? 'start' : j === path.segs.length - 1 ? 'end' : null;
    if (free !== null) {
      const h = endFor(g, free);
      if (h) return { ...h, path: at };
    }
  }
  if (g.k !== 'L') return null;
  // Outward = away from the interior for closed paths.
  const n = norm(v(g.b.y - g.a.y, g.a.x - g.b.x));
  const area = path.segs.reduce((sum, q) => sum + cross(startOf(q), endOf(q)), 0);
  return { kind: 'side', a: g.a, b: g.b, out: area >= 0 ? n : mul(n, -1), path: at };
}

/** The part of a shape that is about to move, for highlighting. */
export function handleSeg(h: Handle): { seg: Seg; point?: Vec } {
  if (h.kind === 'side') return { seg: line(h.a, h.b) };
  return { seg: h.seg, point: h.which === 'start' ? startOf(h.seg) : endOf(h.seg) };
}

function closest<T extends { p: Vec }>(list: T[], to: Vec): T | undefined {
  return [...list].sort((a, b) => dist(a.p, to) - dist(b.p, to))[0];
}

/**
 * New geometry for an end. With `others` (and no target) it runs on to the next
 * intersection instead.
 */
function stretchEnd(h: End, target: Target | null, others: Seg[]): Seg | null {
  const g = h.seg;
  if (g.k === 'L') {
    const fixed = h.which === 'start' ? g.b : g.a, moving = h.which === 'start' ? g.a : g.b;
    const u = norm(sub(moving, fixed)), length = dist(fixed, moving);
    const ray = line(fixed, add(fixed, mul(u, FAR)));
    const meet = (curves: Seg[]) => curves.flatMap((c) => intersect(ray, c))
      .map((x) => ({ p: x.p, d: dot(sub(x.p, fixed), u) })).filter((x) => x.d > 1e-6);
    let d: number | undefined;
    if (!target) d = meet(others).filter((x) => x.d > length + 1e-6).sort((a, b) => a.d - b.d)[0]?.d;
    else if (target.curve) d = (closest(meet([target.curve]), target.p) ?? closest(meet(unbounded(target.curve)), target.p))?.d;
    else d = dot(sub(target.p, fixed), u);
    if (d === undefined || d < 1e-6) return null;
    const end = add(fixed, mul(u, d));
    return h.which === 'start' ? line(end, fixed) : line(fixed, end);
  }
  const sign = Math.sign(g.da) || 1;
  const fixed = h.which === 'start' ? g.a0 + g.da : g.a0;
  const dir = h.which === 'start' ? -sign : sign;
  const span = (p: Vec) => wrap(dir * (angleOf(g.c, p) - fixed));
  const circle = [arc(g.c, g.r, 0, Math.PI), arc(g.c, g.r, Math.PI, Math.PI)];
  const meet = (curves: Seg[]) => curves.flatMap((c) => circle.flatMap((half) => intersect(half, c)))
    .map((x) => ({ p: x.p, s: span(x.p) })).filter((x) => x.s > 1e-6 && x.s < TAU - 1e-6);
  let s: number | undefined;
  if (!target) s = meet(others).filter((x) => x.s > Math.abs(g.da) + 1e-6).sort((a, b) => a.s - b.s)[0]?.s;
  else if (target.curve) s = (closest(meet([target.curve]), target.p) ?? closest(meet(unbounded(target.curve)), target.p))?.s;
  else s = span(target.p);
  if (s === undefined) return null;
  if (s < 1e-6) s = TAU;
  return h.which === 'start' ? arc(g.c, g.r, fixed + dir * s, sign * s) : arc(g.c, g.r, fixed, sign * s);
}

/** How far (along the outward normal) a side must move to reach the target. */
function sideDistance(h: Side, target: Target | null, others: Seg[], minimum: number): number | null {
  const along = norm(sub(h.b, h.a)), width = dist(h.a, h.b);
  const depth = (p: Vec) => dot(sub(p, h.a), h.out);
  if (target && !target.curve) return depth(target.p);
  const contacts = (curves: Seg[]) => curves.flatMap((g) => {
    // First contact is at a curve end, an extreme along the normal, or where it enters the side's span.
    const pts = [startOf(g), endOf(g)];
    if (g.k === 'A') {
      for (const a of [angleOf(v(0, 0), h.out), angleOf(h.out, v(0, 0))]) pts.push(nearest(g, polar(g.c, g.r, a)).p);
    } else if (g.k === 'C') for (let i = 1; i < 128; i++) pts.push(pointAt(g, i / 128));
    for (const end of [h.a, h.b]) pts.push(...intersect(longLine(end, h.out), g).map((x) => x.p));
    return pts.filter((p) => { const s = dot(sub(p, h.a), along); return s > -1e-6 && s < width + 1e-6; }).map(depth);
  }).filter((d) => d > minimum);
  const pick = (ds: number[]) => {
    const ahead = ds.filter((d) => d > 1e-6);
    if (ahead.length) return Math.min(...ahead);
    const behind = ds.filter((d) => d < -1e-6);
    return target && behind.length ? Math.max(...behind) : null;
  };
  if (!target) return pick(contacts(others));
  return pick(contacts([target.curve!])) ?? pick(contacts(unbounded(target.curve!)));
}

/** The reshaped object, or null when the target cannot be reached. */
export function extrude(s: Shape, h: Handle, target: Target | null, others: Seg[]): Shape | null {
  if (h.rectSide !== undefined && h.kind === 'side' && s.type === 'rect') {
    const size = h.rectSide % 2 ? s.w : s.h;
    const d = sideDistance(h, target, others, -size + 1e-6);
    if (d === null || size + d < 1e-6 || Math.abs(d) < 1e-9) return null;
    const c = add(s.c, mul(h.out, d / 2));
    return h.rectSide % 2 ? { ...s, c, w: size + d } : { ...s, c, h: size + d };
  }
  if (h.kind === 'end') {
    const next = stretchEnd(h, target, others);
    if (!next) return null;
    if (h.path) {
      const shape = toPathShape(s) as Extract<Shape, { type: 'path' }>;
      return { ...shape, paths: setSegment(shape.paths, h.path[0], h.path[1], next) };
    }
    if (next.k === 'L' && s.type === 'line') return { ...s, p1: next.a, p2: next.b };
    if (next.k === 'A' && s.type === 'arc') return { ...s, start: deg(next.a0), sweep: deg(next.da) };
    return null;
  }
  if (!h.path) return null;
  const shape = toPathShape(s) as Extract<Shape, { type: 'path' }>;
  const [i, j] = h.path;
  const path = shape.paths[i], n = path.segs.length;
  const d = sideDistance(h, target, others, -Infinity);
  if (d === null || Math.abs(d) < 1e-9) return null;
  const a = add(h.a, mul(h.out, d)), b = add(h.b, mul(h.out, d));
  /** Slide a corner along the neighbouring line when there is one. */
  const corner = (moved: Vec, neighbour: Seg | undefined) => {
    if (neighbour?.k !== 'L') return moved;
    const r = sub(b, a), q = sub(neighbour.b, neighbour.a), den = cross(r, q);
    return Math.abs(den) < 1e-9 ? moved : add(a, mul(r, cross(sub(neighbour.a, a), q) / den));
  };
  const prev = j > 0 || path.closed ? path.segs[(j - 1 + n) % n] : undefined;
  const after = j < n - 1 || path.closed ? path.segs[(j + 1) % n] : undefined;
  return { ...shape, paths: setSegment(shape.paths, i, j, line(corner(a, prev), corner(b, after))) };
}
