import type { NodeShape, Rect, ShapeAppearance, ShapeParams, Size2, Vec2 } from '../../types';
import { clamp } from '../../utils/math';

/**
 * Shapes are described by a pure ShapeOutline. The SAME outline feeds drawing (buildShapePath),
 * clipping of image backgrounds, hit testing (pointInOutline) and edge attachment
 * (outlineBoundaryPoint), so they can never disagree, and none of it needs a canvas context.
 *
 * All shapes are star-convex around their center (a ray from the center crosses the outline
 * exactly once), which is what makes edge attachment well defined.
 */
export type ShapeOutline =
  | { kind: 'none' }
  | { kind: 'ellipse'; cx: number; cy: number; rx: number; ry: number }
  /** `r` is the corner radius (0 = sharp corners). */
  | { kind: 'rect'; x: number; y: number; w: number; h: number; r: number }
  | { kind: 'polygon'; points: Vec2[] };

const DEFAULT_SIDES = 5;
const DEFAULT_CORNER_RATIO = 0.2;
const DEFAULT_STAR_INNER_RATIO = 0.5;

/** Where a shape sits: center in world space plus the size to draw it at. */
export interface ShapeFrame {
  shape: NodeShape;
  params: ShapeParams;
  center: Vec2;
  size: Size2;
}

/** Frame of a shape drawn at `anchor` (+ its own offset), with its size multiplied by `scale`. */
export function shapeFrame(anchor: Vec2, appearance: ShapeAppearance, scale = 1): ShapeFrame {
  return {
    shape: appearance.shape,
    params: appearance.shapeParams,
    center: { x: anchor.x + appearance.offset.x, y: anchor.y + appearance.offset.y },
    size: { w: appearance.size.w * scale, h: appearance.size.h * scale },
  };
}

function finiteOrZero(value: number): number {
  return Number.isFinite(value) ? Math.max(0, value) : 0;
}

/** Points of a regular polygon (or star) scaled to the ellipse rx x ry. */
function ringPoints(center: Vec2, rx: number, ry: number, count: number, startAngle: number, radii: number[] = [1]): Vec2[] {
  const points: Vec2[] = [];
  const total = count * radii.length;
  for (let i = 0; i < total; i += 1) {
    const angle = startAngle + (i * 2 * Math.PI) / total;
    const radius = radii[i % radii.length];
    points.push({ x: center.x + Math.cos(angle) * rx * radius, y: center.y + Math.sin(angle) * ry * radius });
  }
  return points;
}

export function shapeOutline(shape: NodeShape, center: Vec2, size: Size2, params: ShapeParams): ShapeOutline {
  const w = finiteOrZero(size.w);
  const h = finiteOrZero(size.h);
  const hw = w / 2;
  const hh = h / 2;
  const { x: cx, y: cy } = center;

  switch (shape) {
    case 'none':
      return { kind: 'none' };
    case 'circle': {
      const r = Math.min(hw, hh);
      return { kind: 'ellipse', cx, cy, rx: r, ry: r };
    }
    case 'ellipse':
      return { kind: 'ellipse', cx, cy, rx: hw, ry: hh };
    case 'rect':
      return { kind: 'rect', x: cx - hw, y: cy - hh, w, h, r: 0 };
    case 'roundRect': {
      const wanted = params.cornerRadius ?? Math.min(w, h) * DEFAULT_CORNER_RATIO;
      return { kind: 'rect', x: cx - hw, y: cy - hh, w, h, r: clamp(finiteOrZero(wanted), 0, Math.min(hw, hh)) };
    }
    case 'diamond':
      return { kind: 'polygon', points: [{ x: cx, y: cy - hh }, { x: cx + hw, y: cy }, { x: cx, y: cy + hh }, { x: cx - hw, y: cy }] };
    case 'triangle':
      return { kind: 'polygon', points: [{ x: cx, y: cy - hh }, { x: cx + hw, y: cy + hh }, { x: cx - hw, y: cy + hh }] };
    case 'hexagon':
      // Corners left and right, flat top and bottom (suits left-to-right graphs).
      return { kind: 'polygon', points: ringPoints(center, hw, hh, 6, 0) };
    case 'polygon': {
      const sides = clamp(Math.round(params.sides ?? DEFAULT_SIDES), 3, 64);
      return { kind: 'polygon', points: ringPoints(center, hw, hh, sides, -Math.PI / 2) };
    }
    case 'star': {
      // `sides` is the number of star points.
      const points = clamp(Math.round(params.sides ?? DEFAULT_SIDES), 3, 32);
      const inner = clamp(params.innerRadiusRatio ?? DEFAULT_STAR_INNER_RATIO, 0.1, 0.95);
      return { kind: 'polygon', points: ringPoints(center, hw, hh, points, -Math.PI / 2, [1, inner]) };
    }
    default:
      return { kind: 'none' };
  }
}

/**
 * Like shapeOutline, but an invisible shape ('none') still occupies its box. Used where an area
 * is needed even though nothing is filled: hit testing, selection marquee, "zoom to fit".
 */
export function footprintOutline(frame: ShapeFrame): ShapeOutline {
  const shape = frame.shape === 'none' ? 'rect' : frame.shape;
  return shapeOutline(shape, frame.center, frame.size, frame.params);
}

export function frameOutline(frame: ShapeFrame): ShapeOutline {
  return shapeOutline(frame.shape, frame.center, frame.size, frame.params);
}

/** Axis-aligned box around an outline; null for 'none'. */
export function outlineBounds(outline: ShapeOutline): Rect | null {
  switch (outline.kind) {
    case 'none':
      return null;
    case 'ellipse':
      return { x: outline.cx - outline.rx, y: outline.cy - outline.ry, w: 2 * outline.rx, h: 2 * outline.ry };
    case 'rect':
      return { x: outline.x, y: outline.y, w: outline.w, h: outline.h };
    case 'polygon': {
      const xs = outline.points.map((p) => p.x);
      const ys = outline.points.map((p) => p.y);
      const x = Math.min(...xs);
      const y = Math.min(...ys);
      return { x, y, w: Math.max(...xs) - x, h: Math.max(...ys) - y };
    }
    default:
      return null;
  }
}

export function pointInOutline(outline: ShapeOutline, p: Vec2): boolean {
  switch (outline.kind) {
    case 'none':
      return false;
    case 'ellipse': {
      if (outline.rx <= 0 || outline.ry <= 0) return false;
      const dx = (p.x - outline.cx) / outline.rx;
      const dy = (p.y - outline.cy) / outline.ry;
      return dx * dx + dy * dy <= 1;
    }
    case 'rect': {
      // Distance beyond the straight part of the box; > r means outside the rounded corner.
      const dx = Math.max(Math.abs(p.x - (outline.x + outline.w / 2)) - (outline.w / 2 - outline.r), 0);
      const dy = Math.max(Math.abs(p.y - (outline.y + outline.h / 2)) - (outline.h / 2 - outline.r), 0);
      return dx * dx + dy * dy <= outline.r * outline.r;
    }
    case 'polygon': {
      // Even-odd ray casting (also correct for the concave star).
      const { points } = outline;
      let inside = false;
      for (let i = 0, j = points.length - 1; i < points.length; j = i, i += 1) {
        const a = points[i];
        const b = points[j];
        if (a.y > p.y !== b.y > p.y && p.x < ((b.x - a.x) * (p.y - a.y)) / (b.y - a.y) + a.x) inside = !inside;
      }
      return inside;
    }
    default:
      return false;
  }
}

const cross = (a: Vec2, b: Vec2): number => a.x * b.y - a.y * b.x;

/**
 * Point where a ray from `center` towards `target` leaves the outline. `center` must be the
 * outline's own center. A target equal to the center is treated as pointing right.
 */
export function outlineBoundaryPoint(outline: ShapeOutline, center: Vec2, target: Vec2): Vec2 {
  let d = { x: target.x - center.x, y: target.y - center.y };
  if (d.x === 0 && d.y === 0) d = { x: 1, y: 0 };

  switch (outline.kind) {
    case 'none':
      return center;

    case 'ellipse': {
      if (outline.rx <= 0 || outline.ry <= 0) return center;
      const t = 1 / Math.hypot(d.x / outline.rx, d.y / outline.ry);
      return { x: center.x + d.x * t, y: center.y + d.y * t };
    }

    case 'rect': {
      const hw = outline.w / 2;
      const hh = outline.h / 2;
      const tx = d.x === 0 ? Infinity : hw / Math.abs(d.x);
      const ty = d.y === 0 ? Infinity : hh / Math.abs(d.y);
      let t = Math.min(tx, ty);
      const inCorner = outline.r > 0 && Math.abs(d.x * t) > hw - outline.r && Math.abs(d.y * t) > hh - outline.r;
      if (inCorner) {
        // The ray leaves through the rounded corner: intersect it with the corner circle.
        const cc = { x: Math.sign(d.x) * (hw - outline.r), y: Math.sign(d.y) * (hh - outline.r) };
        const a = d.x * d.x + d.y * d.y;
        const b = -2 * (d.x * cc.x + d.y * cc.y);
        const c = cc.x * cc.x + cc.y * cc.y - outline.r * outline.r;
        t = (-b + Math.sqrt(Math.max(0, b * b - 4 * a * c))) / (2 * a);
      }
      return { x: center.x + d.x * t, y: center.y + d.y * t };
    }

    case 'polygon': {
      let best = -Infinity;
      const { points } = outline;
      for (let i = 0; i < points.length; i += 1) {
        const a = points[i];
        const b = points[(i + 1) % points.length];
        const e = { x: b.x - a.x, y: b.y - a.y };
        const w = { x: a.x - center.x, y: a.y - center.y };
        const den = cross(d, e);
        if (Math.abs(den) < 1e-12) continue; // ray parallel to this side
        const t = cross(w, e) / den;
        const s = cross(w, d) / den;
        if (t > 1e-9 && s >= -1e-9 && s <= 1 + 1e-9 && t > best) best = t;
      }
      return best === -Infinity ? center : { x: center.x + d.x * best, y: center.y + d.y * best };
    }

    default:
      return center;
  }
}

/** Path2D of an outline (for fill, stroke and clip). */
export function outlineToPath2D(outline: ShapeOutline): Path2D {
  const path = new Path2D();
  switch (outline.kind) {
    case 'ellipse':
      path.ellipse(outline.cx, outline.cy, outline.rx, outline.ry, 0, 0, Math.PI * 2);
      break;
    case 'rect': {
      const { x, y, w, h, r } = outline;
      if (r <= 0) {
        path.rect(x, y, w, h);
      } else {
        path.moveTo(x + r, y);
        path.arcTo(x + w, y, x + w, y + h, r);
        path.arcTo(x + w, y + h, x, y + h, r);
        path.arcTo(x, y + h, x, y, r);
        path.arcTo(x, y, x + w, y, r);
        path.closePath();
      }
      break;
    }
    case 'polygon':
      outline.points.forEach((p, i) => (i === 0 ? path.moveTo(p.x, p.y) : path.lineTo(p.x, p.y)));
      path.closePath();
      break;
    default:
      break;
  }
  return path;
}

/**
 * Builds a Path2D for a shape centered at `center`. The same outline is used for drawing,
 * hit-testing (pointInOutline) and clipping image backgrounds, so they always agree.
 */
export function buildShapePath(shape: NodeShape, center: Vec2, size: Size2, params: ShapeParams): Path2D {
  return outlineToPath2D(shapeOutline(shape, center, size, params));
}

/** Point where a ray from the shape center towards `target` leaves the shape outline (edge attachment). */
export function shapeBoundaryPoint(shape: NodeShape, center: Vec2, size: Size2, params: ShapeParams, target: Vec2): Vec2 {
  return outlineBoundaryPoint(shapeOutline(shape, center, size, params), center, target);
}
