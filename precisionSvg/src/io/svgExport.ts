import { Seg, SubPath, startOf, endOf } from '../geom/segment';
import { rad, polar, TAU } from '../geom/vec';
import type { Doc, Paint, Shape } from '../model/types';
import { toPaths, textLayout } from '../model/shapes';

export const fmt = (n: number, p = 6) => {
  const s = Number(n.toFixed(p));
  return Object.is(s, -0) ? '0' : String(s);
};
const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);

export function pathData(paths: SubPath[], p = 6): string {
  const f = (n: number) => fmt(n, p);
  const out: string[] = [];
  const segment = (g: Seg) => {
    if (g.k === 'L') out.push(`L ${f(g.b.x)} ${f(g.b.y)}`);
    else if (g.k === 'C') out.push(`C ${f(g.p1.x)} ${f(g.p1.y)} ${f(g.p2.x)} ${f(g.p2.y)} ${f(g.p3.x)} ${f(g.p3.y)}`);
    else {
      // SVG cannot express a full turn in one arc command.
      const parts = Math.abs(g.da) > TAU * 0.75 ? 2 : 1;
      for (let i = 1; i <= parts; i++) {
        const e = polar(g.c, g.r, g.a0 + (g.da * i) / parts);
        out.push(`A ${f(g.r)} ${f(g.r)} 0 ${Math.abs(g.da / parts) > Math.PI ? 1 : 0} ${g.da > 0 ? 1 : 0} ${f(e.x)} ${f(e.y)}`);
      }
    }
  };
  for (const path of paths) {
    if (!path.segs.length) continue;
    const s = startOf(path.segs[0]);
    out.push(`M ${f(s.x)} ${f(s.y)}`);
    path.segs.forEach((g, i) => {
      const last = i === path.segs.length - 1;
      // "Z" draws the closing line itself.
      if (last && path.closed && g.k === 'L' && Math.hypot(endOf(g).x - s.x, endOf(g).y - s.y) < 1e-6 && i > 0) return;
      segment(g);
    });
    if (path.closed) out.push('Z');
  }
  return out.join(' ');
}

function geometry(s: Shape): { tag: string; attrs: string; body?: string } {
  const f = fmt;
  const rot = (a: number, x: number, y: number) => (a % 360 ? ` transform="rotate(${f(a)} ${f(x)} ${f(y)})"` : '');
  switch (s.type) {
    case 'line': return { tag: 'line', attrs: `x1="${f(s.p1.x)}" y1="${f(s.p1.y)}" x2="${f(s.p2.x)}" y2="${f(s.p2.y)}"` };
    case 'circle': return { tag: 'circle', attrs: `cx="${f(s.c.x)}" cy="${f(s.c.y)}" r="${f(s.r)}"` };
    case 'ellipse': return { tag: 'ellipse', attrs: `cx="${f(s.c.x)}" cy="${f(s.c.y)}" rx="${f(s.rx)}" ry="${f(s.ry)}"${rot(s.rotation, s.c.x, s.c.y)}` };
    case 'rect': {
      const r = Math.min(s.radius, s.w / 2, s.h / 2);
      return { tag: 'rect', attrs: `x="${f(s.c.x - s.w / 2)}" y="${f(s.c.y - s.h / 2)}" width="${f(s.w)}" height="${f(s.h)}"${r > 0 ? ` rx="${f(r)}"` : ''}${rot(s.rotation, s.c.x, s.c.y)}` };
    }
    case 'text': {
      const lines = textLayout(s);
      const multi = lines.length > 1;
      const body = lines.map((l, n) => {
        // Spaced text is positioned from its left edge so viewers cannot shift it with trailing spacing.
        const manual = s.anchor !== 'start' && (l.spacing !== 0 || l.gaps.some(Boolean));
        const dx = l.gaps.some(Boolean) ? ` dx="${l.gaps.map((g) => f(g)).join(' ')}"` : '';
        const spacing = l.spacing ? ` letter-spacing="${f(l.spacing)}"` : '';
        const text = esc(l.chars.join(''));
        if (!multi && !manual && !dx) return text;
        return `<tspan x="${f(s.p.x + (manual ? l.x : 0))}" y="${f(s.p.y + l.y)}"${manual ? ' text-anchor="start"' : ''}${multi ? spacing : ''}${dx}>${text}</tspan>`;
      }).join('');
      const own = !multi && lines[0].spacing ? ` letter-spacing="${f(lines[0].spacing)}"` : '';
      return {
        tag: 'text',
        attrs: `x="${f(s.p.x)}" y="${f(s.p.y)}" font-family="${esc(s.font)}" font-size="${f(s.size)}" font-weight="${s.weight}"`
          + `${s.italic ? ' font-style="italic"' : ''}${own}${s.kerning === false ? ' font-kerning="none" style="font-kerning:none"' : ''}`
          + ` text-anchor="${s.anchor}" xml:space="preserve"${rot(s.rotation, s.p.x, s.p.y)}`,
        body,
      };
    }
    default: return { tag: 'path', attrs: `d="${pathData(toPaths(s))}"` };
  }
}

/** Gradient vector for an angle, spanning the unit bounding box (same rule as CSS gradients). */
export function linearVector(angle: number) {
  const x = Math.cos(rad(angle)), y = Math.sin(rad(angle)), l = (Math.abs(x) + Math.abs(y)) / 2;
  return { x1: 0.5 - x * l, y1: 0.5 - y * l, x2: 0.5 + x * l, y2: 0.5 + y * l };
}

function gradient(id: string, paint: Exclude<Paint, { type: 'solid' }>): string {
  const stops = [...paint.stops].sort((a, b) => a.offset - b.offset)
    .map((s) => `<stop offset="${fmt(s.offset)}" stop-color="${s.color}"${s.opacity < 1 ? ` stop-opacity="${fmt(s.opacity)}"` : ''}/>`).join('');
  const spread = paint.spread !== 'pad' ? ` spreadMethod="${paint.spread}"` : '';
  if (paint.type === 'linear') {
    const v = linearVector(paint.angle);
    return `<linearGradient id="${id}" x1="${fmt(v.x1)}" y1="${fmt(v.y1)}" x2="${fmt(v.x2)}" y2="${fmt(v.y2)}"${spread}>${stops}</linearGradient>`;
  }
  return `<radialGradient id="${id}" cx="${fmt(paint.cx)}" cy="${fmt(paint.cy)}" r="${fmt(paint.r)}" fx="${fmt(paint.fx)}" fy="${fmt(paint.fy)}"${spread}>${stops}</radialGradient>`;
}

export function toSVG(doc: Doc, opts: { width?: number; height?: number; background?: string | null } = {}): string {
  const { width: W, height: H } = doc.artboard;
  const defs: string[] = [];
  const body: string[] = [];
  for (const s of doc.shapes) {
    if (!s.visible || s.construction) continue;
    const g = geometry(s);
    const elements: string[] = [];
    const tag = (paint: string) => `<${g.tag} ${g.attrs} ${paint}${g.body !== undefined ? `>${g.body}</${g.tag}>` : '/>'}`;
    const layers = s.type === 'line' ? [] : s.fills;
    const fills = layers.map((paint, i) => {
      let value: string;
      if (paint.type === 'solid') value = paint.color;
      else {
        const id = `g-${s.id}-${i}`;
        defs.push(gradient(id, paint));
        value = `url(#${id})`;
      }
      return `fill="${value}"${paint.opacity < 1 ? ` fill-opacity="${fmt(paint.opacity)}"` : ''}${s.type === 'path' ? ' fill-rule="evenodd"' : ''}`;
    });
    const k = s.stroke;
    const stroke = k.enabled && k.width > 0
      ? `stroke="${k.color}" stroke-width="${fmt(k.width)}" stroke-linecap="${k.cap}" stroke-linejoin="${k.join}"`
        + (k.opacity < 1 ? ` stroke-opacity="${fmt(k.opacity)}"` : '') + (k.dash.trim() ? ` stroke-dasharray="${esc(k.dash.trim())}"` : '')
      : '';
    fills.slice(0, -1).forEach((fill) => elements.push(tag(fill)));
    const top = fills[fills.length - 1] ?? 'fill="none"';
    if (fills.length || stroke) elements.push(tag(`${top}${stroke ? ' ' + stroke : ''}`));
    if (!elements.length) continue;
    const op = s.opacity < 1 ? ` opacity="${fmt(s.opacity)}"` : '';
    body.push(elements.length === 1 && !op ? elements[0] : `<g${op}>${elements.join('')}</g>`);
  }
  const bg = opts.background !== undefined ? opts.background : doc.artboard.transparent ? null : doc.artboard.background;
  return [
    `<svg xmlns="http://www.w3.org/2000/svg" width="${fmt(opts.width ?? W)}" height="${fmt(opts.height ?? H)}" viewBox="0 0 ${fmt(W)} ${fmt(H)}">`,
    ...(defs.length ? [`<defs>${defs.join('')}</defs>`] : []),
    ...(bg ? [`<rect width="${fmt(W)}" height="${fmt(H)}" fill="${bg}"/>`] : []),
    ...body,
    '</svg>',
  ].join('\n');
}

