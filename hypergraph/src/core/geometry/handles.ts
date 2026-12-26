import type { EdgeGeometry, GraphEdge, PathSegment, Vec2 } from '../../types';

/**
 * The grab points of an edge's curve, shared by the renderer (draws them) and the select tool
 * (hit-tests and drags them), so the two can never disagree.
 *
 *   bezier     two control points: c1 and c2 (segment index 0)
 *   piecewise  one waypoint per stored segment (`to`), plus the two control points of every
 *              bezier segment
 *   straight   none
 */
export interface EdgeHandle {
  /** Stable within one geometry: "c1", "c2" for a bezier edge, "3.to" / "3.c1" / "3.c2" for piecewise segment 3. */
  key: string;
  /** Index into `geometry.segments` for piecewise edges; 0 for a plain bezier. */
  segment: number;
  part: 'c1' | 'c2' | 'to';
  position: Vec2;
}

export function getEdgeHandles(edge: Pick<GraphEdge, 'geometry'>): EdgeHandle[] {
  const { geometry } = edge;
  if (geometry.kind === 'bezier') {
    return [
      { key: 'c1', segment: 0, part: 'c1', position: geometry.c1 },
      { key: 'c2', segment: 0, part: 'c2', position: geometry.c2 },
    ];
  }
  if (geometry.kind === 'piecewise') {
    const handles: EdgeHandle[] = [];
    geometry.segments.forEach((segment, index) => {
      if (segment.kind === 'bezier') {
        handles.push({ key: `${index}.c1`, segment: index, part: 'c1', position: segment.c1 });
        handles.push({ key: `${index}.c2`, segment: index, part: 'c2', position: segment.c2 });
      }
      handles.push({ key: `${index}.to`, segment: index, part: 'to', position: segment.to });
    });
    return handles;
  }
  return [];
}

/** The topmost handle within `reach` (world units) of `point`; later handles win ties (they are drawn last). */
export function findEdgeHandle(handles: readonly EdgeHandle[], point: Vec2, reach: number): EdgeHandle | null {
  let best: EdgeHandle | null = null;
  let bestDistance = reach;
  for (const handle of handles) {
    const distance = Math.hypot(handle.position.x - point.x, handle.position.y - point.y);
    if (distance <= bestDistance) {
      best = handle;
      bestDistance = distance;
    }
  }
  return best;
}

/** A copy of the geometry with one handle moved to `to`. Straight geometry and unknown handles are returned unchanged. */
export function moveEdgeHandle(geometry: EdgeGeometry, handle: Pick<EdgeHandle, 'segment' | 'part'>, to: Vec2): EdgeGeometry {
  const point = { x: to.x, y: to.y };
  if (geometry.kind === 'bezier') {
    if (handle.part === 'c1') return { ...geometry, c1: point };
    if (handle.part === 'c2') return { ...geometry, c2: point };
    return geometry;
  }
  if (geometry.kind === 'piecewise') {
    const target = geometry.segments[handle.segment];
    if (!target) return geometry;
    let next: PathSegment;
    if (handle.part === 'to') next = { ...target, to: point };
    else if (target.kind === 'bezier') next = handle.part === 'c1' ? { ...target, c1: point } : { ...target, c2: point };
    else return geometry;
    return { kind: 'piecewise', segments: geometry.segments.map((segment, index) => (index === handle.segment ? next : segment)) };
  }
  return geometry;
}

/**
 * Bezier control points that reproduce a straight line between two points (a third and two thirds
 * along it), so switching a straight edge to "bezier" does not move it.
 */
export function straightToBezier(from: Vec2, to: Vec2): { c1: Vec2; c2: Vec2 } {
  return {
    c1: { x: from.x + (to.x - from.x) / 3, y: from.y + (to.y - from.y) / 3 },
    c2: { x: from.x + ((to.x - from.x) * 2) / 3, y: from.y + ((to.y - from.y) * 2) / 3 },
  };
}

/** Radius (CSS px) of an edge handle, on screen: drawn that big and grabbed within that distance, at any zoom. */
export const EDGE_HANDLE_RADIUS_PX = 6;
