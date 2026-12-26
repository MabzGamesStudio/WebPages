import type { DashStyle, GradientSpec, GradientStop, LinePaint, Paint, Rect, ShadowStyle } from '../../types';
import { subdividePolyline, polylineLength } from '../../core/geometry/polyline';
import { clamp } from '../../utils/math';

/* ------------------------------------------------------------------- scale */

/**
 * How many device pixels one unit of the CURRENT coordinate system is. Canvas shadows are
 * measured in device pixels and ignore the transform, so a shadow given in world units has to be
 * multiplied by this.
 */
export function deviceScale(ctx: CanvasRenderingContext2D): number {
  const m = ctx.getTransform();
  return Math.hypot(m.a, m.b);
}

/* ------------------------------------------------------------------ colours */

interface Rgba {
  r: number;
  g: number;
  b: number;
  a: number;
}

let probe: CanvasRenderingContext2D | null | undefined;
const parsed = new Map<string, Rgba | null>();
const SENTINEL = '#010203';

function getProbe(): CanvasRenderingContext2D | null {
  if (probe === undefined) probe = typeof document === 'undefined' ? null : document.createElement('canvas').getContext('2d');
  return probe;
}

/**
 * Any CSS colour string as numbers, by letting the browser normalise it. Null when the browser
 * does not understand it (or there is no browser).
 */
export function parseCssColor(color: string): Rgba | null {
  const cached = parsed.get(color);
  if (cached !== undefined) return cached;

  let result: Rgba | null = null;
  const context = getProbe();
  if (context) {
    context.fillStyle = SENTINEL;
    context.fillStyle = color;
    const normalized = String(context.fillStyle);
    if (normalized !== SENTINEL || color.trim().toLowerCase() === SENTINEL) {
      const hex = /^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(normalized);
      if (hex) {
        result = { r: parseInt(hex[1], 16), g: parseInt(hex[2], 16), b: parseInt(hex[3], 16), a: 1 };
      } else {
        const fn = /^rgba?\(([^)]+)\)$/i.exec(normalized);
        if (fn) {
          const parts = fn[1].split(/[\s,/]+/).filter(Boolean).map(Number);
          if (parts.length >= 3 && parts.every((n) => Number.isFinite(n))) result = { r: parts[0], g: parts[1], b: parts[2], a: parts[3] ?? 1 };
        }
      }
    }
  }
  if (parsed.size > 512) parsed.clear();
  parsed.set(color, result);
  return result;
}

const toRgbaString = (c: Rgba): string => `rgba(${Math.round(c.r)}, ${Math.round(c.g)}, ${Math.round(c.b)}, ${Number(c.a.toFixed(3))})`;

function mix(a: Rgba, b: Rgba, f: number): Rgba {
  return { r: a.r + (b.r - a.r) * f, g: a.g + (b.g - a.g) * f, b: a.b + (b.b - a.b) * f, a: a.a + (b.a - a.a) * f };
}

/** The colour at `t` (0..1) of a gradient: linear mixing between the neighbouring stops, flat before the first and after the last. */
export function sampleStops(stops: readonly GradientStop[], t: number): string | null {
  if (stops.length === 0) return null;
  const sorted = [...stops].sort((a, b) => a.offset - b.offset);
  if (t <= sorted[0].offset) return sorted[0].color;
  const last = sorted[sorted.length - 1];
  if (t >= last.offset) return last.color;
  for (let i = 1; i < sorted.length; i += 1) {
    const hi = sorted[i];
    if (t > hi.offset) continue;
    const lo = sorted[i - 1];
    const span = hi.offset - lo.offset;
    const f = span <= 0 ? 1 : (t - lo.offset) / span;
    const a = parseCssColor(lo.color);
    const b = parseCssColor(hi.color);
    if (!a || !b) return f < 0.5 ? lo.color : hi.color;
    return toRgbaString(mix(a, b, f));
  }
  return last.color;
}

/** One colour that stands for a paint (for things that cannot show a gradient); null for "none". */
export function paintColor(paint: Paint | LinePaint): string | null {
  switch (paint.kind) {
    case 'solid':
      return paint.color;
    case 'gradient':
      return paint.gradient.stops[0]?.color ?? null;
    case 'alongPath':
      return paint.stops[0]?.color ?? null;
    default:
      return null;
  }
}

export function isVisiblePaint(paint: Paint | LinePaint): boolean {
  return paint.kind !== 'none';
}

/* ---------------------------------------------------------------- gradients */

function buildGradient(ctx: CanvasRenderingContext2D, gradient: GradientSpec, bounds: Rect): CanvasGradient | string | null {
  const stops = gradient.stops.filter((s) => Number.isFinite(s.offset) && typeof s.color === 'string');
  if (stops.length === 0) return null;
  if (stops.length === 1) return stops[0].color;

  let canvasGradient: CanvasGradient;
  if (gradient.kind === 'linear') {
    // 0 deg runs left to right, 90 deg top to bottom; the line is long enough for the corners to get the end colours.
    const radians = (gradient.angleDeg * Math.PI) / 180;
    const dx = Math.cos(radians);
    const dy = Math.sin(radians);
    const half = (Math.abs(bounds.w * dx) + Math.abs(bounds.h * dy)) / 2;
    if (!(half > 0)) return stops[0].color;
    const cx = bounds.x + bounds.w / 2;
    const cy = bounds.y + bounds.h / 2;
    canvasGradient = ctx.createLinearGradient(cx - dx * half, cy - dy * half, cx + dx * half, cy + dy * half);
  } else {
    // center and radius are fractions of the box; radius 0.5 reaches the edge of a circle that fills the box
    const cx = bounds.x + gradient.center.x * bounds.w;
    const cy = bounds.y + gradient.center.y * bounds.h;
    const radius = Math.max(gradient.radius * Math.max(bounds.w, bounds.h), 1e-3);
    canvasGradient = ctx.createRadialGradient(cx, cy, 0, cx, cy, radius);
  }
  for (const stop of stops) {
    try {
      canvasGradient.addColorStop(clamp(stop.offset, 0, 1), stop.color);
    } catch {
      // an unparsable colour string: leave that stop out rather than lose the whole paint
    }
  }
  return canvasGradient;
}

/**
 * Converts a Paint (solid / linear / radial gradient) into a canvas fillStyle/strokeStyle.
 * `bounds` is the world-space box the normalized gradient coordinates map onto.
 */
export function toCanvasPaint(ctx: CanvasRenderingContext2D, paint: Paint, bounds: Rect): string | CanvasGradient | null {
  switch (paint.kind) {
    case 'solid':
      return paint.color;
    case 'gradient':
      return buildGradient(ctx, paint.gradient, bounds);
    default:
      return null;
  }
}

/* ------------------------------------------------------------------- dashes */

/**
 * Dash lengths for a dash style, in the units the line is drawn in. `width` is the drawn line
 * width; `scale` stretches custom patterns the same way the line was stretched (zoomScaling).
 * Round and square caps eat half a width at each end of every dash, which the pattern allows for.
 */
export function dashPattern(dash: DashStyle, width: number, cap: CanvasLineCap = 'butt', scale = 1): number[] {
  if (dash === 'solid') return [];
  if (typeof dash === 'object') {
    const pattern = (dash.pattern ?? []).map((n) => n * scale);
    return pattern.length > 0 && pattern.every((n) => Number.isFinite(n) && n >= 0) && pattern.some((n) => n > 0) ? pattern : [];
  }
  const unit = Math.max(width, 1.5 * scale);
  const capped = cap !== 'butt';
  if (dash === 'dotted') return capped ? [0.001, unit * 2 + width] : [unit, unit * 1.5];
  return capped ? [Math.max(4 * unit - width, 0.001), 2.5 * unit + width] : [4 * unit, 2.5 * unit];
}

/* ------------------------------------------------------------------ shadows */

/** Turns the canvas shadow on for `shadow` (world units); a no-op when it is disabled. Call inside save()/restore(). */
export function applyShadow(ctx: CanvasRenderingContext2D, shadow: ShadowStyle): void {
  if (!shadow.enabled) return;
  const scale = deviceScale(ctx);
  ctx.shadowColor = shadow.color;
  ctx.shadowBlur = Math.max(0, shadow.blur) * scale;
  ctx.shadowOffsetX = shadow.offset.x * scale;
  ctx.shadowOffsetY = shadow.offset.y * scale;
}

export function clearShadow(ctx: CanvasRenderingContext2D): void {
  ctx.shadowColor = 'rgba(0, 0, 0, 0)';
  ctx.shadowBlur = 0;
  ctx.shadowOffsetX = 0;
  ctx.shadowOffsetY = 0;
}

/* -------------------------------------------------------------- along a path */

/** Most pieces one line is cut into, however long it is. */
const MAX_PIECES = 500;
/** Each piece overlaps the next by this many device pixels so no hairline gaps show between them. */
const OVERLAP_DEVICE_PX = 0.75;

/**
 * Strokes a polyline with a gradient that follows its arc length. A canvas gradient cannot bend
 * around a curve, so the line is cut into short pieces and every piece gets the colour sampled at
 * its own position along the line.
 *
 * Reads the line width, join, dash pattern and cap from `ctx`, so set those first. Dashes carry on
 * across the pieces. Caps: a solid line gets its round or square caps at the two ends; a dashed
 * line is drawn with flat dash ends (round dash caps would pile up where pieces meet).
 */
export function strokeAlongPath(
  ctx: CanvasRenderingContext2D,
  points: Array<{ x: number; y: number }>,
  paint: Extract<LinePaint, { kind: 'alongPath' }>,
  /** Piece length in world units; longer lines use longer pieces so a line never needs more than MAX_PIECES. */
  step = 4,
): void {
  const stops = paint.stops.filter((s) => Number.isFinite(s.offset) && typeof s.color === 'string');
  if (points.length < 2 || stops.length === 0) return;
  const total = polylineLength(points);
  if (!(total > 0)) return;

  const width = ctx.lineWidth;
  const cap = ctx.lineCap;
  const dash = ctx.getLineDash();
  const baseOffset = ctx.lineDashOffset;
  const solid = dash.length === 0;

  let path = points;
  if (solid && cap === 'square') {
    // a square cap is the line carried on by half its width
    const extend = (from: { x: number; y: number }, towards: { x: number; y: number }): { x: number; y: number } => {
      const length = Math.hypot(from.x - towards.x, from.y - towards.y);
      return length === 0 ? from : { x: from.x + ((from.x - towards.x) / length) * (width / 2), y: from.y + ((from.y - towards.y) / length) * (width / 2) };
    };
    path = [extend(points[0], points[1]), ...points.slice(1, -1), extend(points[points.length - 1], points[points.length - 2])];
  }

  const pathLength = polylineLength(path);
  const pieces = subdividePolyline(path, Math.max(step, pathLength / MAX_PIECES));
  const overlap = OVERLAP_DEVICE_PX / Math.max(deviceScale(ctx), 1e-6);

  ctx.lineCap = 'butt';
  let walked = 0;
  for (let i = 1; i < pieces.length; i += 1) {
    const a = pieces[i - 1];
    const b = pieces[i];
    const length = Math.hypot(b.x - a.x, b.y - a.y);
    if (length === 0) continue;
    const color = sampleStops(stops, (walked + length / 2) / pathLength);
    const end = i === pieces.length - 1 ? b : { x: b.x + ((b.x - a.x) / length) * overlap, y: b.y + ((b.y - a.y) / length) * overlap };
    if (color) {
      ctx.strokeStyle = color;
      ctx.lineDashOffset = baseOffset + walked;
      ctx.beginPath();
      ctx.moveTo(a.x, a.y);
      ctx.lineTo(end.x, end.y);
      ctx.stroke();
    }
    walked += length;
  }
  ctx.lineCap = cap;
  ctx.lineDashOffset = baseOffset;

  if (solid && cap === 'round') {
    for (const [point, t] of [[points[0], 0], [points[points.length - 1], 1]] as const) {
      const color = sampleStops(stops, t);
      if (!color) continue;
      ctx.fillStyle = color;
      ctx.beginPath();
      ctx.arc(point.x, point.y, width / 2, 0, Math.PI * 2);
      ctx.fill();
    }
  }
}
