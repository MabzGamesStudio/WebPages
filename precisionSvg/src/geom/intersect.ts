import { Vec, sub, add, mul, cross, dot, dist, EPS, angleOf, v, len } from './vec';
import { Seg, pointAt, derivative, arcParam, bbox, Box, slice } from './segment';

export interface Hit { t: number; u: number; p: Vec }

const boxesTouch = (a: Box, b: Box, pad = 1e-7) =>
  a.x0 <= b.x1 + pad && b.x0 <= a.x1 + pad && a.y0 <= b.y1 + pad && b.y0 <= a.y1 + pad;

const inUnit = (t: number) => t >= -1e-9 && t <= 1 + 1e-9;
const clamp01 = (t: number) => Math.max(0, Math.min(1, t));

type L = Extract<Seg, { k: 'L' }>;
type A = Extract<Seg, { k: 'A' }>;

function lineLine(a: L, b: L): Hit[] {
  const r = sub(a.b, a.a), s = sub(b.b, b.a), d = cross(r, s), q = sub(b.a, a.a);
  if (Math.abs(d) <= 1e-12 * len(r) * len(s)) {
    // Collinear overlap: report the other segment's endpoints so both get split.
    if (Math.abs(cross(q, r)) > 1e-7 * len(r)) return [];
    const out: Hit[] = [];
    const rr = dot(r, r), ss = dot(s, s);
    for (const [u, p] of [[0, b.a], [1, b.b]] as const) {
      const t = dot(sub(p, a.a), r) / rr;
      if (inUnit(t)) out.push({ t: clamp01(t), u, p });
    }
    for (const [t, p] of [[0, a.a], [1, a.b]] as const) {
      const u = dot(sub(p, b.a), s) / ss;
      if (inUnit(u)) out.push({ t, u: clamp01(u), p });
    }
    return out;
  }
  const t = cross(q, s) / d, u = cross(q, r) / d;
  return inUnit(t) && inUnit(u) ? [{ t: clamp01(t), u: clamp01(u), p: add(a.a, mul(r, t)) }] : [];
}

function lineArc(l: L, a: A): Hit[] {
  const d = sub(l.b, l.a), f = sub(l.a, a.c);
  const A2 = dot(d, d), B = 2 * dot(f, d), C = dot(f, f) - a.r * a.r;
  if (A2 < EPS) return [];
  let disc = B * B - 4 * A2 * C;
  // Tolerate tangency.
  const tol = 1e-7 * A2 * Math.max(1, a.r);
  if (disc < -tol) return [];
  disc = disc < tol ? 0 : disc;
  const roots = disc === 0 ? [-B / (2 * A2)] : [(-B - Math.sqrt(disc)) / (2 * A2), (-B + Math.sqrt(disc)) / (2 * A2)];
  const out: Hit[] = [];
  for (const t of roots) {
    if (!inUnit(t)) continue;
    const p = add(l.a, mul(d, t));
    const u = arcParam(a, angleOf(a.c, p));
    if (u !== null) out.push({ t: clamp01(t), u, p });
  }
  return out;
}

function arcArc(a: A, b: A): Hit[] {
  const d = dist(a.c, b.c);
  if (d < 1e-9) {
    if (Math.abs(a.r - b.r) > 1e-7) return [];
    const out: Hit[] = [];
    for (const u of [0, 1]) {
      const p = pointAt(b, u), t = arcParam(a, angleOf(a.c, p));
      if (t !== null) out.push({ t, u, p });
    }
    for (const t of [0, 1]) {
      const p = pointAt(a, t), u = arcParam(b, angleOf(b.c, p));
      if (u !== null) out.push({ t, u, p });
    }
    return out;
  }
  if (d > a.r + b.r + 1e-7 || d < Math.abs(a.r - b.r) - 1e-7) return [];
  const x = (d * d + a.r * a.r - b.r * b.r) / (2 * d);
  let h2 = a.r * a.r - x * x;
  h2 = h2 < 1e-7 * Math.max(1, a.r) ? 0 : h2;
  const h = Math.sqrt(h2), ux = (b.c.x - a.c.x) / d, uy = (b.c.y - a.c.y) / d;
  const base = v(a.c.x + x * ux, a.c.y + x * uy);
  const pts = h === 0 ? [base] : [v(base.x - h * uy, base.y + h * ux), v(base.x + h * uy, base.y - h * ux)];
  const out: Hit[] = [];
  for (const p of pts) {
    const t = arcParam(a, angleOf(a.c, p)), u = arcParam(b, angleOf(b.c, p));
    if (t !== null && u !== null) out.push({ t, u, p });
  }
  return out;
}

/** Curve/curve: bounding-box subdivision to find candidates, Newton to polish. */
function general(a: Seg, b: Seg): Hit[] {
  const seeds: [number, number][] = [];
  let budget = 6000;
  const rec = (a0: number, a1: number, b0: number, b1: number, depth: number) => {
    if (budget-- <= 0) return;
    const ba = bbox(slice(a, a0, a1)), bb = bbox(slice(b, b0, b1));
    if (!boxesTouch(ba, bb)) return;
    const sa = Math.max(ba.x1 - ba.x0, ba.y1 - ba.y0), sb = Math.max(bb.x1 - bb.x0, bb.y1 - bb.y0);
    if (depth > 14 || (sa < 0.5 && sb < 0.5)) { seeds.push([(a0 + a1) / 2, (b0 + b1) / 2]); return; }
    if (sa >= sb) { const m = (a0 + a1) / 2; rec(a0, m, b0, b1, depth + 1); rec(m, a1, b0, b1, depth + 1); }
    else { const m = (b0 + b1) / 2; rec(a0, a1, b0, m, depth + 1); rec(a0, a1, m, b1, depth + 1); }
  };
  rec(0, 1, 0, 1, 0);
  // Endpoints touching are common in logo construction; seed them explicitly.
  for (const t of [0, 1]) for (const u of [0, 1]) if (dist(pointAt(a, t), pointAt(b, u)) < 1e-6) seeds.push([t, u]);
  const out: Hit[] = [];
  for (let [t, u] of seeds) {
    for (let i = 0; i < 30; i++) {
      const f = sub(pointAt(a, t), pointAt(b, u));
      if (len(f) < 1e-11) break;
      const da = derivative(a, t), db = derivative(b, u), det = cross(db, da);
      if (Math.abs(det) < 1e-14) break;
      t = clamp01(t - cross(db, f) / det);
      u = clamp01(u - cross(da, f) / det);
    }
    const p = pointAt(a, t);
    if (dist(p, pointAt(b, u)) < 1e-6 && !out.some((h) => dist(h.p, p) < 1e-4)) out.push({ t, u, p });
  }
  return out;
}

export function intersect(a: Seg, b: Seg): Hit[] {
  if (!boxesTouch(bbox(a), bbox(b))) return [];
  if (a.k === 'L' && b.k === 'L') return lineLine(a, b);
  if (a.k === 'L' && b.k === 'A') return lineArc(a, b);
  if (a.k === 'A' && b.k === 'L') return lineArc(b, a).map((h) => ({ t: h.u, u: h.t, p: h.p }));
  if (a.k === 'A' && b.k === 'A') return arcArc(a, b);
  return general(a, b);
}
