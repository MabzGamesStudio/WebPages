import { produce } from 'immer';
import type { GraphEdge, GraphNode, GraphView, Id, Project } from '../../types';
import { newId } from '../../utils/id';
import { createGraphView } from './factories';
import { syncPortals, planPortalSync } from './portals';
import { buildOwnerMap, own } from './queries';

export interface ValidationIssue {
  severity: 'error' | 'warning';
  code:
    | 'duplicate-id'
    | 'id-key-mismatch'
    | 'dangling-edge-endpoint'
    | 'dangling-subgraph'
    | 'root-is-subgraph'
    | 'duplicate-subgraph-owner'
    | 'subgraph-cycle'
    | 'missing-root-view'
    | 'invalid-script'
    | 'invalid-zorder'
    | 'portal-mismatch';
  message: string;
  viewId?: Id;
  objectId?: Id;
}

/** Full structural check. Used on import and (cheaply) after every mutation in dev builds. */
export function validateProject(project: Project): ValidationIssue[] {
  const issues: ValidationIssue[] = [];
  const add = (issue: ValidationIssue) => issues.push(issue);

  if (!own(project.views, project.rootViewId)) {
    add({ severity: 'error', code: 'missing-root-view', message: `Root view "${project.rootViewId}" does not exist.` });
  }

  const claimed = new Set<Id>();
  const claim = (id: Id, viewId: Id) => {
    if (claimed.has(id)) add({ severity: 'error', code: 'duplicate-id', message: `Id "${id}" is used more than once.`, viewId, objectId: id });
    claimed.add(id);
  };

  for (const [viewKey, view] of Object.entries(project.views)) {
    if (view.id !== viewKey) add({ severity: 'error', code: 'id-key-mismatch', message: `View stored under "${viewKey}" has id "${view.id}".`, viewId: viewKey });
    claim(view.id, view.id);

    for (const [key, node] of Object.entries(view.nodes)) {
      if (node.id !== key) add({ severity: 'error', code: 'id-key-mismatch', message: `Node stored under "${key}" has id "${node.id}".`, viewId: view.id, objectId: node.id });
      claim(node.id, view.id);
      checkEntryIds(node, view.id, add);
      checkSubgraphRef(project, node, view.id, add);
    }

    for (const [key, edge] of Object.entries(view.edges)) {
      if (edge.id !== key) add({ severity: 'error', code: 'id-key-mismatch', message: `Edge stored under "${key}" has id "${edge.id}".`, viewId: view.id, objectId: edge.id });
      claim(edge.id, view.id);
      checkEntryIds(edge, view.id, add);
      checkSubgraphRef(project, edge, view.id, add);
      for (const [side, nodeId] of [['tail', edge.tail], ['head', edge.head]] as const) {
        if (!own(view.nodes, nodeId)) {
          add({ severity: 'error', code: 'dangling-edge-endpoint', message: `Edge "${edge.id}" ${side} "${nodeId}" is not a node in its view.`, viewId: view.id, objectId: edge.id });
        }
      }
    }

    checkZOrder(view, add);
  }

  // Ownership: each view belongs to at most one object, and ownership never loops.
  const holders = new Map<Id, Id[]>();
  for (const view of Object.values(project.views)) {
    for (const object of [...Object.values(view.nodes), ...Object.values(view.edges)]) {
      if (object.subgraph) holders.set(object.subgraph, [...(holders.get(object.subgraph) ?? []), object.id]);
    }
  }
  for (const [subId, objectIds] of holders) {
    if (objectIds.length > 1) {
      add({ severity: 'error', code: 'duplicate-subgraph-owner', message: `View "${subId}" is the subgraph of several objects: ${objectIds.join(', ')}.`, viewId: subId });
    }
  }
  for (const cycleView of findCycleViews(project)) {
    add({ severity: 'error', code: 'subgraph-cycle', message: `View "${cycleView}" is nested inside itself.`, viewId: cycleView });
  }

  if (!issues.some((i) => i.severity === 'error')) {
    const ops = planPortalSync(project);
    if (ops.length > 0) add({ severity: 'warning', code: 'portal-mismatch', message: `${ops.length} portal node(s) are out of sync with their subgraph owners.` });
  }
  return issues;
}

function checkEntryIds(object: GraphNode | GraphEdge, viewId: Id, add: (i: ValidationIssue) => void): void {
  for (const [label, list] of [['data entry', object.data], ['button', object.buttons]] as const) {
    const seen = new Set<Id>();
    for (const item of list) {
      if (seen.has(item.id)) add({ severity: 'error', code: 'duplicate-id', message: `Duplicate ${label} id "${item.id}" on "${object.id}".`, viewId, objectId: object.id });
      seen.add(item.id);
    }
  }
}

function checkSubgraphRef(project: Project, object: GraphNode | GraphEdge, viewId: Id, add: (i: ValidationIssue) => void): void {
  if (!object.subgraph) return;
  if (!own(project.views, object.subgraph)) {
    add({ severity: 'error', code: 'dangling-subgraph', message: `"${object.id}" points to missing view "${object.subgraph}".`, viewId, objectId: object.id });
  } else if (object.subgraph === project.rootViewId) {
    add({ severity: 'error', code: 'root-is-subgraph', message: `"${object.id}" uses the root view as its subgraph.`, viewId, objectId: object.id });
  }
}

function checkZOrder(view: GraphView, add: (i: ValidationIssue) => void): void {
  const seen = new Set<Id>();
  for (const id of view.zOrder) {
    if (!own(view.nodes, id) && !own(view.edges, id)) add({ severity: 'warning', code: 'invalid-zorder', message: `zOrder entry "${id}" matches no object.`, viewId: view.id });
    else if (seen.has(id)) add({ severity: 'warning', code: 'invalid-zorder', message: `zOrder lists "${id}" twice.`, viewId: view.id });
    seen.add(id);
  }
  const missing = [...Object.keys(view.nodes), ...Object.keys(view.edges)].filter((id) => !seen.has(id));
  if (missing.length > 0) add({ severity: 'warning', code: 'invalid-zorder', message: `${missing.length} object(s) missing from zOrder.`, viewId: view.id });
}

/** Views that are (transitively) their own ancestor via ownership. Each cycle is reported once. */
function findCycleViews(project: Project): Id[] {
  const owners = buildOwnerMap(project);
  const done = new Set<Id>();
  const reported: Id[] = [];
  for (const start of Object.keys(project.views)) {
    const path: Id[] = [];
    const onPath = new Set<Id>();
    let cursor: Id | undefined = start;
    while (cursor !== undefined && !done.has(cursor)) {
      if (onPath.has(cursor)) {
        reported.push(cursor);
        break;
      }
      onPath.add(cursor);
      path.push(cursor);
      cursor = owners.get(cursor)?.viewId;
    }
    for (const id of path) done.add(id);
  }
  return reported;
}

/** Throws if any id is used twice anywhere in the project. */
export function assertUniqueIds(project: Project): void {
  const duplicate = validateProject(project).find((i) => i.code === 'duplicate-id');
  if (duplicate) throw new Error(duplicate.message);
}

/**
 * Best-effort repair of a damaged or hand-edited project: re-keys records by their ids, gives
 * duplicates fresh ids, drops edges with missing endpoints, clears bad/duplicate/cyclic subgraph
 * links, rebuilds zOrder and re-syncs portals. Returns the repaired copy and the issues found.
 */
export function repairProject(project: Project): { project: Project; issues: ValidationIssue[] } {
  const issues = validateProject(project);

  const repaired = produce(project, (draft) => {
    // 1. root view
    if (!own(draft.views, draft.rootViewId)) {
      const firstKey = Object.keys(draft.views)[0];
      if (firstKey) draft.rootViewId = draft.views[firstKey].id;
      else {
        const root = createGraphView('Root');
        draft.views[root.id] = root;
        draft.rootViewId = root.id;
      }
    }

    // 2. re-key by id; give duplicates fresh ids (edges in a view follow their view's renamed nodes)
    const claimed = new Set<Id>();
    const claim = (id: Id, prefix: string): Id => {
      let next = id;
      while (claimed.has(next)) next = newId(prefix);
      claimed.add(next);
      return next;
    };
    const views: Record<Id, GraphView> = {};
    for (const view of Object.values(draft.views)) {
      const viewId = claim(view.id, 'view_');
      if (draft.rootViewId === view.id) draft.rootViewId = viewId;
      view.id = viewId;
      views[viewId] = view;
    }
    draft.views = views;

    for (const view of Object.values(draft.views)) {
      const renames = new Map<Id, Id>();
      const nodes: Record<Id, GraphNode> = {};
      for (const node of Object.values(view.nodes)) {
        const id = claim(node.id, 'node_');
        if (id !== node.id) renames.set(node.id, id);
        node.id = id;
        nodes[id] = node;
      }
      view.nodes = nodes;
      const edges: Record<Id, GraphEdge> = {};
      for (const edge of Object.values(view.edges)) {
        const id = claim(edge.id, 'edge_');
        edge.id = id;
        edge.tail = renames.get(edge.tail) ?? edge.tail;
        edge.head = renames.get(edge.head) ?? edge.head;
        edges[id] = edge;
      }
      view.edges = edges;
    }

    // 3. dangling edges, entry ids
    for (const view of Object.values(draft.views)) {
      for (const edge of Object.values(view.edges)) {
        if (!own(view.nodes, edge.tail) || !own(view.nodes, edge.head)) delete view.edges[edge.id];
      }
    }

    // 4. subgraph links: missing / root / duplicate owner / cycles
    const owned = new Set<Id>();
    for (const view of Object.values(draft.views)) {
      for (const object of [...Object.values(view.nodes), ...Object.values(view.edges)]) {
        if (!object.subgraph) continue;
        const bad = !own(draft.views, object.subgraph) || object.subgraph === draft.rootViewId || owned.has(object.subgraph);
        if (bad) object.subgraph = null;
        else owned.add(object.subgraph);
      }
    }
    for (let guard = 0; guard < 100; guard += 1) {
      const cycleView = findCycleViews(draft as Project)[0];
      if (!cycleView) break;
      const owner = buildOwnerMap(draft as Project).get(cycleView);
      const holder = owner ? own(draft.views, owner.viewId) : undefined;
      const object = holder && owner ? (owner.ref.kind === 'node' ? own(holder.nodes, owner.ref.id) : own(holder.edges, owner.ref.id)) : undefined;
      if (!object) break;
      object.subgraph = null;
    }

    // 5. zOrder: keep valid unique entries in order, append anything missing
    for (const view of Object.values(draft.views)) {
      const seen = new Set<Id>();
      const order = view.zOrder.filter((id) => (own(view.nodes, id) || own(view.edges, id)) && !seen.has(id) && !!seen.add(id));
      for (const id of [...Object.keys(view.nodes), ...Object.keys(view.edges)]) if (!seen.has(id)) order.push(id);
      view.zOrder = order;
    }

    // 6. portals
    syncPortals(draft);
  });

  return { project: repaired, issues };
}
