import { Vec, v } from './vec';

/** Affine matrix in SVG order: [a b c d e f]. */
export type Matrix = [number, number, number, number, number, number];

export const identity: Matrix = [1, 0, 0, 1, 0, 0];
export const apply = (m: Matrix, p: Vec): Vec => v(m[0] * p.x + m[2] * p.y + m[4], m[1] * p.x + m[3] * p.y + m[5]);
export const multiply = (m: Matrix, n: Matrix): Matrix => [
  m[0] * n[0] + m[2] * n[1], m[1] * n[0] + m[3] * n[1],
  m[0] * n[2] + m[2] * n[3], m[1] * n[2] + m[3] * n[3],
  m[0] * n[4] + m[2] * n[5] + m[4], m[1] * n[4] + m[3] * n[5] + m[5],
];
export const translation = (x: number, y: number): Matrix => [1, 0, 0, 1, x, y];
export const scaling = (sx: number, sy: number, c: Vec = v(0, 0)): Matrix => [sx, 0, 0, sy, c.x - sx * c.x, c.y - sy * c.y];
export const rotation = (a: number, c: Vec = v(0, 0)): Matrix => {
  const k = Math.cos(a), s = Math.sin(a);
  return [k, s, -s, k, c.x - k * c.x + s * c.y, c.y - s * c.x - k * c.y];
};
/** Mirror across the line through p at angle a. */
export const mirror = (p: Vec, a: number): Matrix => {
  const k = Math.cos(2 * a), s = Math.sin(2 * a);
  return [k, s, s, -k, p.x - k * p.x - s * p.y, p.y - s * p.x + k * p.y];
};
/** True when the matrix maps circles to circles (rotate, uniform scale, mirror, translate). */
export const isSimilarity = (m: Matrix) => {
  const l1 = Math.hypot(m[0], m[1]), l2 = Math.hypot(m[2], m[3]);
  const d = m[0] * m[2] + m[1] * m[3];
  return Math.abs(l1 - l2) < 1e-9 * Math.max(1, l1) && Math.abs(d) < 1e-9 * Math.max(1, l1 * l2);
};
export const scaleOf = (m: Matrix) => Math.sqrt(Math.abs(m[0] * m[3] - m[1] * m[2]));
