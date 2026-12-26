import type { EdgeGeometry, GraphEdge, GraphNode, Id, Vec2 } from '../../types';

/** Distance (world units) between neighbouring lanes of parallel edges, measured at the middle of the curve. */
export const PARALLEL_LANE_GAP = 40;

/** How many edges already connect these two nodes, in either direction (a self-loop pairs a node with itself). */
export function countParallelEdges(edges: Readonly<Record<Id, GraphEdge>>, a: Id, b: Id): number {
  let count = 0;
  for (const edge of Object.values(edges)) {
    if ((edge.tail === a && edge.head === b) || (edge.tail === b && edge.head === a)) count += 1;
  }
  return count;
}

/**
 * The route a NEW edge should get so it does not lie on top of the `existing` ones between the same
 * two nodes. The first edge is straight. Later ones are curves that bow to alternating sides with
 * growing distance: lane +1, -1, +2, -2 ... Lanes are fixed in the world, not relative to each
 * edge's direction: they are measured from the node with the smaller id to the other one. (Lanes
 * relative to the direction of travel would put an A->B edge and a B->A edge on the same side.)
 * The n-th edge between a pair therefore always gets its own lane. A second self-loop and later
 * ones are nested loops above the node; the first self-loop keeps the automatic teardrop of a
 * straight edge.
 *
 * The control points are absolute world positions, like every bezier edge.
 */
export function parallelEdgeGeometry(tail: Pick<GraphNode, 'id' | 'position'>, head: Pick<GraphNode, 'id' | 'position'>, existing: number): EdgeGeometry {
  if (existing <= 0) return { kind: 'straight' };

  if (tail.id === head.id) {
    const { x, y } = tail.position;
    // wide enough to enclose the automatic teardrop, each further loop a step bigger
    const spread = 70 + 50 * existing;
    const height = 100 + 60 * existing;
    return { kind: 'bezier', c1: { x: x - spread, y: y - height }, c2: { x: x + spread, y: y - height } };
  }

  const from = tail.id < head.id ? tail.position : head.position;
  const to = tail.id < head.id ? head.position : tail.position;
  const length = Math.hypot(to.x - from.x, to.y - from.y);
  // to the left of the lane axis on a y-down screen; nodes stacked on one spot get "up"
  const normal: Vec2 = length > 0 ? { x: (to.y - from.y) / length, y: -(to.x - from.x) / length } : { x: 0, y: -1 };
  const lane = Math.ceil(existing / 2) * (existing % 2 === 1 ? 1 : -1);
  // a symmetric cubic bulges 3/4 of its control-point offset at the middle
  const offset = (lane * PARALLEL_LANE_GAP * 4) / 3;
  const along = (t: number): Vec2 => ({
    x: tail.position.x + (head.position.x - tail.position.x) * t + normal.x * offset,
    y: tail.position.y + (head.position.y - tail.position.y) * t + normal.y * offset,
  });
  return { kind: 'bezier', c1: along(1 / 3), c2: along(2 / 3) };
}
