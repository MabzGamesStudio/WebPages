/**
 * Draft-level mutation primitives. Each function mutates an Immer DRAFT of a Project and is
 * meant to be called inside a ProjectRecipe passed to the active mutator (store/mutator.ts).
 * They never touch stores, history, or the UI.
 *
 * Invariants enforced here:
 *   - view / node / edge ids are unique project-wide
 *   - an edge always has a tail node and a head node in the same view (parallel edges and
 *     self-loops are allowed)
 *   - deleting a node deletes its edges; deleting an object deletes its subgraph (recursively)
 *   - a view is the subgraph of at most one object, the root view is never a subgraph, and
 *     subgraph links never form a cycle
 *   - portal nodes (automatic subgraph nodes) and locked objects cannot be deleted by users
 *
 * Portal nodes themselves are created/removed by core/model/portals.ts, which runs as a history
 * post-processor after every recipe, so mutations here never need to maintain them.
 */
import type { Draft } from 'immer';
import type { DeepPartial, GraphEdge, GraphNode, GraphView, Id, ObjectRef, PresetSubgraph, Project, Vec2 } from '../../types';
import { cloneData, deleteByPath, mergeInto } from '../../utils/deepMerge';
import { newId } from '../../utils/id';
import { ModelError, NodeLimitError } from './errors';
import { createGraphView } from './factories';
import { findOwner, getDescendantViewIds, isIdTaken, own } from './queries';

type P = Draft<Project>;
type V = Draft<GraphView>;

/** Nodes in all views. Only keys are read, so this stays cheap on a large draft. */
export function countNodes(project: Project): number {
  let count = 0;
  for (const view of Object.values(project.views)) count += Object.keys(view.nodes).length;
  return count;
}

export function nodeLimitMessage(total: number, limit: number): string {
  return `That would make ${total.toLocaleString('en-US')} nodes, and this project allows ${limit.toLocaleString('en-US')}. Raise "Max nodes" under Global options.`;
}

function assertRoomFor(draft: P, adding: number): void {
  const limit = draft.settings.maxNodes;
  if (!(limit > 0) || adding === 0) return;
  const total = countNodes(draft as Project) + adding;
  if (total > limit) throw new NodeLimitError(nodeLimitMessage(total, limit));
}

/** Every view, node and edge id. */
function takenIds(draft: P): Set<Id> {
  const ids = new Set<Id>();
  for (const [viewId, view] of Object.entries(draft.views)) {
    ids.add(viewId);
    for (const id of Object.keys(view.nodes)) ids.add(id);
    for (const id of Object.keys(view.edges)) ids.add(id);
  }
  return ids;
}

export type MutationResult = { ok: true } | { ok: false; reason: string };

/* ----------------------------------------------------------------- helpers */

function requireView(draft: P, viewId: Id): V {
  const view = own(draft.views, viewId);
  if (!view) throw new ModelError(`No such view: ${viewId}`);
  return view;
}

function requireNode(draft: P, viewId: Id, id: Id): Draft<GraphNode> {
  const node = own(requireView(draft, viewId).nodes, id);
  if (!node) throw new ModelError(`No such node in view ${viewId}: ${id}`);
  return node;
}

function requireEdge(draft: P, viewId: Id, id: Id): Draft<GraphEdge> {
  const edge = own(requireView(draft, viewId).edges, id);
  if (!edge) throw new ModelError(`No such edge in view ${viewId}: ${id}`);
  return edge;
}

function requireObject(draft: P, viewId: Id, ref: ObjectRef): Draft<GraphNode> | Draft<GraphEdge> {
  return ref.kind === 'node' ? requireNode(draft, viewId, ref.id) : requireEdge(draft, viewId, ref.id);
}

/* ---------------------------------------------------------------- creating */

/** Adds a node to the end of the z-order. `subgraph` and `portal` are reset: use createSubgraph for the former. */
export function addNode(draft: P, viewId: Id, node: GraphNode): void {
  const view = requireView(draft, viewId);
  if (isIdTaken(draft, node.id)) throw new ModelError(`Id already in use: ${node.id}`);
  assertRoomFor(draft, 1);
  view.nodes[node.id] = { ...cloneData(node), subgraph: null, portal: null };
  view.zOrder.push(node.id);
}

/** Adds an edge. Both endpoints must already exist in the view (they may be the same node). */
export function addEdge(draft: P, viewId: Id, edge: GraphEdge): void {
  const view = requireView(draft, viewId);
  if (isIdTaken(draft, edge.id)) throw new ModelError(`Id already in use: ${edge.id}`);
  if (!own(view.nodes, edge.tail)) throw new ModelError(`Edge tail node not in view: ${edge.tail}`);
  if (!own(view.nodes, edge.head)) throw new ModelError(`Edge head node not in view: ${edge.head}`);
  view.edges[edge.id] = { ...cloneData(edge), subgraph: null };
  view.zOrder.push(edge.id);
}

/** Adds many objects at once (presets, paste). Edges may reference nodes from the same batch. */
export function addMany(draft: P, viewId: Id, nodes: GraphNode[], edges: GraphEdge[]): void {
  const view = requireView(draft, viewId);
  assertRoomFor(draft, nodes.length);
  const taken = takenIds(draft);
  const batchIds = new Set<Id>();
  for (const id of [...nodes.map((n) => n.id), ...edges.map((e) => e.id)]) {
    if (batchIds.has(id) || taken.has(id)) throw new ModelError(`Id already in use: ${id}`);
    batchIds.add(id);
  }
  const batchNodeIds = new Set(nodes.map((n) => n.id));
  for (const edge of edges) {
    for (const end of [edge.tail, edge.head]) {
      if (!batchNodeIds.has(end) && !own(view.nodes, end)) throw new ModelError(`Edge endpoint not in view: ${end}`);
    }
  }
  for (const node of nodes) {
    view.nodes[node.id] = { ...cloneData(node), subgraph: null, portal: null };
    view.zOrder.push(node.id);
  }
  for (const edge of edges) {
    view.edges[edge.id] = { ...cloneData(edge), subgraph: null };
    view.zOrder.push(edge.id);
  }
}

/**
 * Gives nodes of `viewId` (and nodes of earlier entries) their own, already filled, generated views.
 * Everything is checked and built in one pass, so thousands of views stay fast. The new views have
 * no portals.
 */
export function addSubgraphs(draft: P, viewId: Id, subgraphs: readonly PresetSubgraph[]): void {
  if (subgraphs.length === 0) return;
  assertRoomFor(draft, subgraphs.reduce((sum, s) => sum + s.nodes.length, 0));
  const taken = takenIds(draft);
  const claim = (id: Id): void => {
    if (taken.has(id)) throw new ModelError(`Id already in use: ${id}`);
    taken.add(id);
  };

  // where each owner is going to live, and the view it gets
  const ownerIds = new Set(subgraphs.map((s) => s.ownerId));
  const subViewOf = new Map<Id, Id>();
  for (const sub of subgraphs) {
    if (subViewOf.has(sub.ownerId)) throw new ModelError(`A node can own only one subgraph: ${sub.ownerId}`);
    subViewOf.set(sub.ownerId, newId('view_'));
  }
  const found = new Set<Id>();
  for (const sub of subgraphs) {
    const view = createGraphView(sub.name);
    view.id = subViewOf.get(sub.ownerId) as Id;
    view.noPortals = true;
    claim(view.id);
    const inside = new Set(sub.nodes.map((n) => n.id));
    for (const node of sub.nodes) {
      claim(node.id);
      const child = ownerIds.has(node.id) ? (subViewOf.get(node.id) as Id) : null;
      if (child) found.add(node.id);
      view.nodes[node.id] = { ...node, subgraph: child, portal: null };
      view.zOrder.push(node.id);
    }
    for (const edge of sub.edges) {
      claim(edge.id);
      if (!inside.has(edge.tail) || !inside.has(edge.head)) throw new ModelError(`Edge endpoint not in its view: ${edge.id}`);
      view.edges[edge.id] = { ...edge, subgraph: null };
      view.zOrder.push(edge.id);
    }
    draft.views[view.id] = view;
  }
  const target = requireView(draft, viewId);
  for (const ownerId of ownerIds) {
    if (found.has(ownerId)) continue;
    const node = own(target.nodes, ownerId);
    if (!node) throw new ModelError(`Subgraph owner not found: ${ownerId}`);
    node.subgraph = subViewOf.get(ownerId) as Id;
  }
}

/* ---------------------------------------------------------------- updating */

const NODE_PROTECTED: ReadonlySet<string> = new Set(['id', 'kind', 'subgraph', 'portal']);
const PORTAL_PROTECTED: ReadonlySet<string> = new Set([...NODE_PROTECTED, 'name']); // portal names are derived
const EDGE_PROTECTED: ReadonlySet<string> = new Set(['id', 'kind', 'subgraph']);

/** Deep-merges `patch` into the node. id/kind/subgraph/portal are protected (and `name` for portals). */
export function updateNode(draft: P, viewId: Id, id: Id, patch: DeepPartial<GraphNode>): void {
  const node = requireNode(draft, viewId, id);
  mergeInto(node as unknown as Record<string, unknown>, patch as Record<string, unknown>, node.portal ? PORTAL_PROTECTED : NODE_PROTECTED);
}

/** Deep-merges `patch` into the edge. Changing `tail`/`head` re-points the edge (endpoints must exist in the view). */
export function updateEdge(draft: P, viewId: Id, id: Id, patch: DeepPartial<GraphEdge>): void {
  const view = requireView(draft, viewId);
  const edge = requireEdge(draft, viewId, id);
  for (const end of [patch.tail, patch.head]) {
    if (end !== undefined && !own(view.nodes, end)) throw new ModelError(`Edge endpoint not in view: ${end}`);
  }
  mergeInto(edge as unknown as Record<string, unknown>, patch as Record<string, unknown>, EDGE_PROTECTED);
}

/**
 * Applies one patch per kind to many objects (multi-select inspector, registry apply).
 * Separate patches avoid writing edge-only fields onto nodes and vice versa.
 */
export function updateObjects(
  draft: P,
  viewId: Id,
  refs: ObjectRef[],
  patch: { node?: DeepPartial<GraphNode>; edge?: DeepPartial<GraphEdge> },
): void {
  for (const ref of refs) {
    if (ref.kind === 'node' && patch.node) updateNode(draft, viewId, ref.id, patch.node);
    if (ref.kind === 'edge' && patch.edge) updateEdge(draft, viewId, ref.id, patch.edge);
  }
}

/**
 * Makes objects INHERIT again (project defaults + tag styles): removes the explicit overrides at
 * `paths` (dotted, e.g. "fill", "label.style.color", "badge.size"), or ALL of them when `paths` is
 * omitted. Parents that end up empty are pruned so appearances stay sparse.
 */
export function resetAppearance(draft: P, viewId: Id, refs: ObjectRef[], paths?: string[]): void {
  for (const ref of refs) {
    const object = requireObject(draft, viewId, ref);
    if (!paths) {
      if (Object.keys(object.appearance).length > 0) object.appearance = {};
      continue;
    }
    for (const path of paths) deleteByPath(object.appearance as Record<string, unknown>, path);
  }
}

/* ---------------------------------------------------------------- deleting */

type Touched = Map<Id, Set<Id>>;

function markRemoved(touched: Touched, viewId: Id, id: Id): void {
  const set = touched.get(viewId) ?? new Set<Id>();
  set.add(id);
  touched.set(viewId, set);
}

function flushZOrder(draft: P, touched: Touched): void {
  for (const [viewId, ids] of touched) {
    const view = own(draft.views, viewId);
    if (view) view.zOrder = view.zOrder.filter((id) => !ids.has(id));
  }
}

/** Removes a view and everything nested inside it. The root view is never removed. */
function dropViewTree(draft: P, viewId: Id): void {
  for (const id of [viewId, ...getDescendantViewIds(draft, viewId)]) {
    if (id !== draft.rootViewId) delete draft.views[id];
  }
}

function dropEdges(draft: P, viewId: Id, ids: Iterable<Id>, touched: Touched): void {
  const view = own(draft.views, viewId);
  if (!view) return;
  for (const id of ids) {
    const edge = own(view.edges, id);
    if (!edge) continue;
    if (edge.subgraph) dropViewTree(draft, edge.subgraph);
    delete view.edges[id];
    markRemoved(touched, viewId, id);
  }
}

/** Deletes nodes, every edge touching them, and the subgraphs of all of those. */
function dropNodes(draft: P, viewId: Id, ids: ReadonlySet<Id>, touched: Touched): void {
  const view = own(draft.views, viewId);
  if (!view) return;
  const doomedEdges = Object.values(view.edges)
    .filter((e) => ids.has(e.tail) || ids.has(e.head))
    .map((e) => e.id);
  dropEdges(draft, viewId, doomedEdges, touched);
  for (const id of ids) {
    const node = own(view.nodes, id);
    if (!node) continue;
    if (node.subgraph) dropViewTree(draft, node.subgraph);
    delete view.nodes[id];
    markRemoved(touched, viewId, id);
  }
}

/**
 * Removes a node WITHOUT the user-level protections (portal / locked). Used by portal
 * synchronization and cascades. Prefer removeNode / removeObjects for user actions.
 */
export function deleteNodeCascade(draft: P, viewId: Id, nodeId: Id): void {
  const touched: Touched = new Map();
  dropNodes(draft, viewId, new Set([nodeId]), touched);
  flushZOrder(draft, touched);
}

/** Deletes a node, its edges and its subgraph. Returns false (and does nothing) for portal or locked nodes. */
export function removeNode(draft: P, viewId: Id, id: Id): boolean {
  const node = own(requireView(draft, viewId).nodes, id);
  if (!node || node.portal || node.locked) return false;
  deleteNodeCascade(draft, viewId, id);
  return true;
}

/** Deletes an edge and its subgraph. Returns false for locked or unknown edges. */
export function removeEdge(draft: P, viewId: Id, id: Id): boolean {
  const edge = own(requireView(draft, viewId).edges, id);
  if (!edge || edge.locked) return false;
  const touched: Touched = new Map();
  dropEdges(draft, viewId, [id], touched);
  flushZOrder(draft, touched);
  return true;
}

/**
 * Deletes many objects as one operation. Portal nodes and locked objects are skipped and
 * reported in `skipped` so the UI can tell the user why they stayed.
 */
export function removeObjects(draft: P, viewId: Id, refs: ObjectRef[]): { removed: ObjectRef[]; skipped: ObjectRef[] } {
  const view = requireView(draft, viewId);
  const removed: ObjectRef[] = [];
  const skipped: ObjectRef[] = [];
  const nodeIds = new Set<Id>();
  const edgeIds = new Set<Id>();

  for (const ref of refs) {
    const object = ref.kind === 'node' ? own(view.nodes, ref.id) : own(view.edges, ref.id);
    if (!object) continue;
    const protectedObject = object.locked || (ref.kind === 'node' && (object as GraphNode).portal !== null);
    if (protectedObject) skipped.push(ref);
    else {
      removed.push(ref);
      (ref.kind === 'node' ? nodeIds : edgeIds).add(ref.id);
    }
  }

  const touched: Touched = new Map();
  dropNodes(draft, viewId, nodeIds, touched);
  dropEdges(draft, viewId, edgeIds, touched);
  flushZOrder(draft, touched);
  return { removed, skipped };
}

/* ------------------------------------------------------------------ moving */

function shiftPoint(p: Vec2, delta: Vec2): void {
  p.x += delta.x;
  p.y += delta.y;
}

/** Moves an edge's own shape (badge position and curve control points) by `delta`, in place. */
export function shiftEdge(edge: Draft<GraphEdge>, delta: Vec2): void {
  shiftPoint(edge.position, delta);
  const geometry = edge.geometry;
  if (geometry.kind === 'bezier') {
    shiftPoint(geometry.c1, delta);
    shiftPoint(geometry.c2, delta);
  } else if (geometry.kind === 'piecewise') {
    for (const segment of geometry.segments) {
      shiftPoint(segment.to, delta);
      if (segment.kind === 'bezier') {
        shiftPoint(segment.c1, delta);
        shiftPoint(segment.c2, delta);
      }
    }
  }
}

/**
 * Moves objects by a world-space delta. Locked objects stay put. An edge's own shape (badge
 * position + curve control points) moves with it when the edge is in `refs` OR both of its
 * endpoints move; if only one endpoint moves, the shape stays and the route stretches.
 */
export function moveObjects(draft: P, viewId: Id, refs: ObjectRef[], delta: Vec2): void {
  if (delta.x === 0 && delta.y === 0) return;
  const view = requireView(draft, viewId);
  const movedNodes = new Set<Id>();
  const explicitEdges = new Set<Id>();

  for (const ref of refs) {
    if (ref.kind === 'node') {
      const node = own(view.nodes, ref.id);
      if (node && !node.locked) movedNodes.add(ref.id);
    } else {
      const edge = own(view.edges, ref.id);
      if (edge && !edge.locked) explicitEdges.add(ref.id);
    }
  }

  for (const id of movedNodes) shiftPoint(view.nodes[id].position, delta);
  if (movedNodes.size === 0 && explicitEdges.size === 0) return;
  for (const edge of Object.values(view.edges)) {
    if (explicitEdges.has(edge.id) || (movedNodes.has(edge.tail) && movedNodes.has(edge.head))) shiftEdge(edge, delta);
  }
}

/* ---------------------------------------------------------------- subgraphs */

/** Creates a new empty view and makes it the object's subgraph. Returns the existing view if one is already linked. */
export function createSubgraph(draft: P, viewId: Id, ref: ObjectRef, name?: string): Id {
  const object = requireObject(draft, viewId, ref);
  if (object.subgraph && own(draft.views, object.subgraph)) return object.subgraph;
  const view = createGraphView(name ?? object.name);
  draft.views[view.id] = view;
  object.subgraph = view.id;
  return view.id;
}

/**
 * Links an object to an existing view (or unlinks with null). Rejected when the view is the
 * root, already belongs to another object, or would create a cycle. Unlinking keeps the view
 * (as an unowned view) but its portal nodes are removed by the next portal sync.
 */
export function setSubgraph(draft: P, viewId: Id, ref: ObjectRef, subgraphId: Id | null): MutationResult {
  const object = requireObject(draft, viewId, ref);
  if (subgraphId === null) {
    object.subgraph = null;
    return { ok: true };
  }
  if (!own(draft.views, subgraphId)) return { ok: false, reason: 'That view does not exist.' };
  if (subgraphId === draft.rootViewId) return { ok: false, reason: 'The root view cannot be a subgraph.' };
  if (subgraphId === viewId) return { ok: false, reason: 'A view cannot be a subgraph of itself.' };
  const owner = findOwner(draft, subgraphId);
  if (owner && !(owner.ref.kind === ref.kind && owner.ref.id === ref.id && owner.viewId === viewId)) {
    return { ok: false, reason: 'That view is already the subgraph of another object.' };
  }
  if (getDescendantViewIds(draft, subgraphId).includes(viewId)) {
    return { ok: false, reason: 'That would make a view contain itself.' };
  }
  object.subgraph = subgraphId;
  return { ok: true };
}

/** Adds a new empty, unowned view (not reachable until some object links to it). */
export function addView(draft: P, name: string): Id {
  const view = createGraphView(name);
  draft.views[view.id] = view;
  return view.id;
}

export function renameView(draft: P, viewId: Id, name: string): void {
  requireView(draft, viewId).name = name;
}

/** Deletes a view and every view nested inside it, and unlinks the object that owned it. The root view cannot be deleted. */
export function removeView(draft: P, viewId: Id): boolean {
  if (viewId === draft.rootViewId || !own(draft.views, viewId)) return false;
  const doomed = new Set([viewId, ...getDescendantViewIds(draft, viewId)]);
  for (const view of Object.values(draft.views)) {
    for (const object of [...Object.values(view.nodes), ...Object.values(view.edges)]) {
      if (object.subgraph && doomed.has(object.subgraph)) object.subgraph = null;
    }
  }
  dropViewTree(draft, viewId);
  return true;
}

/* ---------------------------------------------------------------- z-order */

/** Changes draw order of the given objects (node or edge ids) within a view. */
export function reorder(draft: P, viewId: Id, ids: Id[], where: 'front' | 'back' | 'forward' | 'backward'): void {
  const view = requireView(draft, viewId);
  const chosen = new Set(ids);
  const order = [...view.zOrder];

  if (where === 'front' || where === 'back') {
    const picked = order.filter((id) => chosen.has(id));
    const rest = order.filter((id) => !chosen.has(id));
    view.zOrder = where === 'front' ? [...rest, ...picked] : [...picked, ...rest];
    return;
  }
  if (where === 'forward') {
    for (let i = order.length - 2; i >= 0; i -= 1) {
      if (chosen.has(order[i]) && !chosen.has(order[i + 1])) [order[i], order[i + 1]] = [order[i + 1], order[i]];
    }
  } else {
    for (let i = 1; i < order.length; i += 1) {
      if (chosen.has(order[i]) && !chosen.has(order[i - 1])) [order[i], order[i - 1]] = [order[i - 1], order[i]];
    }
  }
  view.zOrder = order;
}
