import type { Rect, Vec2, Viewport } from '../../types';
import { clamp } from '../../utils/math';

export interface ZoomLimits {
  min: number;
  max: number;
}

/** screen = world * zoom + (viewport.x, viewport.y) */
export function worldToScreen(viewport: Viewport, world: Vec2): Vec2 {
  return { x: world.x * viewport.zoom + viewport.x, y: world.y * viewport.zoom + viewport.y };
}

export function screenToWorld(viewport: Viewport, screen: Vec2): Vec2 {
  return { x: (screen.x - viewport.x) / viewport.zoom, y: (screen.y - viewport.y) / viewport.zoom };
}

/**
 * Zooms by `factor` keeping the world point under `screenAnchor` fixed (wheel / pinch).
 * The resulting zoom is clamped to `limits`; a factor that is not a positive finite number
 * changes nothing.
 */
export function zoomAt(viewport: Viewport, screenAnchor: Vec2, factor: number, limits: ZoomLimits): Viewport {
  if (!Number.isFinite(factor) || factor <= 0) return viewport;
  const zoom = clamp(viewport.zoom * factor, limits.min, limits.max);
  if (zoom === viewport.zoom) return viewport;
  const world = screenToWorld(viewport, screenAnchor);
  return { zoom, x: screenAnchor.x - world.x * zoom, y: screenAnchor.y - world.y * zoom };
}

export function panBy(viewport: Viewport, screenDelta: Vec2): Viewport {
  return { ...viewport, x: viewport.x + screenDelta.x, y: viewport.y + screenDelta.y };
}

/**
 * Viewport that fits `worldBounds` inside a canvas of `canvasSize` (CSS px) with `padding`
 * (CSS px) on every side, centered. Zero-size bounds (a single point) keep zoom 1.
 */
export function fitToBounds(worldBounds: Rect, canvasSize: { w: number; h: number }, padding: number, limits: ZoomLimits): Viewport {
  const availableW = Math.max(1, canvasSize.w - 2 * padding);
  const availableH = Math.max(1, canvasSize.h - 2 * padding);
  const fitX = worldBounds.w > 0 ? availableW / worldBounds.w : Infinity;
  const fitY = worldBounds.h > 0 ? availableH / worldBounds.h : Infinity;
  const fit = Math.min(fitX, fitY);
  const zoom = clamp(Number.isFinite(fit) ? fit : 1, limits.min, limits.max);
  const centerX = worldBounds.x + worldBounds.w / 2;
  const centerY = worldBounds.y + worldBounds.h / 2;
  return { zoom, x: canvasSize.w / 2 - centerX * zoom, y: canvasSize.h / 2 - centerY * zoom };
}

/** World-space rectangle currently visible (for culling). */
export function visibleWorldRect(viewport: Viewport, canvasSize: { w: number; h: number }): Rect {
  return {
    x: -viewport.x / viewport.zoom,
    y: -viewport.y / viewport.zoom,
    w: canvasSize.w / viewport.zoom,
    h: canvasSize.h / viewport.zoom,
  };
}

/**
 * Factor that turns a part's stored world size into the size to draw/hit at `zoom`.
 * Parts that scale with the plane (`scalesWithZoom`) keep their world size; the others keep a
 * constant on-screen size, which means 1 / zoom in world units (see ZoomScaling).
 */
export function partScale(scalesWithZoom: boolean, zoom: number): number {
  return scalesWithZoom || !(zoom > 0) ? 1 : 1 / zoom;
}
