import type { GraphEdge, GraphNode, GraphObject, GraphView, Rect, ShadowStyle } from '../../types';
import { expandRect } from '../../utils/math';
import type { StyleResolver } from '../appearance/resolve';
import { buildEdgeRoute, flattenRoute, getBadgePosition } from './edgePaths';
import { footprintOutline, outlineBounds, shapeFrame } from './shapes';
import { partScale } from './viewport';

/**
 * World-space boxes used for "zoom to fit", marquee selection and culling. They need resolved
 * styles (sizes live in the cascade), so every function takes a StyleResolver. `zoom` only
 * matters for parts that keep a constant on-screen size; it defaults to 1.
 *
 * Text is not measured (that needs a canvas): labels that spill out of their shape are not
 * included.
 */

export function unionRects(rects: Rect[]): Rect | null {
  if (rects.length === 0) return null;
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const r of rects) {
    minX = Math.min(minX, r.x);
    minY = Math.min(minY, r.y);
    maxX = Math.max(maxX, r.x + r.w);
    maxY = Math.max(maxY, r.y + r.h);
  }
  return { x: minX, y: minY, w: maxX - minX, h: maxY - minY };
}

/** The rect plus its drop shadow (shifted by the shadow offset and blurred). */
function withShadow(rect: Rect, shadow: ShadowStyle): Rect {
  if (!shadow.enabled) return rect;
  const shifted = expandRect({ ...rect, x: rect.x + shadow.offset.x, y: rect.y + shadow.offset.y }, Math.max(0, shadow.blur));
  return unionRects([rect, shifted]) ?? rect;
}

/** World-space bounding box of a node (position + offset + size, plus stroke and shadow). */
export function getNodeBounds(node: GraphNode, styles: StyleResolver, zoom = 1): Rect {
  const a = styles.node(node);
  const frame = shapeFrame(node.position, a, partScale(a.zoomScaling.shape, zoom));
  const box = outlineBounds(footprintOutline(frame)) ?? { x: frame.center.x, y: frame.center.y, w: 0, h: 0 };
  const stroked = a.stroke.paint.kind !== 'none' && a.stroke.width > 0 ? expandRect(box, a.stroke.width / 2) : box;
  return withShadow(stroked, a.shadow);
}

/** Box of an edge's badge (shape + stroke), or null when the badge is invisible. */
export function getBadgeBounds(edge: GraphEdge, view: GraphView, styles: StyleResolver, zoom = 1): Rect | null {
  const a = styles.edge(edge);
  if (a.badge.shape === 'none') return null;
  const anchor = getBadgePosition(edge, view, styles, zoom);
  const frame = shapeFrame(anchor, a.badge, partScale(a.zoomScaling.shape, zoom));
  const box = outlineBounds(footprintOutline(frame));
  if (!box) return null;
  return a.badge.stroke.paint.kind !== 'none' && a.badge.stroke.width > 0 ? expandRect(box, a.badge.stroke.width / 2) : box;
}

/** World-space bounding box of an edge's route, badge and arrow heads. */
export function getEdgeBounds(edge: GraphEdge, view: GraphView, styles: StyleResolver, zoom = 1): Rect {
  const a = styles.edge(edge);
  const route = buildEdgeRoute(edge, view, styles, zoom);
  const points = flattenRoute(route, 1);
  const line = unionRects(points.map((p) => ({ x: p.x, y: p.y, w: 0, h: 0 }))) ?? { x: route.start.x, y: route.start.y, w: 0, h: 0 };

  const headSize = Math.max(a.tailHead.shape === 'none' ? 0 : a.tailHead.size, a.headHead.shape === 'none' ? 0 : a.headHead.size);
  const lineHalf = a.line.paint.kind !== 'none' ? a.line.width / 2 : 0;
  const stroked = withShadow(expandRect(line, Math.max(lineHalf, headSize)), a.line.shadow);

  return unionRects([stroked, getBadgeBounds(edge, view, styles, zoom)].filter((r): r is Rect => r !== null)) ?? stroked;
}

export function getObjectBounds(object: GraphObject, view: GraphView, styles: StyleResolver, zoom = 1): Rect {
  return object.kind === 'node' ? getNodeBounds(object, styles, zoom) : getEdgeBounds(object, view, styles, zoom);
}

/** Bounds of everything visible in a view (for "zoom to fit"); null for an empty view. */
export function getViewBounds(view: GraphView, styles: StyleResolver, zoom = 1): Rect | null {
  const rects: Rect[] = [];
  for (const node of Object.values(view.nodes)) if (!node.hidden) rects.push(getNodeBounds(node, styles, zoom));
  for (const edge of Object.values(view.edges)) if (!edge.hidden) rects.push(getEdgeBounds(edge, view, styles, zoom));
  return unionRects(rects);
}
