export interface Vec { x: number; y: number }

export const TAU = Math.PI * 2;
export const EPS = 1e-9;

export const v = (x: number, y: number): Vec => ({ x, y });
export const add = (a: Vec, b: Vec) => v(a.x + b.x, a.y + b.y);
export const sub = (a: Vec, b: Vec) => v(a.x - b.x, a.y - b.y);
export const mul = (a: Vec, s: number) => v(a.x * s, a.y * s);
export const dot = (a: Vec, b: Vec) => a.x * b.x + a.y * b.y;
export const cross = (a: Vec, b: Vec) => a.x * b.y - a.y * b.x;
export const len = (a: Vec) => Math.hypot(a.x, a.y);
export const dist = (a: Vec, b: Vec) => Math.hypot(a.x - b.x, a.y - b.y);
export const norm = (a: Vec) => { const l = len(a); return l < EPS ? v(0, 0) : v(a.x / l, a.y / l); };
export const lerp = (a: Vec, b: Vec, t: number) => v(a.x + (b.x - a.x) * t, a.y + (b.y - a.y) * t);
export const mid = (a: Vec, b: Vec) => lerp(a, b, 0.5);
export const polar = (c: Vec, r: number, a: number) => v(c.x + r * Math.cos(a), c.y + r * Math.sin(a));
export const angleOf = (a: Vec, b: Vec) => Math.atan2(b.y - a.y, b.x - a.x);
export const rotate = (p: Vec, c: Vec, a: number) => {
  const s = Math.sin(a), k = Math.cos(a), x = p.x - c.x, y = p.y - c.y;
  return v(c.x + x * k - y * s, c.y + x * s + y * k);
};
export const rad = (d: number) => (d * Math.PI) / 180;
export const deg = (r: number) => (r * 180) / Math.PI;
/** Angle in [0, 2π). */
export const wrap = (a: number) => ((a % TAU) + TAU) % TAU;
