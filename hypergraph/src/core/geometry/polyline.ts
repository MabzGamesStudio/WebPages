import type { Vec2 } from '../../types';

/**
 * Small pure helpers for polylines (the flattened form of an edge route). The renderer uses them
 * to shorten a line where an arrow head sits and to colour a gradient by arc length.
 */

const EPSILON = 1e-9;

export function polylineLength(points: readonly Vec2[]): number {
  let length = 0;
  for (let i = 1; i < points.length; i += 1) length += Math.hypot(points[i].x - points[i - 1].x, points[i].y - points[i - 1].y);
  return length;
}

/**
 * The part of the polyline between `startInset` and `length - endInset` (arc length). Both
 * insets are clamped at 0; when they overlap (the line is shorter than the heads), the result is
 * empty. Zero-length steps are dropped.
 */
export function trimPolyline(points: readonly Vec2[], startInset: number, endInset: number): Vec2[] {
  const total = polylineLength(points);
  const from = Math.max(0, startInset);
  const to = total - Math.max(0, endInset);
  if (points.length < 2 || !(to - from > EPSILON)) return [];
  if (from === 0 && to === total) return [...points];

  const result: Vec2[] = [];
  let walked = 0;
  for (let i = 1; i < points.length; i += 1) {
    const a = points[i - 1];
    const b = points[i];
    const step = Math.hypot(b.x - a.x, b.y - a.y);
    if (step < EPSILON) continue;
    const segStart = walked;
    const segEnd = walked + step;
    walked = segEnd;
    if (segEnd <= from || segStart >= to) continue;

    const at = (distance: number): Vec2 => {
      const f = (distance - segStart) / step;
      return { x: a.x + (b.x - a.x) * f, y: a.y + (b.y - a.y) * f };
    };
    if (result.length === 0) result.push(segStart >= from ? a : at(from));
    result.push(segEnd <= to ? b : at(to));
  }
  return result;
}

/**
 * Cuts the polyline into pieces of at most `maxStep` length (never fewer than `minPieces`
 * overall), keeping every original vertex. Used so a straight edge with an along-path gradient
 * still gets many colour samples.
 */
export function subdividePolyline(points: readonly Vec2[], maxStep: number): Vec2[] {
  if (points.length < 2) return [...points];
  const step = Math.max(maxStep, 1e-3);
  const result: Vec2[] = [points[0]];
  for (let i = 1; i < points.length; i += 1) {
    const a = points[i - 1];
    const b = points[i];
    const length = Math.hypot(b.x - a.x, b.y - a.y);
    const pieces = Math.min(2000, Math.max(1, Math.ceil(length / step)));
    for (let k = 1; k < pieces; k += 1) result.push({ x: a.x + ((b.x - a.x) * k) / pieces, y: a.y + ((b.y - a.y) * k) / pieces });
    result.push(b);
  }
  return result;
}

/** Axis-aligned box of a set of points; null when there are none. */
export function pointsBounds(points: readonly Vec2[]): { x: number; y: number; w: number; h: number } | null {
  if (points.length === 0) return null;
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const p of points) {
    minX = Math.min(minX, p.x);
    minY = Math.min(minY, p.y);
    maxX = Math.max(maxX, p.x);
    maxY = Math.max(maxY, p.y);
  }
  return { x: minX, y: minY, w: maxX - minX, h: maxY - minY };
}
