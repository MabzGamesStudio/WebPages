import type { GraphEdge, GraphNode, GraphView, Id, Project, ProjectRegistry, Vec2 } from '../../types';
import { createDefaultSettings } from '../appearance/defaults';
import { newId } from '../../utils/id';

export const CURRENT_SCHEMA_VERSION = 1;

export function createEmptyRegistry(): ProjectRegistry {
  return { tag: {}, color: {}, gradient: {}, font: {}, image: {}, dataKey: {} };
}

export function createGraphView(name = 'Root'): GraphView {
  return {
    id: newId('view_'),
    name,
    nodes: {},
    edges: {},
    zOrder: [],
    initialViewport: { x: 0, y: 0, zoom: 1 },
  };
}

export function createEmptyProject(name = 'Untitled hypergraph'): Project {
  const root = createGraphView('Root');
  const now = new Date().toISOString();
  return {
    schemaVersion: CURRENT_SCHEMA_VERSION,
    id: newId('proj_'),
    name,
    createdAt: now,
    updatedAt: now,
    rootViewId: root.id,
    views: { [root.id]: root },
    registry: createEmptyRegistry(),
    settings: createDefaultSettings(),
  };
}

/**
 * New node. Its `appearance` starts EMPTY: it stores only explicit overrides and inherits the
 * project defaults and tag styles (see core/appearance/resolve.ts). The id is fresh (random);
 * `addNode` still verifies uniqueness. Use `init` to override any field except that `portal` and
 * `subgraph` are always reset by `addNode` (portals are created by core/model/portals.ts,
 * subgraphs by createSubgraph).
 */
export function createNode(position: Vec2, init: Partial<GraphNode> = {}): GraphNode {
  return {
    id: newId('node_'),
    kind: 'node',
    name: 'Node',
    tags: [],
    subgraph: null,
    position,
    data: [],
    buttons: [],
    info: null,
    locked: false,
    hidden: false,
    portal: null,
    appearance: {},
    ...init,
  };
}

/** New directed edge `tail -> head` (node ids). `position` is the badge position. */
export function createEdge(tail: Id, head: Id, position: Vec2, init: Partial<GraphEdge> = {}): GraphEdge {
  return {
    id: newId('edge_'),
    kind: 'edge',
    name: 'Edge',
    tags: [],
    subgraph: null,
    position,
    data: [],
    buttons: [],
    info: null,
    locked: false,
    hidden: false,
    tail,
    head,
    geometry: { kind: 'straight' },
    badgePlacement: 'auto',
    appearance: {},
    ...init,
  };
}

/** Edge between two existing nodes, with the badge placed at their midpoint. */
export function createEdgeBetween(tail: GraphNode, head: GraphNode, init: Partial<GraphEdge> = {}): GraphEdge {
  const mid = { x: (tail.position.x + head.position.x) / 2, y: (tail.position.y + head.position.y) / 2 };
  return createEdge(tail.id, head.id, mid, init);
}
