import type { AppMode, GraphEdge, GraphNode, GraphObject, GraphView, ObjectRef, Rect, Vec2, Viewport } from '../../types';
import { distanceToSegment, rectsIntersect, segmentIntersectsRect } from '../../utils/math';
import type { StyleResolver } from '../appearance/resolve';
import { own } from '../model/queries';
import { getBadgeBounds } from './bounds';
import { buildEdgeRoute, flattenRoute, getBadgePosition } from './edgePaths';
import { footprintOutline, outlineBounds, pointInOutline, shapeFrame } from './shapes';
import { partScale } from './viewport';

export type Hit =
  | { kind: 'node'; id: string }
  | { kind: 'edge'; id: string }
  | { kind: 'button'; ownerKind: 'node' | 'edge'; ownerId: string; buttonId: string }
  | null;

export interface HitTestOptions {
  /** When given, buttons that are not visible in this mode (ButtonConfig.visibleIn) cannot be hit. */
  mode?: AppMode;
}

/** An edge can always be picked within this many SCREEN pixels of its line, however far out we are zoomed. */
const MIN_EDGE_HIT_SCREEN_PX = 4;

/** Pickable objects in z-order, topmost first. Hidden objects are only pickable in edit mode, where they are drawn as ghosts. */
function topFirst(view: GraphView, mode?: AppMode): GraphObject[] {
  const objects: GraphObject[] = [];
  for (let i = view.zOrder.length - 1; i >= 0; i -= 1) {
    const id = view.zOrder[i];
    const object: GraphObject | undefined = own(view.edges, id) ?? own(view.nodes, id);
    if (object && (!object.hidden || mode === 'edit')) objects.push(object);
  }
  return objects;
}

function nodeContains(node: GraphNode, point: Vec2, styles: StyleResolver, zoom: number): boolean {
  const a = styles.node(node);
  return pointInOutline(footprintOutline(shapeFrame(node.position, a, partScale(a.zoomScaling.shape, zoom))), point);
}

function badgeContains(edge: GraphEdge, view: GraphView, point: Vec2, styles: StyleResolver, zoom: number): boolean {
  const a = styles.edge(edge);
  if (a.badge.shape === 'none') return false;
  const anchor = getBadgePosition(edge, view, styles, zoom);
  return pointInOutline(footprintOutline(shapeFrame(anchor, a.badge, partScale(a.zoomScaling.shape, zoom))), point);
}

function lineContains(edge: GraphEdge, view: GraphView, point: Vec2, styles: StyleResolver, zoom: number): boolean {
  const a = styles.edge(edge);
  const lineWidth = a.line.width * partScale(a.zoomScaling.line, zoom);
  const reach = Math.max(lineWidth / 2 + a.hitPadding, MIN_EDGE_HIT_SCREEN_PX / zoom);

  const route = buildEdgeRoute(edge, view, styles, zoom);
  // Cheap reject: a curve stays inside the box of its control points.
  let minX = route.start.x;
  let maxX = route.start.x;
  let minY = route.start.y;
  let maxY = route.start.y;
  for (const segment of route.segments) {
    const controls = segment.kind === 'line' ? [segment.to] : [segment.c1, segment.c2, segment.to];
    for (const c of controls) {
      minX = Math.min(minX, c.x);
      maxX = Math.max(maxX, c.x);
      minY = Math.min(minY, c.y);
      maxY = Math.max(maxY, c.y);
    }
  }
  if (point.x < minX - reach || point.x > maxX + reach || point.y < minY - reach || point.y > maxY + reach) return false;

  const points = flattenRoute(route, 0.5 / zoom);
  if (points.length === 1) return Math.hypot(point.x - points[0].x, point.y - points[0].y) <= reach;
  for (let i = 1; i < points.length; i += 1) {
    if (distanceToSegment(point, points[i - 1], points[i]) <= reach) return true;
  }
  return false;
}

/**
 * Picks the topmost thing under a WORLD point. Order: buttons, nodes, edge badges, edge lines;
 * within each group the later z-order entry wins. The clickable area of an edge line is its
 * stroke width plus appearance.hitPadding, and never narrower than a few screen pixels, so
 * edges stay easy to hit when zoomed out. Invisible shapes ('none') are hit as their box.
 */
export function hitTest(view: GraphView, worldPoint: Vec2, viewport: Viewport, styles: StyleResolver, options: HitTestOptions = {}): Hit {
  const { zoom } = viewport;
  const objects = topFirst(view, options.mode);

  for (const object of objects) {
    if (object.buttons.length === 0) continue;
    const anchor = object.kind === 'node' ? object.position : getBadgePosition(object, view, styles, zoom);
    for (let i = object.buttons.length - 1; i >= 0; i -= 1) {
      const button = object.buttons[i];
      if (options.mode && button.visibleIn !== 'both' && button.visibleIn !== options.mode) continue;
      const frame = { shape: button.shape, params: {}, center: { x: anchor.x + button.offset.x, y: anchor.y + button.offset.y }, size: button.size };
      if (pointInOutline(footprintOutline(frame), worldPoint)) {
        return { kind: 'button', ownerKind: object.kind, ownerId: object.id, buttonId: button.id };
      }
    }
  }

  for (const object of objects) {
    if (object.kind === 'node' && nodeContains(object, worldPoint, styles, zoom)) return { kind: 'node', id: object.id };
  }
  for (const object of objects) {
    if (object.kind === 'edge' && badgeContains(object, view, worldPoint, styles, zoom)) return { kind: 'edge', id: object.id };
  }
  for (const object of objects) {
    if (object.kind === 'edge' && lineContains(object, view, worldPoint, styles, zoom)) return { kind: 'edge', id: object.id };
  }
  return null;
}

/**
 * Objects intersecting a world-space marquee rectangle, optionally restricted to one kind, in
 * z-order (back to front). A node counts when its shape box touches the marquee; an edge when its
 * line or badge does.
 */
export function hitTestRect(view: GraphView, rect: Rect, styles: StyleResolver, only?: 'node' | 'edge', zoom = 1, mode?: AppMode): ObjectRef[] {
  const found: ObjectRef[] = [];
  for (const id of view.zOrder) {
    const edge = own(view.edges, id);
    if (edge) {
      if ((edge.hidden && mode !== 'edit') || only === 'node') continue;
      const points = flattenRoute(buildEdgeRoute(edge, view, styles, zoom), 1);
      let hit = false;
      for (let i = 1; i < points.length && !hit; i += 1) hit = segmentIntersectsRect(points[i - 1], points[i], rect);
      if (!hit && points.length === 1) hit = segmentIntersectsRect(points[0], points[0], rect);
      if (!hit) {
        const badge = getBadgeBounds(edge, view, styles, zoom);
        hit = badge !== null && rectsIntersect(badge, rect);
      }
      if (hit) found.push({ kind: 'edge', id });
      continue;
    }
    const node = own(view.nodes, id);
    if (!node || (node.hidden && mode !== 'edit') || only === 'edge') continue;
    const a = styles.node(node);
    const box = outlineBounds(footprintOutline(shapeFrame(node.position, a, partScale(a.zoomScaling.shape, zoom))));
    if (box && rectsIntersect(box, rect)) found.push({ kind: 'node', id });
  }
  return found;
}
