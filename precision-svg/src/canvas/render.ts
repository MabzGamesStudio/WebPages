import { Seg, SubPath, startOf, bbox, unionBox } from '../geom/segment';
import { rad, TAU } from '../geom/vec';
import type { Paint, Shape } from '../model/types';
import { toPaths, fontString, textLayout, textExtent, shapeBox } from '../model/shapes';
import { linearVector } from '../io/svgExport';

export function trace(ctx: CanvasRenderingContext2D | Path2D, paths: SubPath[]) {
  for (const path of paths) {
    if (!path.segs.length) continue;
    const s = startOf(path.segs[0]);
    ctx.moveTo(s.x, s.y);
    for (const g of path.segs) traceSeg(ctx, g);
    if (path.closed) ctx.closePath();
  }
}
export function traceSeg(ctx: CanvasRenderingContext2D | Path2D, g: Seg) {
  if (g.k === 'L') ctx.lineTo(g.b.x, g.b.y);
  else if (g.k === 'C') ctx.bezierCurveTo(g.p1.x, g.p1.y, g.p2.x, g.p2.y, g.p3.x, g.p3.y);
  else ctx.arc(g.c.x, g.c.y, g.r, g.a0, g.a0 + g.da, g.da < 0);
}

const rgba = (hex: string, a: number) => {
  const n = parseInt(hex.slice(1), 16);
  return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${a})`;
};

type Box = { x0: number; y0: number; x1: number; y1: number };

/** Gradients live in bounding-box units, mirroring SVG's objectBoundingBox. */
function fillWith(ctx: CanvasRenderingContext2D, paint: Paint, box: Box, draw: () => void) {
  ctx.save();
  ctx.globalAlpha *= paint.opacity;
  if (paint.type === 'solid') { ctx.fillStyle = paint.color; draw(); ctx.restore(); return; }
  const w = box.x1 - box.x0 || 1, h = box.y1 - box.y0 || 1;
  const stops = [...paint.stops].sort((a, b) => a.offset - b.offset);
  // Canvas has no spread modes: emulate reflect/repeat by tiling the stops.
  const tiles = paint.spread === 'pad' ? 1 : 9;
  const addStops = (g: CanvasGradient, first: number) => {
    for (let i = 0; i < tiles; i++) {
      const flip = paint.spread === 'reflect' && Math.abs(i + first) % 2 === 1;
      for (const s of flip ? [...stops].reverse() : stops) {
        const o = Math.max(0, Math.min(1, s.offset));
        g.addColorStop((i + (flip ? 1 - o : o)) / tiles, rgba(s.color, s.opacity));
      }
    }
  };
  // The gradient is defined in the unit square; the path is already built in world
  // space, so changing the transform before fill() only remaps the paint.
  let gradient: CanvasGradient;
  if (paint.type === 'linear') {
    const q = linearVector(paint.angle), dx = q.x2 - q.x1, dy = q.y2 - q.y1;
    const first = tiles === 1 ? 0 : -4;
    gradient = ctx.createLinearGradient(q.x1 + first * dx, q.y1 + first * dy, q.x1 + (first + tiles) * dx, q.y1 + (first + tiles) * dy);
    addStops(gradient, first);
  } else {
    gradient = ctx.createRadialGradient(paint.fx, paint.fy, 0, paint.fx + (paint.cx - paint.fx) * tiles, paint.fy + (paint.cy - paint.fy) * tiles, Math.max(1e-4, paint.r * tiles));
    addStops(gradient, 0);
  }
  ctx.translate(box.x0, box.y0);
  ctx.scale(w, h);
  ctx.fillStyle = gradient;
  draw();
  ctx.restore();
}

let scratch: HTMLCanvasElement | null = null;

/** Glyphs can't share a remapped paint transform, so mask a gradient rectangle with the text. */
function gradientText(ctx: CanvasRenderingContext2D, paint: Paint, box: Box, draw: (g: CanvasRenderingContext2D) => void) {
  scratch ??= document.createElement('canvas');
  const { width, height } = ctx.canvas;
  if (scratch.width !== width || scratch.height !== height) { scratch.width = width; scratch.height = height; }
  const g = scratch.getContext('2d')!;
  g.setTransform(1, 0, 0, 1, 0, 0);
  g.globalCompositeOperation = 'source-over';
  g.clearRect(0, 0, width, height);
  g.setTransform(ctx.getTransform());
  g.font = ctx.font;
  g.fontKerning = ctx.fontKerning;
  g.textBaseline = ctx.textBaseline;
  g.fillStyle = '#000';
  draw(g);
  g.globalCompositeOperation = 'source-in';
  g.beginPath();
  // Generous rectangle so ascenders and overhangs are covered.
  g.rect(box.x0 - (box.y1 - box.y0), box.y0 - (box.y1 - box.y0), box.x1 - box.x0 + 2 * (box.y1 - box.y0), 3 * (box.y1 - box.y0));
  fillWith(g, { ...paint, opacity: 1 }, box, () => g.fill());
  ctx.save();
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.globalAlpha *= paint.opacity;
  ctx.drawImage(scratch, 0, 0);
  ctx.restore();
}

export function drawShape(ctx: CanvasRenderingContext2D, s: Shape, outline: boolean, pixel: number, extent: number) {
  if (!s.visible) return;
  const k = s.stroke;
  ctx.save();
  ctx.lineJoin = k.join;
  ctx.lineCap = k.cap;
  const plain = outline || s.construction;
  if (!plain) ctx.globalAlpha = s.opacity;
  const dashes = k.dash.split(/[\s,]+/).map(Number).filter((n) => n >= 0);
  const stroke = (draw: () => void) => {
    if (plain) {
      ctx.strokeStyle = s.construction ? '#0891b2' : '#334155';
      ctx.lineWidth = pixel;
      ctx.setLineDash(s.construction ? [6 * pixel, 4 * pixel] : []);
      draw();
    } else if (k.enabled && k.width > 0) {
      ctx.globalAlpha = s.opacity * k.opacity;
      ctx.strokeStyle = k.color;
      ctx.lineWidth = k.width;
      ctx.setLineDash(k.dash.trim() ? dashes : []);
      draw();
    }
  };
  if (s.type === 'text') {
    ctx.translate(s.p.x, s.p.y);
    ctx.rotate(rad(s.rotation));
    ctx.font = fontString(s);
    ctx.fontKerning = s.kerning === false ? 'none' : 'normal';
    ctx.textBaseline = 'alphabetic';
    const lines = textLayout(s), box = textExtent(s);
    const each = (g: CanvasRenderingContext2D, put: (t: string, x: number, y: number) => void) => {
      for (const l of lines) {
        g.letterSpacing = `${l.at ? 0 : l.spacing}px`;
        if (l.at) l.chars.forEach((c, i) => put(c, l.x + l.at![i], l.y));
        else put(l.chars.join(''), l.x, l.y);
      }
    };
    const fillAll = (g: CanvasRenderingContext2D) => each(g, (t, x, y) => g.fillText(t, x, y));
    if (!plain) {
      for (const paint of s.fills) {
        if (paint.type === 'solid') fillWith(ctx, paint, box, () => fillAll(ctx));
        else gradientText(ctx, paint, box, fillAll);
      }
    }
    stroke(() => each(ctx, (t, x, y) => ctx.strokeText(t, x, y)));
  } else if (s.type === 'xline') {
    const a = rad(s.angle), c = Math.cos(a), n = Math.sin(a);
    ctx.beginPath();
    ctx.moveTo(s.p.x - c * extent, s.p.y - n * extent);
    ctx.lineTo(s.p.x + c * extent, s.p.y + n * extent);
    stroke(() => ctx.stroke());
  } else {
    const paths = toPaths(s);
    ctx.beginPath();
    if (s.type === 'circle') ctx.arc(s.c.x, s.c.y, Math.max(0, s.r), 0, TAU);
    else trace(ctx, paths);
    if (!plain && s.type !== 'line' && s.fills.length) {
      const box = shapeBox(s) ?? unionBox(paths.flatMap((p) => p.segs.map(bbox)));
      if (box) for (const paint of s.fills) fillWith(ctx, paint, box, () => ctx.fill(s.type === 'path' ? 'evenodd' : 'nonzero'));
    }
    stroke(() => ctx.stroke());
  }
  ctx.restore();
}
