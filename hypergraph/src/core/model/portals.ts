/**
 * Portal nodes: the automatic nodes inside a subgraph that stand for what the owner object is
 * connected to in its supergraph.
 *
 *   Owner is a NODE N        -> one portal per edge leaving N ('outgoing') and per edge entering N ('incoming')
 *   Owner is an EDGE E       -> one 'edgeTail' portal (E's start node) and one 'edgeHead' portal (E's end node)
 *
 * Portals cannot be deleted by users. They are kept correct automatically: `syncPortals` runs as
 * a history post-processor inside EVERY recipe, so creating a subgraph, adding/removing/renaming/
 * retargeting a supergraph edge, or unlinking a subgraph all update portals inside the same
 * undo step. Nothing else in the codebase needs to create or remove portals.
 *
 * Planning (pure, testable) is separate from applying (writes into an Immer draft).
 */
import { current, type Draft } from 'immer';
import type { GraphNode, GraphView, Id, ObjectRef, PortalInfo, PortalRole, Project, Vec2 } from '../../types';
import { newId } from '../../utils/id';
import { ModelError } from './errors';
import { setTagStyle } from '../registry/projectRegistry';
import { createNode } from './factories';
import { deleteNodeCascade } from './mutations';
import { buildOwnerMap, isIdTaken, own } from './queries';

/* ---------------------------------------------------------------- planning */

export interface DesiredPortal {
  info: PortalInfo;
  /** Derived display name; overwritten on every sync. */
  name: string;
}

export function portalKey(info: PortalInfo): string {
  return `${info.role}:${info.represents}`;
}

export function isPortal(node: GraphNode): boolean {
  return node.portal !== null;
}

/** Which side of the subgraph plane a portal role is laid out on. */
export function portalSide(role: PortalRole): 'left' | 'right' {
  return role === 'incoming' || role === 'edgeTail' ? 'left' : 'right';
}

/** The portals a subgraph SHOULD contain, given its owner and the view the owner lives in. */
export function computeDesiredPortals(superView: GraphView, owner: ObjectRef): DesiredPortal[] {
  const nodeName = (id: Id): string => own(superView.nodes, id)?.name ?? id;
  const desired: DesiredPortal[] = [];

  if (owner.kind === 'node') {
    for (const edge of Object.values(superView.edges)) {
      if (edge.tail === owner.id) {
        desired.push({ info: { role: 'outgoing', represents: edge.id }, name: `${edge.name} → ${nodeName(edge.head)}` });
      }
      if (edge.head === owner.id) {
        desired.push({ info: { role: 'incoming', represents: edge.id }, name: `${nodeName(edge.tail)} → ${edge.name}` });
      }
    }
    return desired;
  }

  const edge = own(superView.edges, owner.id);
  if (!edge) return desired;
  desired.push({ info: { role: 'edgeTail', represents: edge.tail }, name: nodeName(edge.tail) });
  desired.push({ info: { role: 'edgeHead', represents: edge.head }, name: nodeName(edge.head) });
  return desired;
}

export type PortalOp =
  | { type: 'add'; viewId: Id; node: GraphNode }
  | { type: 'remove'; viewId: Id; nodeId: Id }
  | { type: 'update'; viewId: Id; nodeId: Id; name: string; portal: PortalInfo };

const COLUMN_GAP = 240;
const EMPTY_VIEW_COLUMN_X = 320;
const ROW_GAP = 96;

/** Where a NEW portal is placed: a column to the left/right of the view's regular content. */
function slotPosition(view: GraphView, side: 'left' | 'right', index: number): Vec2 {
  const regular = Object.values(view.nodes).filter((n) => n.portal === null);
  if (regular.length === 0) return { x: side === 'left' ? -EMPTY_VIEW_COLUMN_X : EMPTY_VIEW_COLUMN_X, y: index * ROW_GAP };
  const xs = regular.map((n) => n.position.x);
  const ys = regular.map((n) => n.position.y);
  return {
    x: side === 'left' ? Math.min(...xs) - COLUMN_GAP : Math.max(...xs) + COLUMN_GAP,
    y: Math.min(...ys) + index * ROW_GAP,
  };
}

/** Every portal carries this tag; its shared style (below) is what makes portals look different. */
export const PORTAL_TAG = 'portal';

/** Seeded once into the registry; edit the `portal` tag style to restyle all portals at once. */
const DEFAULT_PORTAL_STYLE = { node: { shape: 'hexagon', stroke: { dash: 'dashed' } } } as const;

function createPortalNode(view: GraphView, desired: DesiredPortal, index: number): GraphNode {
  return createNode(slotPosition(view, portalSide(desired.info.role), index), {
    id: newId('portal_'),
    name: desired.name,
    tags: [PORTAL_TAG],
    portal: desired.info,
  });
}

/**
 * Compares every owned view against the portals it should have and returns the operations that
 * would fix it. Pure: reads a plain Project, changes nothing. Empty result = portals are in sync.
 *
 * Matching existing portals to desired ones:
 *   - by key (role + represented id), so a portal keeps its identity, position, appearance and
 *     attached edges while its name is refreshed;
 *   - for edge owners also by role alone, so re-pointing an edge's tail/head re-targets the
 *     existing tail/head portal instead of replacing it.
 * Portals in a view that has no owner are removed.
 */
export function planPortalSync(project: Project): PortalOp[] {
  const owners = buildOwnerMap(project);
  const ops: PortalOp[] = [];

  for (const view of Object.values(project.views)) {
    const existing = Object.values(view.nodes).filter((n): n is GraphNode & { portal: PortalInfo } => n.portal !== null);
    const owner = owners.get(view.id);
    const superView = owner ? own(project.views, owner.viewId) : undefined;

    if (!owner || !superView) {
      for (const node of existing) ops.push({ type: 'remove', viewId: view.id, nodeId: node.id });
      continue;
    }

    const desired = view.noPortals ? [] : computeDesiredPortals(superView, owner.ref);
    const byKey = new Map<string, GraphNode & { portal: PortalInfo }>();
    for (const node of existing) if (!byKey.has(portalKey(node.portal))) byKey.set(portalKey(node.portal), node);

    const used = new Set<Id>();
    const sideCounts = { left: 0, right: 0 };

    for (const want of desired) {
      const side = portalSide(want.info.role);
      const index = sideCounts[side]++;

      let match = byKey.get(portalKey(want.info));
      if (match && used.has(match.id)) match = undefined;
      if (!match && owner.ref.kind === 'edge') {
        match = existing.find((n) => !used.has(n.id) && n.portal.role === want.info.role);
      }

      if (!match) {
        ops.push({ type: 'add', viewId: view.id, node: createPortalNode(view, want, index) });
        continue;
      }
      used.add(match.id);
      if (match.name !== want.name || portalKey(match.portal) !== portalKey(want.info)) {
        ops.push({ type: 'update', viewId: view.id, nodeId: match.id, name: want.name, portal: want.info });
      }
    }

    for (const node of existing) {
      if (!used.has(node.id)) ops.push({ type: 'remove', viewId: view.id, nodeId: node.id });
    }
  }
  return ops;
}

/* ---------------------------------------------------------------- applying */

export function applyPortalOps(draft: Draft<Project>, ops: PortalOp[]): void {
  if (ops.some((op) => op.type === 'add') && !own(draft.registry.tag, PORTAL_TAG)) {
    setTagStyle(draft, PORTAL_TAG, DEFAULT_PORTAL_STYLE);
  }
  for (const op of ops) {
    const view = own(draft.views, op.viewId);
    if (!view) continue; // removed by an earlier cascade in this batch

    if (op.type === 'add') {
      if (isIdTaken(draft, op.node.id)) continue;
      view.nodes[op.node.id] = op.node;
      view.zOrder.push(op.node.id);
    } else if (op.type === 'remove') {
      if (own(view.nodes, op.nodeId)?.portal) deleteNodeCascade(draft, op.viewId, op.nodeId);
    } else {
      const node = own(view.nodes, op.nodeId);
      if (!node) continue;
      if (node.name !== op.name) node.name = op.name;
      node.portal = { ...op.portal };
    }
  }
}

const MAX_ROUNDS = 8;

/**
 * History post-processor: brings every subgraph's portals in sync with its owner, inside the
 * recipe that is currently being recorded. Loops to a fixed point because removing a portal can
 * delete edges (and nested subgraphs) that in turn change other portals.
 */
export function syncPortals(draft: Draft<Project>): void {
  for (let round = 0; round < MAX_ROUNDS; round += 1) {
    const ops = planPortalSync(current(draft) as Project);
    if (ops.length === 0) return;
    applyPortalOps(draft, ops);
  }
  throw new ModelError('Portal synchronization did not converge');
}
