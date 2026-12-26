import type { GraphEdge, GraphNode, GraphView, PathSegment, Vec2 } from '../../types';
import { clamp } from '../../utils/math';
import type { StyleResolver } from '../appearance/resolve';
import { own } from '../model/queries';
import { footprintOutline, outlineBoundaryPoint, shapeFrame, type ShapeFrame } from './shapes';
import { partScale } from './viewport';

/** A resolved, drawable route in world coordinates, from the tail node to the head node. */
export interface EdgeRoute {
  start: Vec2;
  segments: PathSegment[];
  /** Direction (radians) the route leaves the tail node and arrives at the head node (for arrow heads). */
  startAngle: number;
  endAngle: number;
}

/* ------------------------------------------------------------------ helpers */

const EPSILON = 1e-9;

/** Tolerance (world units) used for arc-length math (lengths, badge position, arrow tangents). */
const ARC_TOLERANCE = 0.25;

/** Direction of `v` in radians; `fallback` is used when `v` has no length, then 0. */
function angleOf(v: Vec2, fallback?: Vec2): number {
  if (Math.hypot(v.x, v.y) > EPSILON) return Math.atan2(v.y, v.x);
  return fallback && Math.hypot(fallback.x, fallback.y) > EPSILON ? Math.atan2(fallback.y, fallback.x) : 0;
}

const sub = (a: Vec2, b: Vec2): Vec2 => ({ x: a.x - b.x, y: a.y - b.y });

function boundary(frame: ShapeFrame, towards: Vec2): Vec2 {
  return outlineBoundaryPoint(footprintOutline(frame), frame.center, towards);
}

function nodeFrame(node: GraphNode, styles: StyleResolver, zoom: number): ShapeFrame {
  const appearance = styles.node(node);
  return shapeFrame(node.position, appearance, partScale(appearance.zoomScaling.shape, zoom));
}

/* ------------------------------------------------------------------- routes */

function straightRoute(tail: ShapeFrame, head: ShapeFrame): EdgeRoute {
  const between = sub(head.center, tail.center);
  // Two nodes on exactly the same spot: there is no direction to attach along.
  if (Math.hypot(between.x, between.y) < EPSILON) {
    return { start: tail.center, segments: [{ kind: 'line', to: head.center }], startAngle: 0, endAngle: 0 };
  }
  let start = boundary(tail, head.center);
  let end = boundary(head, tail.center);
  // Overlapping nodes make the clipped points cross over; fall back to center to center.
  if (between.x * (end.x - start.x) + between.y * (end.y - start.y) < 0) {
    start = tail.center;
    end = head.center;
  }
  const angle = angleOf(sub(end, start), between);
  return { start, segments: [{ kind: 'line', to: end }], startAngle: angle, endAngle: angle };
}

function curveRoute(tail: ShapeFrame, head: ShapeFrame, c1: Vec2, c2: Vec2): EdgeRoute {
  const start = boundary(tail, c1);
  const end = boundary(head, c2);
  const chord = sub(end, start);
  return {
    start,
    segments: [{ kind: 'bezier', c1, c2, to: end }],
    startAngle: angleOf(sub(c1, start), chord),
    endAngle: angleOf(sub(end, c2), chord),
  };
}

/**
 * Waypoint route: the stored segments run from the tail through the waypoints; the final hop
 * to the head node is implicit, so moving the head node never leaves a stale endpoint behind.
 */
function piecewiseRoute(tail: ShapeFrame, head: ShapeFrame, segments: PathSegment[]): EdgeRoute {
  if (segments.length === 0) return straightRoute(tail, head);
  const first = segments[0];
  const lastWaypoint = segments[segments.length - 1].to;
  const firstTarget = first.kind === 'line' ? first.to : first.c1;
  const start = boundary(tail, firstTarget);
  const end = boundary(head, lastWaypoint);
  return {
    start,
    segments: [...segments, { kind: 'line', to: end }],
    startAngle: angleOf(sub(firstTarget, start), sub(end, start)),
    endAngle: angleOf(sub(end, lastWaypoint), sub(end, start)),
  };
}

/** Automatic loop for an edge from a node to itself: a teardrop above the node. */
function loopRoute(frame: ShapeFrame): EdgeRoute {
  const radius = Math.max(frame.size.w, frame.size.h) / 2;
  const reach = radius + Math.max(40, radius * 1.2);
  const spread = 0.55;
  const at = (angle: number): Vec2 => ({
    x: frame.center.x + Math.cos(angle) * reach,
    y: frame.center.y + Math.sin(angle) * reach,
  });
  return curveRoute(frame, frame, at(-Math.PI / 2 - spread), at(-Math.PI / 2 + spread));
}

/**
 * Resolves an edge into its route following edge.geometry (straight / bezier / piecewise),
 * clipped to the outlines of the tail and head nodes. Self-loops (tail === head) get an
 * automatic loop route when the geometry is 'straight'.
 *
 * `zoom` matters only for nodes whose shape does not scale with zoom (their on-screen size is
 * constant, so their world size depends on the zoom level). If an endpoint node is missing
 * (corrupt data) a zero-length route at the edge position is returned instead of throwing, so
 * one bad edge cannot stop a render frame; validateProject reports such edges.
 */
export function buildEdgeRoute(edge: GraphEdge, view: GraphView, styles: StyleResolver, zoom = 1): EdgeRoute {
  const tailNode = own(view.nodes, edge.tail);
  const headNode = own(view.nodes, edge.head);
  if (!tailNode || !headNode) return { start: edge.position, segments: [], startAngle: 0, endAngle: 0 };

  const tail = nodeFrame(tailNode, styles, zoom);
  const head = nodeFrame(headNode, styles, zoom);
  const geometry = edge.geometry;

  if (geometry.kind === 'bezier') return curveRoute(tail, head, geometry.c1, geometry.c2);
  if (geometry.kind === 'piecewise') return piecewiseRoute(tail, head, geometry.segments);
  return tailNode.id === headNode.id ? loopRoute(tail) : straightRoute(tail, head);
}

/* -------------------------------------------------------------- measurement */

function cubicAt(p0: Vec2, c1: Vec2, c2: Vec2, p1: Vec2, t: number): Vec2 {
  const u = 1 - t;
  const a = u * u * u;
  const b = 3 * u * u * t;
  const c = 3 * u * t * t;
  const d = t * t * t;
  return { x: a * p0.x + b * c1.x + c * c2.x + d * p1.x, y: a * p0.y + b * c1.y + c * c2.y + d * p1.y };
}

/** Polyline approximation used for hit testing and along-path gradients. */
export function flattenRoute(route: EdgeRoute, tolerance: number): Vec2[] {
  const tol = Math.max(tolerance, 1e-3);
  const points: Vec2[] = [route.start];
  let cursor = route.start;
  for (const segment of route.segments) {
    if (segment.kind === 'line') {
      points.push(segment.to);
    } else {
      // Linear interpolation error of a cubic over a step h is at most 0.75 * M * h^2, with M the
      // larger second difference of the control polygon.
      const m = Math.max(
        Math.hypot(cursor.x - 2 * segment.c1.x + segment.c2.x, cursor.y - 2 * segment.c1.y + segment.c2.y),
        Math.hypot(segment.c1.x - 2 * segment.c2.x + segment.to.x, segment.c1.y - 2 * segment.c2.y + segment.to.y),
      );
      const steps = clamp(Math.ceil(Math.sqrt((0.75 * m) / tol)), 1, 200);
      for (let i = 1; i < steps; i += 1) points.push(cubicAt(cursor, segment.c1, segment.c2, segment.to, i / steps));
      points.push(segment.to);
    }
    cursor = segment.to;
  }
  return points;
}

export function routeLength(route: EdgeRoute): number {
  const points = flattenRoute(route, ARC_TOLERANCE);
  let length = 0;
  for (let i = 1; i < points.length; i += 1) length += Math.hypot(points[i].x - points[i - 1].x, points[i].y - points[i - 1].y);
  return length;
}

export function routeEnd(route: EdgeRoute): Vec2 {
  return route.segments.length > 0 ? route.segments[route.segments.length - 1].to : route.start;
}

/**
 * Point and tangent angle at fraction t (0..1) of the route's arc length. The ends return the
 * route's exact leaving/arriving angles.
 */
export function pointAndAngleAt(route: EdgeRoute, t: number): { point: Vec2; angle: number } {
  if (!(t > 0)) return { point: route.start, angle: route.startAngle };
  if (t >= 1) return { point: routeEnd(route), angle: route.endAngle };

  const points = flattenRoute(route, ARC_TOLERANCE);
  let total = 0;
  for (let i = 1; i < points.length; i += 1) total += Math.hypot(points[i].x - points[i - 1].x, points[i].y - points[i - 1].y);
  if (total < EPSILON) return { point: route.start, angle: route.startAngle };

  let remaining = t * total;
  for (let i = 1; i < points.length; i += 1) {
    const a = points[i - 1];
    const b = points[i];
    const length = Math.hypot(b.x - a.x, b.y - a.y);
    if (length < EPSILON) continue;
    if (remaining <= length) {
      const f = remaining / length;
      return { point: { x: a.x + (b.x - a.x) * f, y: a.y + (b.y - a.y) * f }, angle: Math.atan2(b.y - a.y, b.x - a.x) };
    }
    remaining -= length;
  }
  return { point: routeEnd(route), angle: route.endAngle };
}

/* -------------------------------------------------------------------- badge */

/** Auto badge position: point along the route at appearance.badgeAnchor (used when badgePlacement === 'auto'). */
export function computeBadgePosition(edge: GraphEdge, view: GraphView, styles: StyleResolver, zoom = 1): Vec2 {
  return pointAndAngleAt(buildEdgeRoute(edge, view, styles, zoom), styles.edge(edge).badgeAnchor).point;
}

/** Where the badge is: `edge.position` when manually placed, otherwise derived from the route. */
export function getBadgePosition(edge: GraphEdge, view: GraphView, styles: StyleResolver, zoom = 1): Vec2 {
  return edge.badgePlacement === 'manual' ? edge.position : computeBadgePosition(edge, view, styles, zoom);
}

/* ------------------------------------------------------------------ drawing */

/** Converts a route to a Path2D (for stroking). */
export function routeToPath2D(route: EdgeRoute): Path2D {
  const path = new Path2D();
  path.moveTo(route.start.x, route.start.y);
  for (const segment of route.segments) {
    if (segment.kind === 'line') path.lineTo(segment.to.x, segment.to.y);
    else path.bezierCurveTo(segment.c1.x, segment.c1.y, segment.c2.x, segment.c2.y, segment.to.x, segment.to.y);
  }
  return path;
}
