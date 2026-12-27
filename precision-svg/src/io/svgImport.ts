import { v, deg } from '../geom/vec';
import { Matrix, identity, multiply, translation, rotation, scaling } from '../geom/matrix';
import { line, SubPath } from '../geom/segment';
import type { Doc, Geometry, Paint, Shape, Stop, Stroke } from '../model/types';
import { createShape, defaultStroke, transformShape, scaledStroke } from '../model/shapes';
import { parsePath } from './pathParse';

function parseTransform(src: string): Matrix {
  let m = identity;
  for (const [, name, args] of src.matchAll(/(\w+)\s*\(([^)]*)\)/g)) {
    const a = args.split(/[\s,]+/).filter(Boolean).map(Number);
    const rad = ((a[0] ?? 0) * Math.PI) / 180;
    const t: Matrix = name === 'matrix' ? (a as Matrix)
      : name === 'translate' ? translation(a[0], a[1] ?? 0)
      : name === 'scale' ? scaling(a[0], a[1] ?? a[0])
      : name === 'rotate' ? rotation(rad, v(a[1] ?? 0, a[2] ?? 0))
      : name === 'skewX' ? [1, 0, Math.tan(rad), 1, 0, 0]
      : name === 'skewY' ? [1, Math.tan(rad), 0, 1, 0, 0] : identity;
    m = multiply(m, t);
  }
  return m;
}

let colorCtx: CanvasRenderingContext2D | null = null;
export function toHex(color: string): string {
  colorCtx ??= document.createElement('canvas').getContext('2d');
  colorCtx!.fillStyle = '#000000';
  colorCtx!.fillStyle = color;
  const c = String(colorCtx!.fillStyle);
  if (c.startsWith('#')) return c;
  const [r, g, b] = c.match(/[\d.]+/g)!.map(Number);
  return '#' + [r, g, b].map((n) => Math.round(n).toString(16).padStart(2, '0')).join('');
}

const STYLE_KEYS = ['fill', 'stroke', 'stroke-width', 'fill-opacity', 'stroke-opacity', 'stroke-linecap', 'stroke-linejoin', 'stroke-dasharray', 'font-family', 'font-size', 'font-weight', 'font-style', 'text-anchor', 'letter-spacing', 'display', 'visibility'] as const;
type Style = Partial<Record<(typeof STYLE_KEYS)[number], string>>;

export function importSVG(text: string): Doc {
  const dom = new DOMParser().parseFromString(text, 'image/svg+xml');
  const root = dom.documentElement;
  if (root.localName !== 'svg' || dom.querySelector('parsererror')) throw new Error('Not a valid SVG file');
  const vb = root.getAttribute('viewBox')?.split(/[\s,]+/).map(Number);
  const width = vb?.[2] || parseFloat(root.getAttribute('width') ?? '') || 512;
  const height = vb?.[3] || parseFloat(root.getAttribute('height') ?? '') || 512;

  // Minimal stylesheet support: single-class and element selectors.
  const rules: [string, string][] = [];
  dom.querySelectorAll('style').forEach((el) => {
    for (const [, sel, body] of (el.textContent ?? '').matchAll(/([^{}]+)\{([^}]*)\}/g))
      sel.split(',').forEach((s) => rules.push([s.trim(), body]));
  });
  const declarations = (css: string, into: Style) => {
    for (const d of css.split(';')) {
      const [k, ...rest] = d.split(':');
      if (rest.length) (into as Record<string, string>)[k.trim()] = rest.join(':').trim();
    }
  };
  const styleOf = (el: Element, parent: Style): Style => {
    const s: Style = { ...parent };
    for (const k of STYLE_KEYS) { const a = el.getAttribute(k); if (a !== null) s[k] = a; }
    for (const [sel, body] of rules) { try { if (el.matches(sel)) declarations(body, s); } catch { /* unsupported selector */ } }
    declarations(el.getAttribute('style') ?? '', s);
    return s;
  };

  const coord = (val: string | null, fallback: number) => {
    if (val === null) return fallback;
    const n = parseFloat(val);
    return val.trim().endsWith('%') ? n / 100 : n;
  };
  const gradientPaint = (id: string): Paint | null => {
    const g = dom.getElementById(id);
    if (!g) return null;
    const href = (g.getAttribute('href') ?? g.getAttribute('xlink:href'))?.slice(1);
    const source = g.querySelector('stop') ? g : href ? dom.getElementById(href) : g;
    const stops: Stop[] = [...(source?.querySelectorAll('stop') ?? [])].map((el) => {
      const st: Record<string, string> = {};
      declarations(el.getAttribute('style') ?? '', st as Style);
      return {
        offset: coord(el.getAttribute('offset'), 0),
        color: toHex(st['stop-color'] ?? el.getAttribute('stop-color') ?? '#000'),
        opacity: Number(st['stop-opacity'] ?? el.getAttribute('stop-opacity') ?? 1),
      };
    });
    if (!stops.length) return null;
    const spread = (g.getAttribute('spreadMethod') ?? 'pad') as 'pad';
    if (g.localName === 'radialGradient') {
      const cx = coord(g.getAttribute('cx'), 0.5), cy = coord(g.getAttribute('cy'), 0.5);
      return { type: 'radial', cx, cy, r: coord(g.getAttribute('r'), 0.5), fx: coord(g.getAttribute('fx'), cx), fy: coord(g.getAttribute('fy'), cy), stops, opacity: 1, spread };
    }
    const dx = coord(g.getAttribute('x2'), 1) - coord(g.getAttribute('x1'), 0), dy = coord(g.getAttribute('y2'), 0) - coord(g.getAttribute('y1'), 0);
    return { type: 'linear', angle: deg(Math.atan2(dy, dx)), stops, opacity: 1, spread };
  };
  const paintOf = (value: string, opacity: number): Paint | null => {
    if (value === 'none' || value === 'transparent') return null;
    const url = /url\(["']?#([^"')]+)/.exec(value);
    if (url) { const p = gradientPaint(url[1]); return p && { ...p, opacity }; }
    return { type: 'solid', color: toHex(value === 'currentColor' ? '#000' : value), opacity };
  };

  const shapes: Shape[] = [];
  const walk = (el: Element, m: Matrix, inherited: Style, opacity: number, depth: number) => {
    const tag = el.localName;
    if (['defs', 'style', 'clipPath', 'mask', 'pattern', 'symbol', 'marker', 'title', 'desc', 'metadata'].includes(tag) && depth === 0) return;
    if (depth > 8) return;
    const style = styleOf(el, inherited);
    if (style.display === 'none' || style.visibility === 'hidden') return;
    const local = multiply(m, parseTransform(el.getAttribute('transform') ?? ''));
    const alpha = opacity * Number(el.getAttribute('opacity') ?? 1);
    const n = (a: string) => parseFloat(el.getAttribute(a) ?? '0') || 0;
    if (tag === 'svg' || tag === 'g' || tag === 'a') {
      [...el.children].forEach((c) => walk(c, local, style, alpha, 0));
      return;
    }
    if (tag === 'use') {
      const ref = dom.getElementById((el.getAttribute('href') ?? el.getAttribute('xlink:href') ?? '').slice(1));
      if (ref) walk(ref, multiply(local, translation(n('x'), n('y'))), style, alpha, depth + 1);
      return;
    }
    let g: Geometry | null = null;
    const points = () => {
      const a = (el.getAttribute('points') ?? '').split(/[\s,]+/).filter(Boolean).map(Number);
      return Array.from({ length: Math.floor(a.length / 2) }, (_, i) => v(a[2 * i], a[2 * i + 1]));
    };
    if (tag === 'line') g = { type: 'line', p1: v(n('x1'), n('y1')), p2: v(n('x2'), n('y2')) };
    else if (tag === 'circle') g = { type: 'circle', c: v(n('cx'), n('cy')), r: n('r') };
    else if (tag === 'ellipse') g = { type: 'ellipse', c: v(n('cx'), n('cy')), rx: n('rx'), ry: n('ry'), rotation: 0 };
    else if (tag === 'rect') g = { type: 'rect', c: v(n('x') + n('width') / 2, n('y') + n('height') / 2), w: n('width'), h: n('height'), radius: n('rx') || n('ry'), rotation: 0 };
    else if (tag === 'polyline' || tag === 'polygon') {
      const p = points(), closed = tag === 'polygon';
      if (p.length > 1) {
        const segs = p.slice(1).map((q, i) => line(p[i], q));
        if (closed) segs.push(line(p[p.length - 1], p[0]));
        g = { type: 'path', paths: [{ segs, closed }] };
      }
    } else if (tag === 'path') {
      let paths: SubPath[] = [];
      try { paths = parsePath(el.getAttribute('d') ?? ''); } catch { /* skip malformed path */ }
      if (paths.length) g = { type: 'path', paths };
    } else if (tag === 'text') {
      const spans = [...el.children].filter((c) => c.localName === 'tspan');
      // Each tspan with its own baseline is a line.
      const rows = spans.length && spans.every((c) => c.hasAttribute('y') || c.hasAttribute('dy')) ? spans : null;
      const size = parseFloat(style['font-size'] ?? '16');
      let baseline = n('y');
      const ys = rows?.map((c) => (baseline = c.hasAttribute('y') ? parseFloat(c.getAttribute('y')!) : baseline + parseFloat(c.getAttribute('dy')!)));
      const global = parseFloat(style['letter-spacing'] ?? '0') || 0;
      const extra = (rows ?? []).map((c) => (parseFloat(c.getAttribute('letter-spacing') ?? '') || global) - global);
      const gaps = (rows ?? spans.slice(0, 1)).map((c) => (c.getAttribute('dx') ?? '').split(/[\s,]+/).filter(Boolean).slice(1).map(Number));
      g = {
        type: 'text', p: v(n('x'), ys?.[0] ?? n('y')),
        text: rows ? rows.map((c) => c.textContent ?? '').join('\n') : el.textContent?.trim() ?? '',
        ...(ys && ys.length > 1 && { lineHeight: (ys[ys.length - 1] - ys[0]) / (ys.length - 1) / size }),
        ...(extra.some(Boolean) && { tracking: extra }),
        ...(gaps.some((x) => x.length) && { pairs: gaps }),
        ...(el.getAttribute('font-kerning') === 'none' && { kerning: false }), font: style['font-family'] ?? 'sans-serif',
        size: parseFloat(style['font-size'] ?? '16'), weight: style['font-weight'] === 'bold' ? 700 : parseInt(style['font-weight'] ?? '400') || 400,
        italic: style['font-style'] === 'italic', spacing: parseFloat(style['letter-spacing'] ?? '0') || 0,
        anchor: (style['text-anchor'] as 'start') ?? 'start', rotation: 0,
      };
    }
    if (!g) return;
    const fill = paintOf(style.fill ?? '#000000', Number(style['fill-opacity'] ?? 1));
    const sc = style.stroke && style.stroke !== 'none' ? paintOf(style.stroke, 1) : null;
    const stroke: Stroke = {
      ...defaultStroke(), enabled: !!sc,
      color: sc?.type === 'solid' ? sc.color : sc ? sc.stops[0].color : '#000000',
      width: parseFloat(style['stroke-width'] ?? '1'), opacity: Number(style['stroke-opacity'] ?? 1),
      cap: (style['stroke-linecap'] as Stroke['cap']) ?? 'butt', join: (style['stroke-linejoin'] as Stroke['join']) ?? 'miter',
      dash: style['stroke-dasharray'] === 'none' ? '' : style['stroke-dasharray'] ?? '',
    };
    const shape = createShape(g, { fills: fill && tag !== 'line' ? [fill] : [], stroke });
    shape.opacity = alpha;
    if (el.id) shape.name = el.id;
    const isIdentity = local.every((x, i) => x === identity[i]);
    shapes.push(isIdentity ? shape : scaledStroke(transformShape(shape, local), local));
  };
  const origin = translation(-(vb?.[0] || 0), -(vb?.[1] || 0));
  [...root.children].forEach((c) => walk(c, origin, styleOf(root, {}), 1, 0));

  // A full-size plain rect at the back is the artboard background.
  let background = '#ffffff', transparent = true;
  const first = shapes[0];
  if (first?.type === 'rect' && !first.stroke.enabled && first.radius === 0 && first.fills.length === 1 && first.fills[0].type === 'solid'
    && first.opacity === 1 && Math.abs(first.w - width) < 1e-6 && Math.abs(first.h - height) < 1e-6 && Math.abs(first.c.x - width / 2) < 1e-6) {
    background = first.fills[0].color; transparent = false; shapes.shift();
  }
  return { artboard: { width, height, background, transparent }, shapes };
}
