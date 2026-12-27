/** Point-collecting state machine shared by the canvas and the coordinate input. */
import { Vec, v, dist, deg, angleOf, polar, rad, wrap, sub, add } from '../geom/vec';
import { line, cubic, arcThrough, Seg, SubPath } from '../geom/segment';
import { evaluate } from '../geom/expr';
import type { Geometry, Shape } from '../model/types';
import { createShape } from '../model/shapes';
import * as store from '../model/store';
import type { Tool } from '../model/store';

export interface Node { p: Vec; h: Vec | null }
export const draft = {
  points: [] as Vec[],
  nodes: [] as Node[],
  /** Accumulated arc sweep so arcs can exceed 180° in either direction. */
  sweep: 0,
};

export const HINTS: Record<Tool, string> = {
  select: 'Click or box-select. Drag to move, drag grips to reshape.',
  pan: 'Drag to pan. Scroll to zoom.',
  line: 'Segment: start point, end point.',
  polyline: 'Polyline: click points. Enter or double-click finishes; click the first point to close.',
  xline: 'Infinite construction line: a point, then a direction.',
  circle: 'Circle: center, then radius (or type a radius).',
  circle3: 'Circle through three points.',
  arc: 'Arc: center, start point, then sweep (or type degrees).',
  arc3: 'Arc: start, end, then a point on the arc.',
  ellipse: 'Ellipse: center, then corner of its bounding box.',
  rect: 'Rectangle: corner, then opposite corner (or @width,height).',
  polygon: 'Polygon: center, then a vertex. Set side count above.',
  star: 'Star: center, then a tip. Set point count above.',
  bezier: 'Bézier: click or drag to add nodes; drag a handle or node to adjust. Enter finishes; click the first node to close.',
  extend: 'Extrude: click a line end, arc end or straight side, then the point or curve to reach. Click it twice for the next intersection.',
  function: 'Click to place a function plot origin, then edit the formula in Properties.',
  text: 'Click to place text, then edit it in Properties.',
  fill: 'Click inside any enclosed region to create a filled shape.',
  trim: 'Click the piece of a curve to cut away, up to the nearest intersections.',
  fillet: 'Click two segments on the sides you want to keep.',
  measure: 'Click two points to measure.',
};

export function reset() { draft.points = []; draft.nodes = []; draft.sweep = 0; }

export function setTool(tool: Tool) {
  finish();
  reset();
  store.set({ tool, message: '' });
}

export const lastPoint = (): Vec | null =>
  draft.nodes.length ? draft.nodes[draft.nodes.length - 1].p : draft.points[draft.points.length - 1] ?? null;

/** Outgoing handle of a node. Clicked nodes get a smooth one from their neighbours. */
export function handleOf(nodes: Node[], i: number, closed = false): Vec {
  const n = nodes.length, node = nodes[i];
  if (node.h) return node.h;
  const prev = nodes[i - 1] ?? (closed ? nodes[n - 1] : null), next = nodes[i + 1] ?? (closed ? nodes[0] : null);
  if (prev && next) return v((next.p.x - prev.p.x) / 6, (next.p.y - prev.p.y) / 6);
  if (next) return v((next.p.x - node.p.x) / 3, (next.p.y - node.p.y) / 3);
  if (prev) return v((node.p.x - prev.p.x) / 3, (node.p.y - prev.p.y) / 3);
  return v(0, 0);
}

function bezierPath(nodes: Node[], closed: boolean): SubPath {
  const segs: Seg[] = [];
  const n = nodes.length;
  for (let i = 0; i < (closed ? n : n - 1); i++) {
    const j = (i + 1) % n, a = nodes[i], b = nodes[j];
    segs.push(cubic(a.p, add(a.p, handleOf(nodes, i, closed)), sub(b.p, handleOf(nodes, j, closed)), b.p));
  }
  return { segs, closed };
}

function geometryFor(tool: Tool, pts: Vec[]): Geometry | null {
  const [a, b, c] = pts;
  const { settings } = store.get();
  if (!a || !b) return null;
  const r = dist(a, b);
  switch (tool) {
    case 'line': return r > 0 ? { type: 'line', p1: a, p2: b } : null;
    case 'xline': return r > 0 ? { type: 'xline', p: a, angle: deg(angleOf(a, b)) } : null;
    case 'circle': return r > 0 ? { type: 'circle', c: a, r } : null;
    case 'circle3': {
      if (!c) return { type: 'line', p1: a, p2: b };
      const g = arcThrough(a, b, c);
      return g && { type: 'circle', c: g.c, r: g.r };
    }
    case 'arc':
      if (!c) return { type: 'line', p1: a, p2: b };
      return r > 0 && draft.sweep ? { type: 'arc', c: a, r, start: deg(angleOf(a, b)), sweep: deg(draft.sweep) } : null;
    case 'arc3': {
      if (!c) return { type: 'line', p1: a, p2: b };
      const g = arcThrough(a, c, b);
      return g && { type: 'arc', c: g.c, r: g.r, start: deg(g.a0), sweep: deg(g.da) };
    }
    case 'ellipse': {
      const rx = Math.abs(b.x - a.x), ry = Math.abs(b.y - a.y);
      return rx > 0 && ry > 0 ? { type: 'ellipse', c: a, rx, ry, rotation: 0 } : null;
    }
    case 'rect': {
      const w = Math.abs(b.x - a.x), h = Math.abs(b.y - a.y);
      return w > 0 && h > 0 ? { type: 'rect', c: v((a.x + b.x) / 2, (a.y + b.y) / 2), w, h, radius: 0, rotation: 0 } : null;
    }
    case 'polygon':
    case 'star':
      return r > 0 ? {
        type: 'polygon', c: a, r, sides: settings.sides, rotation: deg(angleOf(a, b)) + 90,
        star: tool === 'star', inner: r * 0.45, corner: 0,
      } : null;
    default: return null;
  }
}

const needed = (tool: Tool) => (tool === 'circle3' || tool === 'arc' || tool === 'arc3' ? 3 : 2);

const make = (g: Geometry): Shape => createShape(g, store.get().style);
const emit = (g: Geometry) => store.addShapes([make(g)], false);

export function trackSweep(cursor: Vec) {
  const [c, s] = draft.points;
  if (store.get().tool !== 'arc' || draft.points.length !== 2) return;
  const raw = wrap(angleOf(c, cursor) - angleOf(c, s));
  // Pick whichever equivalent angle is closest to the previous one.
  draft.sweep = [raw, raw - Math.PI * 2].reduce((best, x) => (Math.abs(x - draft.sweep) < Math.abs(best - draft.sweep) ? x : best));
}

export function addPoint(p: Vec) {
  const { tool } = store.get();
  if (tool === 'text') {
    const s = make({ type: 'text', p, text: 'Logo', font: 'Helvetica, Arial, sans-serif', size: 64, weight: 700, italic: false, spacing: 0, anchor: 'start', rotation: 0 });
    if (!s.fills.length) s.fills = [{ type: 'solid', color: '#111827', opacity: 1 }];
    s.stroke.enabled = false;
    store.addShapes([s]);
    store.set({ tool: 'select' });
    return;
  }
  if (tool === 'function') {
    store.addShapes([make({ type: 'function', mode: 'cartesian', exprX: 't', exprY: 'sin(x)', t0: -6.283185307179586, t1: 6.283185307179586, origin: p, scale: 40, samples: 64, closed: false })]);
    store.set({ tool: 'select' });
    return;
  }
  if (tool === 'polyline') {
    if (draft.points.length > 2 && dist(p, draft.points[0]) < 1e-9) return finish(true);
    if (!lastPoint() || dist(p, lastPoint()!) > 1e-9) draft.points.push(p);
  } else if (tool === 'bezier') {
    draft.nodes.push({ p, h: null });
  } else if (tool === 'measure') {
    if (draft.points.length === 2) draft.points = [];
    draft.points.push(p);
  } else {
    if (tool === 'arc' && draft.points.length === 2) trackSweep(p);
    draft.points.push(p);
    if (draft.points.length >= needed(tool)) {
      const g = geometryFor(tool, draft.points);
      reset();
      if (g) emit(g);
      else store.notify('Those points are degenerate, so nothing was created.');
    }
  }
  store.set({});
}

export function finish(close = false) {
  const { tool } = store.get();
  if (tool === 'polyline' && draft.points.length > 1) {
    const pts = draft.points;
    const segs = pts.slice(1).map((q, i) => line(pts[i], q));
    if (close) segs.push(line(pts[pts.length - 1], pts[0]));
    emit({ type: 'path', paths: [{ segs, closed: close }] });
    reset();
  } else if (tool === 'bezier' && draft.nodes.length > 1) {
    // Hand straight over to Select so the handles are there to adjust.
    store.addShapes([make({ type: 'path', paths: [bezierPath(draft.nodes, close)] })]);
    store.set({ tool: 'select', message: 'Drag the round handles to shape the curve. Alt moves one side alone.' });
    reset();
  }
  store.set({});
}

/** Rubber-band shapes for the current draft. */
export function previews(cursor: Vec | null): Shape[] {
  const { tool } = store.get();
  let g: Geometry | null = null;
  if (tool === 'polyline') {
    const pts = cursor ? [...draft.points, cursor] : draft.points;
    if (pts.length > 1) g = { type: 'path', paths: [{ closed: false, segs: pts.slice(1).map((q, i) => line(pts[i], q)) }] };
  } else if (tool === 'bezier') {
    const nodes = cursor ? [...draft.nodes, { p: cursor, h: null }] : draft.nodes;
    if (nodes.length > 1) g = { type: 'path', paths: [bezierPath(nodes, false)] };
  } else if (tool !== 'measure' && cursor && draft.points.length) {
    g = geometryFor(tool, [...draft.points, cursor]);
  }
  return g ? [createShape(g, { ...store.get().style, fills: [] })] : [];
}

/**
 * CAD coordinate entry: "x,y" absolute · "@dx,dy" relative · "len<angle" polar ·
 * a single number is a distance toward the cursor (or degrees for an arc sweep).
 */
export function typed(input: string): boolean {
  const { tool, cursor } = store.get();
  let text = input.trim();
  if (!text) { finish(); return true; }
  const relative = text.startsWith('@');
  if (relative) text = text.slice(1);
  const last = lastPoint();
  const base = last ?? v(0, 0);
  let p: Vec | null = null;
  if (text.includes('<')) {
    const [l, a] = text.split('<').map(evaluate);
    if (l !== null && a !== null) p = polar(base, l, rad(a));
  } else {
    const parts = splitTopLevel(text).map(evaluate);
    if (parts.length === 2 && parts[0] !== null && parts[1] !== null) {
      p = relative ? v(base.x + parts[0], base.y + parts[1]) : v(parts[0], parts[1]);
    } else if (parts.length === 1 && parts[0] !== null && last) {
      const n = parts[0];
      if (tool === 'arc' && draft.points.length === 2) {
        const [c, s] = draft.points;
        draft.sweep = rad(n);
        const g = geometryFor('arc', [c, s, s]);
        reset();
        if (g) emit(g);
        return true;
      }
      const origin = tool === 'arc' || tool === 'circle' ? draft.points[0] : base;
      p = polar(origin, n, cursor && dist(cursor, origin) > 1e-9 ? angleOf(origin, cursor) : 0);
    }
  }
  if (!p) { store.notify(`Could not read "${input}". Try 100,50 · @20,0 · 80<45 · 64`); return false; }
  addPoint(p);
  return true;
}

/** Split on commas that are not inside parentheses, so atan2(1,2) survives. */
function splitTopLevel(s: string): string[] {
  const out = [''];
  let depth = 0;
  for (const ch of s) {
    if (ch === '(') depth++;
    if (ch === ')') depth--;
    if (ch === ',' && depth === 0) out.push('');
    else out[out.length - 1] += ch;
  }
  return out;
}
