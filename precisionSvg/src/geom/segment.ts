import { Vec, v, add, sub, mul, dot, len, dist, lerp, norm, polar, angleOf, wrap, TAU, EPS, cross } from './vec';
import { Matrix, apply, isSimilarity, scaleOf } from './matrix';

/** The three exact primitives every shape decomposes into. Arc angles are radians. */
export type Seg =
  | { k: 'L'; a: Vec; b: Vec }
  | { k: 'A'; c: Vec; r: number; a0: number; da: number }
  | { k: 'C'; p0: Vec; p1: Vec; p2: Vec; p3: Vec };

export interface SubPath { segs: Seg[]; closed: boolean }
export interface Box { x0: number; y0: number; x1: number; y1: number }

export const line = (a: Vec, b: Vec): Seg => ({ k: 'L', a, b });
export const arc = (c: Vec, r: number, a0: number, da: number): Seg => ({ k: 'A', c, r, a0, da });
export const cubic = (p0: Vec, p1: Vec, p2: Vec, p3: Vec): Seg => ({ k: 'C', p0, p1, p2, p3 });

export function pointAt(s: Seg, t: number): Vec {
  if (s.k === 'L') return lerp(s.a, s.b, t);
  if (s.k === 'A') return polar(s.c, s.r, s.a0 + s.da * t);
  const u = 1 - t, a = u * u * u, b = 3 * u * u * t, c = 3 * u * t * t, d = t * t * t;
  return v(a * s.p0.x + b * s.p1.x + c * s.p2.x + d * s.p3.x, a * s.p0.y + b * s.p1.y + c * s.p2.y + d * s.p3.y);
}

export function derivative(s: Seg, t: number): Vec {
  if (s.k === 'L') return sub(s.b, s.a);
  if (s.k === 'A') {
    const a = s.a0 + s.da * t;
    return v(-s.r * Math.sin(a) * s.da, s.r * Math.cos(a) * s.da);
  }
  const u = 1 - t;
  return add(add(mul(sub(s.p1, s.p0), 3 * u * u), mul(sub(s.p2, s.p1), 6 * u * t)), mul(sub(s.p3, s.p2), 3 * t * t));
}

export const startOf = (s: Seg) => pointAt(s, 0);
export const endOf = (s: Seg) => pointAt(s, 1);

export function reverse(s: Seg): Seg {
  if (s.k === 'L') return line(s.b, s.a);
  if (s.k === 'A') return arc(s.c, s.r, s.a0 + s.da, -s.da);
  return cubic(s.p3, s.p2, s.p1, s.p0);
}

/** Portion of a segment between parameters t0 < t1. */
export function slice(s: Seg, t0: number, t1: number): Seg {
  if (s.k === 'L') return line(pointAt(s, t0), pointAt(s, t1));
  if (s.k === 'A') return arc(s.c, s.r, s.a0 + s.da * t0, s.da * (t1 - t0));
  const d0 = derivative(s, t0), d1 = derivative(s, t1), h = (t1 - t0) / 3;
  const a = pointAt(s, t0), b = pointAt(s, t1);
  return cubic(a, add(a, mul(d0, h)), sub(b, mul(d1, h)), b);
}

export function splitAt(s: Seg, ts: number[]): Seg[] {
  const all = [0, ...ts.filter((t) => t > 1e-7 && t < 1 - 1e-7).sort((a, b) => a - b), 1];
  const out: Seg[] = [];
  for (let i = 0; i < all.length - 1; i++) if (all[i + 1] - all[i] > 1e-7) out.push(slice(s, all[i], all[i + 1]));
  return out;
}

// 8-point Gauss–Legendre, applied over sub-intervals.
const GX = [0.1834346424956498, 0.525532409916329, 0.7966664774136267, 0.9602898564975363];
const GW = [0.362683783378362, 0.3137066458778873, 0.2223810344533745, 0.1012285362903763];

export function length(s: Seg): number {
  if (s.k === 'L') return dist(s.a, s.b);
  if (s.k === 'A') return Math.abs(s.da) * s.r;
  let total = 0;
  const n = 8;
  for (let i = 0; i < n; i++) {
    const m = (i + 0.5) / n, h = 0.5 / n;
    for (let j = 0; j < 4; j++)
      total += h * GW[j] * (len(derivative(s, m + h * GX[j])) + len(derivative(s, m - h * GX[j])));
  }
  return total;
}

/** Parameter on an arc for a polar angle, or null when outside the sweep. */
export function arcParam(s: Extract<Seg, { k: 'A' }>, angle: number): number | null {
  if (Math.abs(s.da) < EPS) return null;
  let d = wrap(s.da > 0 ? angle - s.a0 : s.a0 - angle);
  const span = Math.abs(s.da);
  if (d > span + 1e-9) {
    if (TAU - d < 1e-9) d = 0; else return null;
  }
  return Math.min(1, d / span);
}

export function bbox(s: Seg): Box {
  const pts: Vec[] = [startOf(s), endOf(s)];
  if (s.k === 'A') {
    for (let q = 0; q < 4; q++) {
      const t = arcParam(s, (q * Math.PI) / 2);
      if (t !== null) pts.push(pointAt(s, t));
    }
  } else if (s.k === 'C') {
    for (const ax of ['x', 'y'] as const) {
      const a = -s.p0[ax] + 3 * s.p1[ax] - 3 * s.p2[ax] + s.p3[ax];
      const b = 2 * (s.p0[ax] - 2 * s.p1[ax] + s.p2[ax]);
      const c = s.p1[ax] - s.p0[ax];
      const roots: number[] = [];
      if (Math.abs(a) < EPS) { if (Math.abs(b) > EPS) roots.push(-c / b); }
      else {
        const disc = b * b - 4 * a * c;
        if (disc >= 0) roots.push((-b + Math.sqrt(disc)) / (2 * a), (-b - Math.sqrt(disc)) / (2 * a));
      }
      for (const t of roots) if (t > 0 && t < 1) pts.push(pointAt(s, t));
    }
  }
  return boxOf(pts);
}

export function boxOf(pts: Vec[]): Box {
  const b = { x0: Infinity, y0: Infinity, x1: -Infinity, y1: -Infinity };
  for (const p of pts) {
    b.x0 = Math.min(b.x0, p.x); b.y0 = Math.min(b.y0, p.y);
    b.x1 = Math.max(b.x1, p.x); b.y1 = Math.max(b.y1, p.y);
  }
  return b;
}
export const unionBox = (boxes: Box[]): Box | null =>
  boxes.length === 0 ? null : boxOf(boxes.flatMap((b) => [v(b.x0, b.y0), v(b.x1, b.y1)]));

export function nearest(s: Seg, p: Vec): { t: number; p: Vec; d: number } {
  let t = 0;
  if (s.k === 'L') {
    const d = sub(s.b, s.a), l2 = dot(d, d);
    t = l2 < EPS ? 0 : Math.max(0, Math.min(1, dot(sub(p, s.a), d) / l2));
  } else if (s.k === 'A') {
    const found = arcParam(s, angleOf(s.c, p));
    t = found ?? (dist(p, startOf(s)) < dist(p, endOf(s)) ? 0 : 1);
  } else {
    let best = Infinity;
    for (let i = 0; i <= 64; i++) {
      const d = dist(pointAt(s, i / 64), p);
      if (d < best) { best = d; t = i / 64; }
    }
    let step = 1 / 64;
    for (let i = 0; i < 40; i++) {
      step /= 2;
      for (const c of [t - step, t + step]) {
        if (c < 0 || c > 1) continue;
        const d = dist(pointAt(s, c), p);
        if (d < best) { best = d; t = c; }
      }
    }
  }
  const q = pointAt(s, t);
  return { t, p: q, d: dist(p, q) };
}

/** Elliptical arc as cubic pieces no larger than 45° each. */
export function ellipseCubics(c: Vec, rx: number, ry: number, phi: number, a0: number, da: number): Seg[] {
  const n = Math.max(1, Math.ceil(Math.abs(da) / (Math.PI / 4) - 1e-9));
  const step = da / n, k = (4 / 3) * Math.tan(step / 4);
  const cs = Math.cos(phi), sn = Math.sin(phi);
  const map = (x: number, y: number) => v(c.x + x * cs - y * sn, c.y + x * sn + y * cs);
  const out: Seg[] = [];
  for (let i = 0; i < n; i++) {
    const s = a0 + i * step, e = s + step;
    const cs0 = Math.cos(s), s0 = Math.sin(s), cs1 = Math.cos(e), s1 = Math.sin(e);
    out.push(cubic(
      map(rx * cs0, ry * s0), map(rx * (cs0 - k * s0), ry * (s0 + k * cs0)),
      map(rx * (cs1 + k * s1), ry * (s1 - k * cs1)), map(rx * cs1, ry * s1),
    ));
  }
  return out;
}

export function transformSeg(s: Seg, m: Matrix): Seg[] {
  if (s.k === 'L') return [line(apply(m, s.a), apply(m, s.b))];
  if (s.k === 'C') return [cubic(apply(m, s.p0), apply(m, s.p1), apply(m, s.p2), apply(m, s.p3))];
  if (!isSimilarity(m)) return ellipseCubics(s.c, s.r, s.r, 0, s.a0, s.da).flatMap((q) => transformSeg(q, m));
  const c = apply(m, s.c);
  const flip = m[0] * m[3] - m[1] * m[2] < 0;
  const a0 = angleOf(c, apply(m, startOf(s)));
  return [arc(c, s.r * scaleOf(m), a0, flip ? -s.da : s.da)];
}

/** Arc through three points, passing through `via`. Null when collinear. */
export function arcThrough(a: Vec, via: Vec, b: Vec): Extract<Seg, { k: 'A' }> | null {
  const c = circumcenter(a, via, b);
  if (!c) return null;
  const a0 = angleOf(c, a), am = wrap(angleOf(c, via) - a0), a1 = wrap(angleOf(c, b) - a0);
  const da = am < a1 ? a1 : a1 - TAU;
  return { k: 'A', c, r: dist(c, a), a0, da };
}

export function circumcenter(a: Vec, b: Vec, c: Vec): Vec | null {
  const ab = sub(b, a), ac = sub(c, a), d = 2 * cross(ab, ac);
  if (Math.abs(d) < 1e-9 * Math.max(1, len(ab) * len(ac))) return null;
  const b2 = dot(ab, ab), c2 = dot(ac, ac);
  return v(a.x + (ac.y * b2 - ab.y * c2) / d, a.y + (ab.x * c2 - ac.x * b2) / d);
}

export const tangentAt = (s: Seg, t: number): Vec => {
  let d = derivative(s, t);
  // Degenerate Bézier handles: step slightly inward to get a direction.
  if (len(d) < 1e-9) d = sub(pointAt(s, Math.min(1, t + 1e-4)), pointAt(s, Math.max(0, t - 1e-4)));
  return norm(d);
};
