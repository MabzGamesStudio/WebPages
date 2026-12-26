import { produce, type Draft } from 'immer';
import type { GraphEdge, GraphNode, GraphView, Id, ObjectRef, Project } from '../../types';
import { downloadTextFile, pickTextFile } from '../../platform/fileDialog';
import { cloneData } from '../../utils/deepMerge';
import { newId } from '../../utils/id';
import { CURRENT_SCHEMA_VERSION } from '../model/factories';
import { ModelError } from '../model/errors';
import { syncPortals } from '../model/portals';
import { collectAllIds, getDescendantViewIds, getObject, getView, own } from '../model/queries';
import { setTagStyle, syncRegistry } from '../registry/projectRegistry';
import { ProjectFileError } from './errors';
import { type LoadResult, loadProjectFromJson, serializeProject } from './serialize';

export const PROJECT_FILE_EXTENSION = '.hypergraph.json';

/** A file name made of the project name: no path separators or characters Windows rejects. */
export function safeFileName(name: string, fallback = 'hypergraph'): string {
  const cleaned = name
    .replace(/\s+/g, ' ') // tabs and line breaks become plain spaces
    .replace(/[\u0000-\u001f\u007f\\/:*?"<>|]+/g, '-')
    .replace(/^[\s.-]+|[\s.-]+$/g, '')
    .slice(0, 80)
    .trim();
  return cleaned === '' ? fallback : cleaned;
}

export function projectFileName(name: string): string {
  return `${safeFileName(name)}${PROJECT_FILE_EXTENSION}`;
}

/* ---------------------------------------------------------------- export */

/** Download the whole project as <name>.hypergraph.json. */
export async function exportProjectFile(project: Project): Promise<void> {
  downloadTextFile(projectFileName(project.name), serializeProject(project));
}

/**
 * A standalone project whose root is `viewId`, containing that view and every view reachable
 * through subgraphs. Views elsewhere are left out.
 *
 * If the view was itself a subgraph, its automatic portal nodes (the stand-ins for the outside
 * connections) become ordinary nodes: the owner is not part of the export, and portals cannot
 * exist in a root view. Their edges, names and positions stay as they were.
 */
export function extractViewProject(project: Project, viewId: Id): Project {
  const root = getView(project, viewId);
  if (!root) throw new ProjectFileError(`View "${viewId}" does not exist.`);

  const views: Record<Id, GraphView> = {};
  for (const id of [viewId, ...getDescendantViewIds(project, viewId)]) {
    const view = getView(project, id);
    if (view) views[id] = cloneData(view);
  }
  for (const node of Object.values(views[viewId].nodes)) node.portal = null;

  const now = new Date().toISOString();
  const extracted: Project = {
    schemaVersion: CURRENT_SCHEMA_VERSION,
    id: newId('proj_'),
    name: viewId === project.rootViewId ? project.name : `${project.name}: ${root.name}`,
    createdAt: now,
    updatedAt: now,
    rootViewId: viewId,
    views,
    registry: cloneData(project.registry),
    settings: cloneData(project.settings),
  };
  return produce(extracted, (draft) => {
    syncPortals(draft);
    syncRegistry(draft);
  });
}

/** Export one graph view (and everything reachable through subgraphs) as a standalone project file. */
export async function exportViewFile(project: Project, viewId: Id): Promise<void> {
  const extracted = extractViewProject(project, viewId);
  downloadTextFile(projectFileName(extracted.name), serializeProject(extracted));
}

/* ---------------------------------------------------------------- import */

/**
 * Opens a file picker, parses and validates; resolves null if the user cancels. Throws
 * ProjectFileError (readable message) for a file that cannot be used. The result carries the
 * list of problems that were repaired so the UI can mention them.
 */
export async function importProjectFile(): Promise<LoadResult | null> {
  const file = await pickTextFile('.json,application/json');
  return file ? loadProjectFromJson(file.text) : null;
}

/* ----------------------------------------------------------------- merge */

function idPrefix(kind: 'view' | 'node' | 'edge'): string {
  return `${kind}_`;
}

/**
 * Returns `incoming` with every id that is already used in `existing` replaced by a fresh one,
 * and every reference rewritten to follow: edge endpoints, `subgraph` links, the root view id,
 * `zOrder`, and what a portal represents. Ids that do not collide are kept; with no collision
 * the very same `incoming` object is returned. Record order (creation order) is preserved.
 *
 * Not rewritten: ids written inside script source text or data values (they are opaque).
 */
export function remapIdsForMerge(existing: Project, incoming: Project): Project {
  const taken = collectAllIds(existing);
  const incomingIds = collectAllIds(incoming);
  const renames = new Map<Id, Id>();

  const fresh = (kind: 'view' | 'node' | 'edge'): Id => {
    let candidate = newId(idPrefix(kind));
    while (taken.has(candidate) || incomingIds.has(candidate)) candidate = newId(idPrefix(kind));
    taken.add(candidate);
    return candidate;
  };

  for (const view of Object.values(incoming.views)) {
    if (taken.has(view.id)) renames.set(view.id, fresh('view'));
    for (const node of Object.values(view.nodes)) if (taken.has(node.id)) renames.set(node.id, fresh('node'));
    for (const edge of Object.values(view.edges)) if (taken.has(edge.id)) renames.set(edge.id, fresh('edge'));
  }
  if (renames.size === 0) return incoming;

  const map = (id: Id): Id => renames.get(id) ?? id;
  const next = cloneData(incoming);
  const views: Record<Id, GraphView> = {};

  for (const view of Object.values(next.views)) {
    view.id = map(view.id);
    view.zOrder = view.zOrder.map(map);

    const nodes: Record<Id, GraphNode> = {};
    for (const node of Object.values(view.nodes)) {
      node.id = map(node.id);
      if (node.subgraph) node.subgraph = map(node.subgraph);
      if (node.portal) node.portal.represents = map(node.portal.represents);
      nodes[node.id] = node;
    }
    view.nodes = nodes;

    const edges: Record<Id, GraphEdge> = {};
    for (const edge of Object.values(view.edges)) {
      edge.id = map(edge.id);
      edge.tail = map(edge.tail);
      edge.head = map(edge.head);
      if (edge.subgraph) edge.subgraph = map(edge.subgraph);
      edges[edge.id] = edge;
    }
    view.edges = edges;

    views[view.id] = view;
  }
  next.views = views;
  next.rootViewId = map(next.rootViewId);
  return next;
}

/**
 * Recipe: adds the imported project's views to `draft` and makes its root view the subgraph of
 * the given node or edge, so the new views stay reachable and every view keeps exactly one owner.
 * Colliding ids are regenerated (see remapIdsForMerge); shared tag styles the project does not
 * have yet are copied. The imported settings are ignored. Returns the id of the new subgraph view.
 * Portals and the registry are brought up to date by the history post-processors.
 */
export function importAsSubgraph(draft: Draft<Project>, ownerViewId: Id, owner: ObjectRef, incoming: Project): Id {
  const ownerView = own(draft.views, ownerViewId);
  const target = ownerView ? getObject(ownerView, owner) : undefined;
  if (!target) throw new ModelError(`${owner.kind} "${owner.id}" does not exist in view "${ownerViewId}".`);
  if (target.subgraph) throw new ModelError(`"${target.name}" already has a subgraph.`);

  const remapped = remapIdsForMerge(draft as Project, incoming);
  for (const view of Object.values(remapped.views)) draft.views[view.id] = cloneData(view);
  target.subgraph = remapped.rootViewId;

  for (const [tag, entry] of Object.entries(remapped.registry.tag)) {
    if (entry.style && !own(draft.registry.tag, tag)) setTagStyle(draft, tag, entry.style);
  }
  return remapped.rootViewId;
}
