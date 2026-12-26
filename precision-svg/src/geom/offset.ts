/**
 * Curve offsetting: offset each segment, add corner joins, then keep only the
 * pieces that really are |distance| away from the original.
 */
import { Vec, v, add, sub, mul, dot, cross, dist, angleOf, wrap, TAU } from './vec';
import { Seg, SubPath, line, arc, cubic, slice, pointAt, derivative, tangentAt, nearest, startOf, endOf } from './segment';
import { splitAll } from './region';
import { insidePaths } from './inside';
import { chainDirected } from './clean';

export type OffsetJoin = 'round' | 'miter';

const normal = (t: Vec) => v(-t.y, t.x);

/** Offset one segment by o along its normal (tangent rotated +90°). */
function shift(g: Seg, o: number): Seg[] {
  if (g.k === 'L') {
    const d = mul(normal(tangentAt(g, 0)), o);
    return [line(add(g.a, d), add(g.b, d))];
  }
  if (g.k === 'A') {
    const r = g.r - o * Math.sign(g.da);
    return r > 1e-9 ? [arc(g.c, r, g.a0, g.da)] : [];
  }
  const out: Seg[] = [];
  const n = 8;
  for (let i = 0; i < n; i++) {
    const piece = slice(g, i / n, (i + 1) / n);
    const end = (t: number) => {
      const d1 = derivative(piece, t);
      const u = (i + t) / n;
      const full = derivative(g, u), e = 1e-5;
      const d2 = mul(sub(derivative(g, Math.min(1, u + e)), derivative(g, Math.max(0, u - e))), 1 / (Math.min(1, u + e) - Math.max(0, u - e)));
      const l = Math.hypot(full.x, full.y);
      const k = l < 1e-9 ? 0 : cross(full, d2) / (l * l * l);
      return { p: add(pointAt(g, u), mul(normal(tangentAt(g, u)), o)), d: mul(d1, 1 - o * k) };
    };
    const a = end(0), b = end(1);
    out.push(cubic(a.p, add(a.p, mul(a.d, 1 / 3)), sub(b.p, mul(b.d, 1 / 3)), b.p));
  }
  return out;
}

/** Joint between two offset segments meeting at an original vertex. */
function joint(a: Seg, b: Seg, o: number, join: OffsetJoin): Seg[] {
  const vertex = endOf(a), ta = tangentAt(a, 1), tb = tangentAt(b, 0);
  const p = add(vertex, mul(normal(ta), o)), q = add(startOf(b), mul(normal(tb), o));
  const turn = cross(ta, tb);
  if (dist(p, q) < 1e-7) return [];
  // Turning towards the offset side: the neighbours already overlap and get trimmed.
  if (o * turn > 1e-9) return [];
  if (join === 'miter' && Math.abs(turn) > 1e-9) {
    const k = cross(sub(q, p), tb) / turn;
    if (k >= 0 && k <= Math.abs(o) * 12) {
      const tip = add(p, mul(ta, k));
      return [line(p, tip), line(tip, q)].filter((s) => dist(startOf(s), endOf(s)) > 1e-9);
    }
  }
  const a0 = angleOf(vertex, p);
  let da = wrap(angleOf(vertex, q) - a0);
  const cusp = Math.abs(turn) <= 1e-9 && dot(ta, tb) < 0;
  if (cusp ? o > 0 : turn < 0) da -= TAU;
  return [arc(vertex, Math.abs(o), a0, da)];
}

/**
 * For closed outlines a positive distance grows the filled area. For open curves
 * the sign picks the side.
 */
export function offsetPaths(paths: SubPath[], distance: number, join: OffsetJoin = 'round'): SubPath[] {
  if (!distance || !paths.length) return [];
  const closed = paths.every((p) => p.closed);
  const originals = paths.flatMap((p) => p.segs);
  const raw: Seg[] = [];
  for (const path of paths) {
    const segs = path.segs.filter((g) => g.k !== 'L' || dist(g.a, g.b) > 1e-9);
    if (!segs.length) continue;
    let o = distance;
    if (closed) {
      const m = pointAt(segs[0], 0.5), n = normal(tangentAt(segs[0], 0.5));
      if (insidePaths(paths, add(m, mul(n, 1e-5)))) o = -distance;
    }
    segs.forEach((g, i) => {
      raw.push(...shift(g, o));
      const next = segs[i + 1] ?? (path.closed ? segs[0] : null);
      if (next) raw.push(...joint(g, next, o, join));
    });
  }
  const min = Math.abs(distance) - Math.max(2e-3, Math.abs(distance) * 1e-5);
  const kept = splitAll(raw).filter((g) => {
    const m = pointAt(g, 0.5);
    if (originals.some((s) => nearest(s, m).d < min)) return false;
    return !closed || insidePaths(paths, m) === distance < 0;
  });
  return chainDirected(kept, 2e-3).filter((p) => !closed || p.closed);
}
