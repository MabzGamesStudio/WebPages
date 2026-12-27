/**
 * Locked values. Every edit passes through enforceShape, which re-imposes each
 * locked value on the edited shape. If the locks cannot all hold, the edit is refused.
 */
import { Vec, v, add, mid, dist, deg, rad, angleOf, polar, rotate } from '../geom/vec';
import { line, arc, cubic, arcThrough, Seg } from '../geom/segment';
import { translation, scaling } from '../geom/matrix';
import type { Shape } from './types';
import { shapeBox, transformShape, polygonVertices } from './shapes';
import { setSegment } from './pathEdit';

export function getPath(obj: unknown, path: string): unknown {
  return path.split('.').reduce<any>((o, k) => (o == null ? undefined : o[k]), obj);
}
/** Immutable deep set; returns the object unchanged when the parent path does not exist. */
export function setPath<T>(obj: T, path: string, value: unknown): T {
  const [head, ...rest] = path.split('.');
  const o = obj as any;
  if (o == null || typeof o !== 'object') return obj;
  if (rest.length && o[head] == null) return obj;
  const copy = Array.isArray(o) ? [...o] : { ...o };
  (copy as any)[head] = rest.length ? setPath(o[head], rest.join('.'), value) : value;
  return copy as T;
}

interface Rule { get: (s: any) => unknown; set: (s: any, value: any, prev: any) => any; angle?: boolean }
type Rules = Record<string, Rule>;

const same = (a: Vec, b: Vec) => dist(a, b) < 1e-9;

// Lines: the end the user did not touch stays put.
function lineEnds(s: any, prev: any, length: number, angle: number) {
  if (!same(s.p2, prev.p2) || same(s.p1, prev.p1)) return { ...s, p2: polar(s.p1, length, angle) };
  return { ...s, p1: polar(s.p2, length, angle + Math.PI) };
}
const lineRules: Rules = {
  length: { get: (s) => dist(s.p1, s.p2), set: (s, n, p) => lineEnds(s, p, n, angleOf(s.p1, s.p2)) },
  angle: { angle: true, get: (s) => deg(angleOf(s.p1, s.p2)), set: (s, a, p) => lineEnds(s, p, dist(s.p1, s.p2), rad(a)) },
  'mid.x': { get: (s) => mid(s.p1, s.p2).x, set: (s, x) => { const d = v(x - mid(s.p1, s.p2).x, 0); return { ...s, p1: add(s.p1, d), p2: add(s.p2, d) }; } },
  'mid.y': { get: (s) => mid(s.p1, s.p2).y, set: (s, y) => { const d = v(0, y - mid(s.p1, s.p2).y); return { ...s, p1: add(s.p1, d), p2: add(s.p2, d) }; } },
};

const circleRules: Rules = {
  diameter: { get: (s) => s.r * 2, set: (s, d) => ({ ...s, r: d / 2 }) },
  circumference: { get: (s) => 2 * Math.PI * s.r, set: (s, n) => ({ ...s, r: n / (2 * Math.PI) }) },
  area: { get: (s) => Math.PI * s.r * s.r, set: (s, n) => ({ ...s, r: Math.sqrt(n / Math.PI) }) },
};

const arcStart = (s: any) => polar(s.c, s.r, rad(s.start));
const arcEnd = (s: any) => polar(s.c, s.r, rad(s.start + s.sweep));
function arcBy(s: any, a: Vec, b: Vec) {
  const g = arcThrough(a, polar(s.c, s.r, rad(s.start + s.sweep / 2)), b);
  return g ? { ...s, c: g.c, r: g.r, start: deg(g.a0), sweep: deg(g.da) } : s;
}
const arcRules: Rules = {
  endAngle: { angle: true, get: (s) => s.start + s.sweep, set: (s, e) => ({ ...s, sweep: e - s.start }) },
  arcLength: { get: (s) => Math.abs(rad(s.sweep)) * s.r, set: (s, n) => ({ ...s, sweep: (Math.sign(s.sweep) || 1) * deg(n / s.r) }) },
  chord: { get: (s) => dist(arcStart(s), arcEnd(s)), set: (s, n) => ({ ...s, sweep: (Math.sign(s.sweep) || 1) * deg(2 * Math.asin(Math.min(1, n / (2 * s.r)))) }) },
  'startPt.x': { get: (s) => arcStart(s).x, set: (s, x) => arcBy(s, v(x, arcStart(s).y), arcEnd(s)) },
  'startPt.y': { get: (s) => arcStart(s).y, set: (s, y) => arcBy(s, v(arcStart(s).x, y), arcEnd(s)) },
  'endPt.x': { get: (s) => arcEnd(s).x, set: (s, x) => arcBy(s, arcStart(s), v(x, arcEnd(s).y)) },
  'endPt.y': { get: (s) => arcEnd(s).y, set: (s, y) => arcBy(s, arcStart(s), v(arcEnd(s).x, y)) },
};

/** Resize one rectangle axis, keeping whichever edge the edit left in place. */
function resize(s: any, prev: any, axis: 'x' | 'y', size: number) {
  const key = axis === 'x' ? 'w' : 'h';
  const local = (r: any) => rotate(r.c, v(0, 0), -rad(s.rotation))[axis];
  const now = local(s), before = local(prev);
  let shift = 0;
  if (Math.abs(now - s[key] / 2 - (before - prev[key] / 2)) < 1e-7) shift = (size - s[key]) / 2;
  else if (Math.abs(now + s[key] / 2 - (before + prev[key] / 2)) < 1e-7) shift = (s[key] - size) / 2;
  const d = rotate(axis === 'x' ? v(shift, 0) : v(0, shift), v(0, 0), rad(s.rotation));
  return { ...s, [key]: size, c: add(s.c, d) };
}
const rectRules: Rules = {
  w: { get: (s) => s.w, set: (s, n, p) => resize(s, p, 'x', n) },
  h: { get: (s) => s.h, set: (s, n, p) => resize(s, p, 'y', n) },
  left: { get: (s) => s.c.x - s.w / 2, set: (s, x) => ({ ...s, c: v(x + s.w / 2, s.c.y) }) },
  top: { get: (s) => s.c.y - s.h / 2, set: (s, y) => ({ ...s, c: v(s.c.x, y + s.h / 2) }) },
};

const half = (s: any) => Math.PI / s.sides;
const polygonRules: Rules = {
  apothem: { get: (s) => s.r * Math.cos(half(s)), set: (s, a) => ({ ...s, r: a / Math.cos(half(s)) }) },
  side: { get: (s) => 2 * s.r * Math.sin(half(s)), set: (s, l) => ({ ...s, r: l / (2 * Math.sin(half(s))) }) },
  'v1.x': { get: (s) => polygonVertices(s)[0].x, set: (s, x) => ({ ...s, c: v(s.c.x + x - polygonVertices(s)[0].x, s.c.y) }) },
  'v1.y': { get: (s) => polygonVertices(s)[0].y, set: (s, y) => ({ ...s, c: v(s.c.x, s.c.y + y - polygonVertices(s)[0].y) }) },
};

const boxRules: Rules = {
  'box.x': { get: (s) => shapeBox(s)!.x0, set: (s, x) => transformShape(s, translation(x - shapeBox(s)!.x0, 0)) },
  'box.y': { get: (s) => shapeBox(s)!.y0, set: (s, y) => transformShape(s, translation(0, y - shapeBox(s)!.y0)) },
  'box.w': {
    get: (s) => shapeBox(s)!.x1 - shapeBox(s)!.x0,
    set: (s, w) => { const b = shapeBox(s)!; const k = w / (b.x1 - b.x0); return Number.isFinite(k) && k > 0 ? transformShape(s, scaling(k, k, v(b.x0, b.y0))) : s; },
  },
  'box.h': {
    get: (s) => shapeBox(s)!.y1 - shapeBox(s)!.y0,
    set: (s, h) => { const b = shapeBox(s)!; const k = h / (b.y1 - b.y0); return Number.isFinite(k) && k > 0 ? transformShape(s, scaling(k, k, v(b.x0, b.y0))) : s; },
  },
};

const BY_TYPE: Partial<Record<Shape['type'], Rules>> = {
  line: lineRules, circle: circleRules, arc: arcRules, rect: rectRules, polygon: polygonRules,
};

/** Turn one path segment into the pseudo-shape the line/arc rules understand. */
export const segView = (g: Seg): any =>
  g.k === 'L' ? { type: 'line', p1: g.a, p2: g.b }
    : g.k === 'A' ? { type: 'arc', c: g.c, r: g.r, start: deg(g.a0), sweep: deg(g.da) }
      : { type: 'cubic', ...g };
export const viewSeg = (s: any): Seg =>
  s.type === 'line' ? line(s.p1, s.p2) : s.type === 'arc' ? arc(s.c, s.r, rad(s.start), rad(s.sweep)) : cubic(s.p0, s.p1, s.p2, s.p3);

const cubicRules: Rules = {
  h1Length: { get: (s) => dist(s.p0, s.p1), set: (s, n) => ({ ...s, p1: polar(s.p0, n, angleOf(s.p0, s.p1)) }) },
  h1Angle: { angle: true, get: (s) => deg(angleOf(s.p0, s.p1)), set: (s, a) => ({ ...s, p1: polar(s.p0, dist(s.p0, s.p1), rad(a)) }) },
  h2Length: { get: (s) => dist(s.p3, s.p2), set: (s, n) => ({ ...s, p2: polar(s.p3, n, angleOf(s.p3, s.p2)) }) },
  h2Angle: { angle: true, get: (s) => deg(angleOf(s.p3, s.p2)), set: (s, a) => ({ ...s, p2: polar(s.p3, dist(s.p3, s.p2), rad(a)) }) },
};

/** Text extras are stored only once they are changed, so read their defaults. */
const DEFAULTS: [RegExp, unknown][] = [[/^lineHeight$/, 1.2], [/^kerning$/, true], [/^(tracking|pairs)\./, 0]];
function plain(key: string): Rule {
  const fallback = DEFAULTS.find(([re]) => re.test(key))?.[1];
  return {
    get: (s) => getPath(s, key) ?? fallback,
    set: (s, value) => {
      const parts = key.split('.');
      let out = s;
      // Create missing lists on the way down.
      for (let i = 1; fallback !== undefined && i < parts.length; i++) {
        const parent = parts.slice(0, i).join('.');
        if (getPath(out, parent) == null) out = setPath(out, parent, []);
      }
      return setPath(out, key, structuredClone(value));
    },
  };
}

function ruleFor(shape: Shape, key: string): Rule {
  const seg = /^seg:(\d+):(\d+):(.+)$/.exec(key);
  if (seg) {
    const [i, j, field] = [Number(seg[1]), Number(seg[2]), seg[3]];
    const view = (s: any) => { const g = s.paths?.[i]?.segs[j]; return g ? segView(g) : null; };
    const inner = (x: any) => ({ line: lineRules, arc: { ...circleRules, ...arcRules }, cubic: cubicRules } as Record<string, Rules>)[x.type]?.[field] ?? plain(field);
    return {
      get: (s) => { const x = view(s); return x ? inner(x).get(x) : undefined; },
      set: (s, value, prev) => {
        const x = view(s), p = view(prev);
        if (!x || !p || x.type !== p.type) return s;
        return { ...s, paths: setSegment(s.paths, i, j, viewSeg(inner(x).set(x, value, p))) };
      },
      angle: /angle|^start$/i.test(field),
    };
  }
  return boxRules[key] ?? BY_TYPE[shape.type]?.[key]
    ?? { ...plain(key), angle: key === 'angle' || key === 'rotation' || (shape.type === 'arc' && key === 'start') };
}

function equal(a: unknown, b: unknown, angle?: boolean): boolean {
  if (typeof a === 'number' && typeof b === 'number') {
    let d = a - b;
    if (angle) d -= Math.round(d / 360) * 360;
    return Math.abs(d) <= 1e-7 * Math.max(1, Math.abs(b));
  }
  return a === b || (typeof a === 'object' && JSON.stringify(a) === JSON.stringify(b));
}

/** Style and metadata locks survive a change of geometry type; geometry locks cannot. */
export const isStyleKey = (k: string) => /^(stroke\.|fills\.|opacity$|construction$|name$)/.test(k);
export const hasLocks = (s: Shape) => !!s.fieldLocks?.length;

export function enforceShape(prev: Shape, next: Shape): Shape {
  if (prev === next || !prev.fieldLocks?.length) return next;
  const keys = prev.fieldLocks.filter((k) => next.fieldLocks?.includes(k));
  if (!keys.length) return next;
  if (prev.type !== next.type && keys.some((k) => !isStyleKey(k))) return prev;
  const rules = keys.map((k) => ({ rule: ruleFor(prev, k), value: ruleFor(prev, k).get(prev) }));
  let current = next;
  // Alternating projection: impose each lock in turn until all hold together.
  for (let pass = 0; pass < 200; pass++) {
    let clean = true;
    for (const { rule, value } of rules) {
      if (equal(rule.get(current), value, rule.angle)) continue;
      clean = false;
      const fixed = rule.set(current, value, prev);
      if (fixed === current) return prev;
      current = fixed;
    }
    if (clean) return current;
  }
  return prev;
}

