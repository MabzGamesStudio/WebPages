import { Vec, v, add, sub, rad, deg, polar, rotate, dist, angleOf, norm, mul, dot, wrap, mid } from '../geom/vec';
import { Seg, SubPath, line, arc, cubic, ellipseCubics, bbox, unionBox, Box, nearest, transformSeg, startOf, endOf, length, boxOf, arcParam } from '../geom/segment';
import { Matrix, apply, isSimilarity, scaleOf, identity } from '../geom/matrix';
import { compile } from '../geom/expr';
import { insidePolygon, flatten, signedArea } from '../geom/region';
import type { Geometry, Shape, Stroke, Paint, Base } from './types';

let counter = 0;
export const uid = () => `s${Date.now().toString(36)}${(counter++).toString(36)}`;

export const defaultStroke = (): Stroke => ({ enabled: true, color: '#111827', width: 2, opacity: 1, cap: 'round', join: 'round', dash: '' });

export const TYPE_NAMES: Record<Geometry['type'], string> = {
  line: 'Segment', xline: 'Infinite line', circle: 'Circle', arc: 'Arc', ellipse: 'Ellipse', rect: 'Rectangle',
  polygon: 'Polygon', path: 'Path', function: 'Function', text: 'Text',
};

export function createShape(g: Geometry, style: { fills: Paint[]; stroke: Stroke; construction?: boolean }): Shape {
  const base: Base = {
    id: uid(), name: TYPE_NAMES[g.type], visible: true, locked: false, opacity: 1,
    construction: !!style.construction || g.type === 'xline',
    fills: structuredClone(style.fills), stroke: { ...style.stroke },
  };
  return { ...base, ...g } as Shape;
}

/** Closed outline with optionally rounded corners, using exact tangent arcs. */
function roundedPolygon(pts: Vec[], radius: number): SubPath {
  const n = pts.length;
  if (radius <= 0) return { closed: true, segs: pts.map((p, i) => line(p, pts[(i + 1) % n])) };
  const corners = pts.map((p, i) => {
    const a = pts[(i - 1 + n) % n], b = pts[(i + 1) % n];
    const u = norm(sub(a, p)), w = norm(sub(b, p));
    const half = Math.acos(Math.max(-1, Math.min(1, dot(u, w)))) / 2;
    const maxT = Math.min(dist(a, p), dist(b, p)) / 2;
    const t = Math.min(radius / Math.tan(half), maxT), r = t * Math.tan(half);
    const p0 = add(p, mul(u, t)), p1 = add(p, mul(w, t));
    const c = add(p, mul(norm(add(u, w)), r / Math.sin(half)));
    const a0 = angleOf(c, p0);
    let da = wrap(angleOf(c, p1) - a0);
    if (da > Math.PI) da -= Math.PI * 2;
    return { p0, p1, seg: arc(c, r, a0, da) };
  });
  const segs: Seg[] = [];
  corners.forEach((k, i) => {
    segs.push(k.seg);
    const next = corners[(i + 1) % n];
    if (dist(k.p1, next.p0) > 1e-9) segs.push(line(k.p1, next.p0));
  });
  return { closed: true, segs };
}

export function polygonVertices(s: Extract<Geometry, { type: 'polygon' }>): Vec[] {
  const n = Math.max(3, Math.round(s.sides)), count = s.star ? n * 2 : n;
  return Array.from({ length: count }, (_, i) =>
    polar(s.c, s.star && i % 2 ? s.inner : s.r, rad(s.rotation - 90) + (i * Math.PI * 2) / count));
}

export const rectCorners = (s: Extract<Geometry, { type: 'rect' }>): Vec[] =>
  [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([x, y]) => rotate(v(s.c.x + (x * s.w) / 2, s.c.y + (y * s.h) / 2), s.c, rad(s.rotation)));

/** Sample a function and fit cubic Hermite pieces using numeric derivatives. Gaps split the path. */
export function functionPaths(s: Extract<Geometry, { type: 'function' }>): SubPath[] {
  let point: (t: number) => Vec;
  try {
    const vars = ['x', 't'];
    const fx = s.mode === 'parametric' ? compile(s.exprX, vars) : null;
    const fy = compile(s.exprY, vars);
    point = (t) => {
      const scope = { t, x: t };
      const q = s.mode === 'parametric' ? v(fx!(scope), fy(scope))
        : s.mode === 'polar' ? polar(v(0, 0), fy(scope), t) : v(t, fy(scope));
      // Math convention inside the plot: +y is up.
      return v(s.origin.x + q.x * s.scale, s.origin.y - q.y * s.scale);
    };
  } catch {
    return [];
  }
  const n = Math.max(2, Math.min(2000, Math.round(s.samples)));
  const h = (s.t1 - s.t0) / n, e = h * 1e-4 || 1e-6;
  const valid = (p: Vec) => Number.isFinite(p.x) && Number.isFinite(p.y) && Math.abs(p.x) < 1e6 && Math.abs(p.y) < 1e6;
  const deriv = (t: number) => {
    const lo = Math.max(s.t0, t - e), hi = Math.min(s.t1, t + e);
    const a = point(lo), b = point(hi);
    return valid(a) && valid(b) && hi > lo ? mul(sub(b, a), 1 / (hi - lo)) : v(0, 0);
  };
  const paths: SubPath[] = [];
  let run: Seg[] = [];
  const flush = () => { if (run.length) paths.push({ segs: run, closed: false }); run = []; };
  for (let i = 0; i < n; i++) {
    const a = s.t0 + i * h, b = a + h, p = point(a), q = point(b), m = point(a + h / 2);
    if (!valid(p) || !valid(q) || !valid(m)) { flush(); continue; }
    // A midpoint far from the chord's neighbourhood means a discontinuity (asymptote).
    if (dist(m, mid(p, q)) > Math.max(20, dist(p, q))) { flush(); continue; }
    run.push(cubic(p, add(p, mul(deriv(a), h / 3)), sub(q, mul(deriv(b), h / 3)), q));
  }
  flush();
  if (s.closed && paths.length === 1) {
    const segs = paths[0].segs, a = startOf(segs[0]), b = endOf(segs[segs.length - 1]);
    if (dist(a, b) > 1e-6) segs.push(line(b, a));
    paths[0].closed = true;
  }
  return paths;
}

const BIG = 100000;

// Shapes are immutable, so their decomposition can be cached per object.
const cache = new WeakMap<Shape, SubPath[]>();
export function toPaths(s: Shape): SubPath[] {
  let paths = cache.get(s);
  if (!paths) cache.set(s, (paths = buildPaths(s)));
  return paths;
}

function buildPaths(s: Shape): SubPath[] {
  switch (s.type) {
    case 'line': return [{ closed: false, segs: [line(s.p1, s.p2)] }];
    case 'xline': return [{ closed: false, segs: [line(polar(s.p, -BIG, rad(s.angle)), polar(s.p, BIG, rad(s.angle)))] }];
    case 'circle': return [{ closed: true, segs: [arc(s.c, s.r, 0, Math.PI), arc(s.c, s.r, Math.PI, Math.PI)] }];
    case 'arc': return [{ closed: false, segs: [arc(s.c, s.r, rad(s.start), rad(s.sweep))] }];
    case 'ellipse': return [{ closed: true, segs: ellipseCubics(s.c, s.rx, s.ry, rad(s.rotation), 0, Math.PI * 2) }];
    case 'rect': return [roundedPolygon(rectCorners(s), s.radius)];
    case 'polygon': return [roundedPolygon(polygonVertices(s), s.corner)];
    case 'path': return s.paths;
    case 'function': return functionPaths(s);
    case 'text': return [];
  }
}

const measurer = typeof document !== 'undefined' ? document.createElement('canvas').getContext('2d') : null;
export const fontString = (s: Extract<Geometry, { type: 'text' }>) =>
  `${s.italic ? 'italic ' : ''}${s.weight} ${s.size}px ${s.font}`;

type TextShape = Extract<Geometry, { type: 'text' }>;
export interface TextLine {
  chars: string[];
  /** Left edge and baseline, relative to the anchor point. */
  x: number; y: number; width: number;
  spacing: number;
  /** Extra space before each character (index 0 is always 0). */
  gaps: number[];
  /** Character start positions from the line's left edge; null when one fillText will do. */
  at: number[] | null;
}

export const lineHeightOf = (s: TextShape) => s.size * (s.lineHeight ?? 1.2);

export function textLayout(s: TextShape): TextLine[] {
  if (measurer) {
    measurer.font = fontString(s);
    measurer.fontKerning = s.kerning === false ? 'none' : 'normal';
  }
  const measure = (t: string) => (measurer ? measurer.measureText(t).width : [...t].length * s.size * 0.6);
  return s.text.split('\n').map((raw, n) => {
    const chars = [...raw];
    const spacing = s.spacing + (s.tracking?.[n] ?? 0);
    const gaps = chars.map((_, i) => (i ? s.pairs?.[n]?.[i - 1] ?? 0 : 0));
    const total = gaps.reduce((a, b) => a + b, 0);
    const width = measure(raw) + spacing * Math.max(0, chars.length - 1) + total;
    let extra = 0;
    const at = gaps.some(Boolean) ? chars.map((_, i) => {
      extra += gaps[i];
      return measure(chars.slice(0, i).join('')) + spacing * i + extra;
    }) : null;
    const x = s.anchor === 'middle' ? -width / 2 : s.anchor === 'end' ? -width : 0;
    return { chars, x, y: n * lineHeightOf(s), width, spacing, gaps, at };
  });
}

/** Bounds of all lines, relative to the anchor. */
export function textExtent(s: TextShape): Box {
  const lines = textLayout(s);
  return boxOf(lines.flatMap((l) => [v(l.x, l.y - s.size * 0.8), v(l.x + l.width, l.y + s.size * 0.2)]));
}

export function textCorners(s: TextShape): Vec[] {
  const b = textExtent(s);
  return [v(b.x0, b.y0), v(b.x1, b.y0), v(b.x1, b.y1), v(b.x0, b.y1)].map((p) => rotate(add(s.p, p), s.p, rad(s.rotation)));
}

export function shapeBox(s: Shape): Box | null {
  if (s.type === 'text') return boxOf(textCorners(s));
  if (s.type === 'xline') return boxOf([s.p]);
  return unionBox(toPaths(s).flatMap((p) => p.segs.map(bbox)));
}

export function hitShape(s: Shape, p: Vec, tol: number): boolean {
  if (s.type === 'text') return insidePolygon(p, textCorners(s));
  const paths = toPaths(s);
  const stroke = s.stroke.enabled ? s.stroke.width / 2 : 0;
  if (paths.some((path) => path.segs.some((g) => nearest(g, p).d <= tol + stroke))) return true;
  if (s.fills.length === 0 || s.type === 'xline') return false;
  // Even-odd across all subpaths, so holes do not register.
  return paths.filter((path) => insidePolygon(p, flatten(path.segs, 24))).length % 2 === 1;
}

export interface Measure { length: number; area: number | null }
export function measure(s: Shape): Measure {
  const paths = toPaths(s);
  const total = paths.reduce((sum, p) => sum + p.segs.reduce((a, g) => a + length(g), 0), 0);
  const closed = paths.length > 0 && paths.every((p) => p.closed);
  let area: number | null = null;
  if (closed) {
    const [outer, ...rest] = paths.map((p) => Math.abs(signedArea(p.segs))).sort((a, b) => b - a);
    area = outer - rest.reduce((a, b) => a + b, 0);
    if (s.type === 'ellipse') area = Math.PI * s.rx * s.ry;
  }
  return { length: total, area };
}

const asPath = (s: Shape, paths: SubPath[]): Shape => {
  const { id, name, visible, locked, construction, opacity, fills, stroke, fieldLocks } = s;
  return { id, name, visible, locked, construction, opacity, fills, stroke, fieldLocks, type: 'path', paths };
};

export const mapPaths = (paths: SubPath[], m: Matrix): SubPath[] =>
  paths.map((p) => ({ closed: p.closed, segs: p.segs.flatMap((g) => transformSeg(g, m)) }));

/** Apply an affine transform, keeping the parametric type whenever it can represent the result. */
export function transformShape(s: Shape, m: Matrix): Shape {
  const similar = isSimilarity(m), k = scaleOf(m), flip = m[0] * m[3] - m[1] * m[2] < 0;
  const turn = deg(Math.atan2(m[1], m[0]));
  const pt = (p: Vec) => apply(m, p);
  const dirAngle = (a: number) => deg(Math.atan2(m[1] * Math.cos(rad(a)) + m[3] * Math.sin(rad(a)), m[0] * Math.cos(rad(a)) + m[2] * Math.sin(rad(a))));
  const translateOnly = m[0] === 1 && m[1] === 0 && m[2] === 0 && m[3] === 1;
  switch (s.type) {
    case 'line': return { ...s, p1: pt(s.p1), p2: pt(s.p2) };
    case 'xline': return { ...s, p: pt(s.p), angle: dirAngle(s.angle) };
    case 'circle': if (similar) return { ...s, c: pt(s.c), r: s.r * k }; break;
    case 'arc': if (similar) return { ...s, c: pt(s.c), r: s.r * k, start: dirAngle(s.start), sweep: flip ? -s.sweep : s.sweep }; break;
    case 'ellipse':
      if (similar) return { ...s, c: pt(s.c), rx: s.rx * k, ry: s.ry * k, rotation: dirAngle(s.rotation) };
      if (m[1] === 0 && m[2] === 0 && s.rotation % 180 === 0) return { ...s, c: pt(s.c), rx: s.rx * Math.abs(m[0]), ry: s.ry * Math.abs(m[3]) };
      break;
    case 'rect':
      if (similar) return { ...s, c: pt(s.c), w: s.w * k, h: s.h * k, radius: s.radius * k, rotation: flip ? turn - s.rotation : s.rotation + turn };
      if (m[1] === 0 && m[2] === 0 && s.rotation % 180 === 0) return { ...s, c: pt(s.c), w: s.w * Math.abs(m[0]), h: s.h * Math.abs(m[3]) };
      break;
    case 'polygon':
      if (similar && !flip) return { ...s, c: pt(s.c), r: s.r * k, inner: s.inner * k, corner: s.corner * k, rotation: s.rotation + turn };
      break;
    case 'function':
      if (translateOnly) return { ...s, origin: pt(s.origin) };
      break;
    case 'text':
      // Text cannot be skewed or mirrored here; scale and rotate it about its anchor.
      return { ...s, p: pt(s.p), size: s.size * k, spacing: s.spacing * k,
        tracking: s.tracking?.map((n) => n * k), pairs: s.pairs?.map((l) => l.map((n) => n * k)), rotation: flip ? s.rotation : s.rotation + turn };
    case 'path': return { ...s, paths: mapPaths(s.paths, m) };
  }
  return asPath(s, mapPaths(toPaths(s), m));
}

export const toPathShape = (s: Shape): Shape => (s.type === 'text' ? s : asPath(s, structuredClone(toPaths(s))));
export const scaledStroke = (s: Shape, m: Matrix = identity): Shape => ({ ...s, stroke: { ...s.stroke, width: s.stroke.width * scaleOf(m) } });

/** Characteristic points used for object snapping. */
export interface KeyPoint { p: Vec; kind: 'end' | 'mid' | 'center' | 'quad' }
export function keyPoints(s: Shape): KeyPoint[] {
  const out: KeyPoint[] = [];
  const push = (kind: KeyPoint['kind'], ...pts: Vec[]) => pts.forEach((p) => out.push({ p, kind }));
  if (s.type === 'text') { push('end', s.p); return out; }
  if (s.type === 'xline') { push('mid', s.p); return out; }
  if (s.type === 'function') {
    for (const path of toPaths(s)) push('end', startOf(path.segs[0]), endOf(path.segs[path.segs.length - 1]));
    push('center', s.origin);
    return out;
  }
  if (s.type === 'circle' || s.type === 'ellipse') {
    push('center', s.c);
    const rot = s.type === 'ellipse' ? rad(s.rotation) : 0;
    const rx = s.type === 'ellipse' ? s.rx : s.r, ry = s.type === 'ellipse' ? s.ry : s.r;
    push('quad', ...[v(rx, 0), v(0, ry), v(-rx, 0), v(0, -ry)].map((q) => rotate(add(s.c, q), s.c, rot)));
    return out;
  }
  if (s.type === 'rect' || s.type === 'polygon') {
    push('center', s.c);
    const verts = s.type === 'rect' ? rectCorners(s) : polygonVertices(s);
    push('end', ...verts);
    push('mid', ...verts.map((p, i) => mid(p, verts[(i + 1) % verts.length])));
    if ((s.type === 'rect' ? s.radius : s.corner) === 0) return out;
  }
  for (const path of toPaths(s)) {
    for (const g of path.segs) {
      push('end', startOf(g), endOf(g));
      if (g.k === 'L') push('mid', mid(g.a, g.b));
      if (g.k === 'A') {
        push('center', g.c);
        push('mid', polar(g.c, g.r, g.a0 + g.da / 2));
        for (let q = 0; q < 4; q++) if (arcParam(g, (q * Math.PI) / 2) !== null) push('quad', polar(g.c, g.r, (q * Math.PI) / 2));
      }
    }
  }
  return out;
}

