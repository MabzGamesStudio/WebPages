import { Vec, v, dist, sub, dot, rad, polar, angleOf, add, mul } from '../geom/vec';
import { Seg, nearest, bbox, tangentAt, pointAt } from '../geom/segment';
import { intersect } from '../geom/intersect';
import type { State } from '../model/store';
import { keyPoints, toPaths } from '../model/shapes';

export type SnapKind = 'end' | 'mid' | 'center' | 'quad' | 'intersection' | 'tangent' | 'perpendicular' | 'nearest' | 'grid' | 'angle' | 'none';
export interface Snap { p: Vec; kind: SnapKind }

export const roundTo = (n: number, step: number) => Math.round(n / step) * step;

/** Points on a segment where the line from `from` is tangent or perpendicular. */
function relational(g: Seg, from: Vec): Snap[] {
  const out: Snap[] = [];
  if (g.k === 'L') {
    const d = sub(g.b, g.a), t = dot(sub(from, g.a), d) / dot(d, d);
    if (t >= 0 && t <= 1) out.push({ p: add(g.a, mul(d, t)), kind: 'perpendicular' });
  } else if (g.k === 'A') {
    const base = angleOf(g.c, from), d = dist(g.c, from);
    const onArc = (p: Vec) => nearest(g, p).d < 1e-6;
    for (const a of [base, base + Math.PI]) { const p = polar(g.c, g.r, a); if (onArc(p)) out.push({ p, kind: 'perpendicular' }); }
    if (d > g.r + 1e-9) {
      const off = Math.acos(g.r / d);
      for (const a of [base + off, base - off]) { const p = polar(g.c, g.r, a); if (onArc(p)) out.push({ p, kind: 'tangent' }); }
    }
  } else {
    // Bézier: bisect sign changes of the tangent/normal conditions.
    for (const kind of ['tangent', 'perpendicular'] as const) {
      const f = (t: number) => {
        const r = sub(pointAt(g, t), from), tan = tangentAt(g, t);
        return kind === 'perpendicular' ? dot(r, tan) : r.x * tan.y - r.y * tan.x;
      };
      for (let i = 0; i < 32; i++) {
        let lo = i / 32, hi = (i + 1) / 32;
        if (f(lo) * f(hi) > 0) continue;
        for (let k = 0; k < 40; k++) { const m = (lo + hi) / 2; if (f(lo) * f(m) <= 0) hi = m; else lo = m; }
        out.push({ p: pointAt(g, lo), kind });
      }
    }
  }
  return out;
}

export function snap(state: State, raw: Vec, opts: { from?: Vec | null; exclude?: string[]; constrain?: boolean; free?: boolean } = {}): Snap {
  const { settings: set, view } = state;
  const { from, exclude = [], constrain, free } = opts;
  if (free) return { p: raw, kind: 'none' };
  const tol = 11 / view.zoom;

  if (constrain && from) {
    const step = rad(set.angleStep || 15);
    const a = roundTo(angleOf(from, raw), step);
    let d = Math.max(0, (raw.x - from.x) * Math.cos(a) + (raw.y - from.y) * Math.sin(a));
    if (set.gridSnap) d = roundTo(d, set.gridSize);
    return { p: polar(from, d, a), kind: 'angle' };
  }

  if (set.objectSnap) {
    const shapes = state.doc.shapes.filter((s) => s.visible && !exclude.includes(s.id));
    let best: Snap | null = null, score = tol;
    const offer = (c: Snap, bias = 0) => {
      const d = dist(c.p, raw) + bias;
      if (d < score) { score = d; best = c; }
    };
    const near: Seg[] = [];
    for (const s of shapes) {
      for (const k of keyPoints(s)) if (set.snaps[k.kind]) offer({ p: k.p, kind: k.kind });
      if (s.type === 'text') continue;
      for (const path of toPaths(s)) for (const g of path.segs) {
        const b = bbox(g);
        if (raw.x > b.x0 - tol && raw.x < b.x1 + tol && raw.y > b.y0 - tol && raw.y < b.y1 + tol && nearest(g, raw).d < tol) near.push(g);
        if (from && (set.snaps.tangent || set.snaps.perpendicular))
          for (const c of relational(g, from)) if (set.snaps[c.kind as 'tangent']) offer(c, tol * 0.05);
      }
    }
    if (set.snaps.intersection && near.length < 60)
      for (let i = 0; i < near.length; i++)
        for (let j = i + 1; j < near.length; j++)
          for (const h of intersect(near[i], near[j])) offer({ p: h.p, kind: 'intersection' }, -tol * 0.1);
    if (best) return best;
    if (set.snaps.nearest) {
      let on: Snap | null = null, d = tol * 0.7;
      for (const g of near) { const n = nearest(g, raw); if (n.d < d) { d = n.d; on = { p: n.p, kind: 'nearest' }; } }
      if (on) return on;
    }
  }
  if (set.gridSnap) return { p: v(roundTo(raw.x, set.gridSize), roundTo(raw.y, set.gridSize)), kind: 'grid' };
  return { p: raw, kind: 'none' };
}
