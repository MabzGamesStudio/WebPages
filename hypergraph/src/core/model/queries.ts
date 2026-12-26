/**
 * Read-only helpers over a Project. Pure; never mutate arguments. They accept Immer drafts as
 * well (a draft is structurally a Project), so mutations can reuse them.
 *
 * Ids can come from imported files, so every record lookup uses `own()` (hasOwn) and never
 * trusts keys like "constructor" or "__proto__".
 */
import type { GraphEdge, GraphNode, GraphObject, GraphView, Id, ObjectRef, Project } from '../../types';

/** Owner-safe record lookup. */
export function own<T>(record: Record<string, T>, key: string): T | undefined {
  return Object.hasOwn(record, key) ? record[key] : undefined;
}

/** The object whose `subgraph` is a given view, and the view that object lives in. */
export interface ViewOwner {
  viewId: Id;
  ref: ObjectRef;
}

export function getView(project: Project, viewId: Id): GraphView | undefined {
  return own(project.views, viewId);
}

/** Finds a node or edge by its project-unique id, searching every graph view. */
export function findObjectById(project: Project, id: Id): { object: GraphObject; viewId: Id } | undefined {
  for (const view of Object.values(project.views)) {
    const node = own(view.nodes, id);
    if (node) return { object: node, viewId: view.id };
    const edge = own(view.edges, id);
    if (edge) return { object: edge, viewId: view.id };
  }
  return undefined;
}

/** True when `id` is already used by a view, node or edge anywhere in the project. */
export function isIdTaken(project: Project, id: Id): boolean {
  if (Object.hasOwn(project.views, id)) return true;
  for (const view of Object.values(project.views)) {
    if (view.id === id || Object.hasOwn(view.nodes, id) || Object.hasOwn(view.edges, id)) return true;
  }
  return false;
}

export function getObject(view: GraphView, ref: ObjectRef): GraphObject | undefined {
  return ref.kind === 'node' ? own(view.nodes, ref.id) : own(view.edges, ref.id);
}

/* -------------------------------------------------------------- adjacency */

/** Edges that start OR end at `nodeId` (self-loops appear once). */
export function getEdgesOfNode(view: GraphView, nodeId: Id): GraphEdge[] {
  return Object.values(view.edges).filter((e) => e.tail === nodeId || e.head === nodeId);
}

export function getOutgoingEdges(view: GraphView, nodeId: Id): GraphEdge[] {
  return Object.values(view.edges).filter((e) => e.tail === nodeId);
}

export function getIncomingEdges(view: GraphView, nodeId: Id): GraphEdge[] {
  return Object.values(view.edges).filter((e) => e.head === nodeId);
}

/** The two endpoint nodes of an edge (undefined when an id is dangling). */
export function getEndpoints(view: GraphView, edge: GraphEdge): { tail: GraphNode | undefined; head: GraphNode | undefined } {
  return { tail: own(view.nodes, edge.tail), head: own(view.nodes, edge.head) };
}

/** Distinct other nodes joined to `nodeId` by at least one edge (either direction). */
export function getAdjacentNodes(view: GraphView, nodeId: Id): GraphNode[] {
  const seen = new Set<Id>();
  for (const edge of getEdgesOfNode(view, nodeId)) {
    const other = edge.tail === nodeId ? edge.head : edge.tail;
    if (other !== nodeId) seen.add(other);
  }
  return [...seen].map((id) => own(view.nodes, id)).filter((n): n is GraphNode => n !== undefined);
}

/** Other edges that share an endpoint node with `edgeId`. */
export function getAdjacentEdges(view: GraphView, edgeId: Id): GraphEdge[] {
  const edge = own(view.edges, edgeId);
  if (!edge) return [];
  const ends = new Set([edge.tail, edge.head]);
  return Object.values(view.edges).filter((e) => e.id !== edgeId && (ends.has(e.tail) || ends.has(e.head)));
}

export function findByTag(view: GraphView, tag: string): GraphObject[] {
  return [...Object.values(view.nodes), ...Object.values(view.edges)].filter((o) => o.tags.includes(tag));
}

/* ------------------------------------------------------- ids & ownership */

/** Every view, node and edge id in the project, duplicates included (so validation can find them). */
export function listObjectIds(project: Project): Id[] {
  const ids: Id[] = [];
  for (const view of Object.values(project.views)) {
    ids.push(view.id, ...Object.values(view.nodes).map((n) => n.id), ...Object.values(view.edges).map((e) => e.id));
  }
  return ids;
}

export function collectAllIds(project: Project): Set<Id> {
  return new Set(listObjectIds(project));
}

/**
 * Maps every owned view to the object that holds it as `subgraph`. A view has at most one owner;
 * if corrupt data names several, the first one found wins (validation reports the rest).
 */
export function buildOwnerMap(project: Project): Map<Id, ViewOwner> {
  const owners = new Map<Id, ViewOwner>();
  for (const view of Object.values(project.views)) {
    for (const node of Object.values(view.nodes)) {
      if (node.subgraph && !owners.has(node.subgraph)) owners.set(node.subgraph, { viewId: view.id, ref: { kind: 'node', id: node.id } });
    }
    for (const edge of Object.values(view.edges)) {
      if (edge.subgraph && !owners.has(edge.subgraph)) owners.set(edge.subgraph, { viewId: view.id, ref: { kind: 'edge', id: edge.id } });
    }
  }
  return owners;
}

/** The object whose subgraph is `viewId`; undefined for the root view and for unowned views. */
export function findOwner(project: Project, viewId: Id): ViewOwner | undefined {
  return buildOwnerMap(project).get(viewId);
}

/** Views nested (at any depth) inside `viewId`, excluding `viewId` itself. Cycle-safe. */
export function getDescendantViewIds(project: Project, viewId: Id): Id[] {
  const result: Id[] = [];
  const visited = new Set<Id>([viewId]);
  const queue: Id[] = [viewId];
  while (queue.length > 0) {
    const view = own(project.views, queue.shift()!);
    if (!view) continue;
    const children = [...Object.values(view.nodes), ...Object.values(view.edges)]
      .map((o) => o.subgraph)
      .filter((id): id is Id => id !== null);
    for (const child of children) {
      if (visited.has(child)) continue;
      visited.add(child);
      result.push(child);
      queue.push(child);
    }
  }
  return result;
}
