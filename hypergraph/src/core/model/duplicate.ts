import type { GraphEdge, GraphNode, GraphView, Id, ObjectRef, Vec2 } from '../../types';
import { cloneData } from '../../utils/deepMerge';
import { newId } from '../../utils/id';
import { shiftEdge } from './mutations';
import { own } from './queries';

/** How far (world units, right and down) copies sit from their originals, so they do not hide them. */
export const DUPLICATE_OFFSET: Vec2 = { x: 24, y: 24 };

export interface DuplicatePlan {
  /** Brand-new nodes (fresh ids), in the order of their originals in the view. */
  nodes: GraphNode[];
  /** Brand-new edges between the new nodes, in the order of their originals. */
  edges: GraphEdge[];
  /** Selected objects that were not copied: unknown ids, portal nodes, and edges whose two ends were not both copied. */
  skipped: ObjectRef[];
  /** Copied originals that own a subgraph. The copy has none (a view can only have one owner). */
  withoutSubgraph: ObjectRef[];
}

/**
 * Pure: prepares copies of `refs` for insertion into the same view (`addMany(draft, view.id, plan.nodes, plan.edges)`).
 *
 *  - Every selected node is copied except portal nodes, which are automatic.
 *  - The connections INSIDE the copied set come along: an edge is copied when both its ends are copied
 *    (selected or not), parallel edges and self-loops included. A selected edge with an end outside the
 *    set is skipped, because a copy needs two ends.
 *  - Copies keep name, tags, appearance, data (entry and button ids stay: they only need to be unique
 *    inside their object), buttons, info, locked and hidden. They get fresh ids and sit `offset` away;
 *    an edge's badge and curve control points move with it.
 *  - Subgraphs are not copied.
 * The view is not changed.
 */
export function planDuplicate(view: Pick<GraphView, 'nodes' | 'edges'>, refs: readonly ObjectRef[], offset: Vec2 = DUPLICATE_OFFSET): DuplicatePlan {
  const wantedNodes = new Set(refs.filter((r) => r.kind === 'node').map((r) => r.id));
  const wantedEdges = new Set(refs.filter((r) => r.kind === 'edge').map((r) => r.id));
  const skipped: ObjectRef[] = [];
  const withoutSubgraph: ObjectRef[] = [];

  const newIds = new Map<Id, Id>();
  const nodes: GraphNode[] = [];
  for (const node of Object.values(view.nodes)) {
    if (!wantedNodes.has(node.id)) continue;
    if (node.portal) {
      skipped.push({ kind: 'node', id: node.id });
      continue;
    }
    const copy: GraphNode = {
      ...cloneData(node),
      id: newId('node_'),
      position: { x: node.position.x + offset.x, y: node.position.y + offset.y },
      subgraph: null,
      portal: null,
    };
    newIds.set(node.id, copy.id);
    nodes.push(copy);
    if (node.subgraph) withoutSubgraph.push({ kind: 'node', id: node.id });
  }

  const edges: GraphEdge[] = [];
  for (const edge of Object.values(view.edges)) {
    const tail = newIds.get(edge.tail);
    const head = newIds.get(edge.head);
    if (tail === undefined || head === undefined) {
      if (wantedEdges.has(edge.id)) skipped.push({ kind: 'edge', id: edge.id });
      continue;
    }
    const copy: GraphEdge = { ...cloneData(edge), id: newId('edge_'), tail, head, subgraph: null };
    shiftEdge(copy, offset);
    edges.push(copy);
    if (edge.subgraph) withoutSubgraph.push({ kind: 'edge', id: edge.id });
  }

  for (const id of wantedNodes) if (!own(view.nodes, id)) skipped.push({ kind: 'node', id });
  for (const id of wantedEdges) if (!own(view.edges, id)) skipped.push({ kind: 'edge', id });
  return { nodes, edges, skipped, withoutSubgraph };
}
