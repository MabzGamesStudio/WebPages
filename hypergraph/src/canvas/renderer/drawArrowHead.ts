import type { ArrowHeadStyle, Vec2 } from '../../types';
import { toCanvasPaint } from './paint';

/** Line width (in the units the style was written in) at which `size` is exactly the head length; wider lines get proportionally longer heads. */
const REFERENCE_LINE_WIDTH = 3;
/** Width of a head relative to its length. */
const HEAD_ASPECT = 0.8;

/**
 * Length of a head along the line. `sizeScale` is the factor the whole edge is drawn with
 * (1 when it scales with the plane, 1 / zoom when it keeps its screen size); `lineWidth` is the
 * width the line is actually drawn with.
 */
export function arrowHeadLength(style: ArrowHeadStyle, lineWidth: number, sizeScale = 1): number {
  const written = lineWidth / Math.max(sizeScale, 1e-9);
  return Math.max(0, style.size) * sizeScale * Math.max(1, written / REFERENCE_LINE_WIDTH);
}

/** Heads that are only an outline: they have no body that could be filled. */
const STROKE_ONLY: ReadonlySet<ArrowHeadStyle['shape']> = new Set(['open', 'bar', 'curved']);

/**
 * Draws an arrow head whose tip sits at `tip`, pointing along `angle` (radians).
 * Handles every ArrowHeadShape: triangle, open, diamond, circle, bar, curved, none.
 * `lineWidth` lets the head grow with a thick line; `sizeScale` is the factor the edge is drawn
 * with (see arrowHeadLength).
 */
export function drawArrowHead(
  ctx: CanvasRenderingContext2D,
  style: ArrowHeadStyle,
  tip: Vec2,
  angle: number,
  lineWidth: number,
  sizeScale = 1,
): void {
  if (style.shape === 'none' || style.fill.kind === 'none') return;
  const length = arrowHeadLength(style, lineWidth, sizeScale);
  if (!(length > 0)) return;
  const width = length * HEAD_ASPECT;

  ctx.save();
  // Local frame: the tip is the origin and the head points along +x, its body lies towards -x.
  ctx.translate(tip.x, tip.y);
  ctx.rotate(angle);

  const paint = toCanvasPaint(ctx, style.fill, { x: -length, y: -width / 2, w: length, h: width });
  if (paint === null) {
    ctx.restore();
    return;
  }
  ctx.fillStyle = paint;
  ctx.strokeStyle = paint;
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';
  ctx.setLineDash([]);

  const hollow = STROKE_ONLY.has(style.shape) || !style.filled;
  // An outline-only head is drawn about as heavy as the line, otherwise it looks frail next to it.
  ctx.lineWidth = hollow ? Math.max(style.strokeWidth * sizeScale, lineWidth * 0.8) : Math.max(0, style.strokeWidth * sizeScale);

  ctx.beginPath();
  switch (style.shape) {
    case 'triangle':
      ctx.moveTo(0, 0);
      ctx.lineTo(-length, -width / 2);
      ctx.lineTo(-length, width / 2);
      ctx.closePath();
      break;
    case 'diamond':
      ctx.moveTo(0, 0);
      ctx.lineTo(-length / 2, -width / 2);
      ctx.lineTo(-length, 0);
      ctx.lineTo(-length / 2, width / 2);
      ctx.closePath();
      break;
    case 'circle':
      ctx.arc(-length / 2, 0, length / 2, 0, Math.PI * 2);
      break;
    case 'open':
      ctx.lineJoin = 'miter';
      ctx.moveTo(-length, -width / 2);
      ctx.lineTo(0, 0);
      ctx.lineTo(-length, width / 2);
      break;
    case 'bar':
      ctx.moveTo(0, -width / 2);
      ctx.lineTo(0, width / 2);
      break;
    case 'curved':
      ctx.moveTo(-length, -width / 2);
      ctx.quadraticCurveTo(-length * 0.35, -width * 0.12, 0, 0);
      ctx.quadraticCurveTo(-length * 0.35, width * 0.12, -length, width / 2);
      break;
    default:
      break;
  }

  if (!hollow) ctx.fill();
  if (hollow || ctx.lineWidth > 0) ctx.stroke();
  ctx.restore();
}

/**
 * How far the line should be shortened at an end so it does not poke through the head (a thick
 * line would stick out of the point of a triangle) or show inside a hollow one.
 */
export function arrowHeadInset(style: ArrowHeadStyle, lineWidth: number, sizeScale = 1): number {
  if (style.shape === 'none' || style.fill.kind === 'none') return 0;
  const length = arrowHeadLength(style, lineWidth, sizeScale);
  const filled = style.filled;
  switch (style.shape) {
    case 'triangle':
      return filled ? length * 0.85 : length;
    case 'diamond':
      return filled ? length * 0.5 : length;
    case 'circle':
      return filled ? length * 0.5 : length;
    default:
      // open / curved / bar: the line runs up to the tip, minus its own round cap
      return Math.min(lineWidth * 0.5, length);
  }
}
