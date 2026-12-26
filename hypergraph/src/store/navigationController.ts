/**
 * Moving between graph views (entering a subgraph, going back up, breadcrumb jumps) and keeping the
 * route valid. Everything that changes `navigationStore.path` after startup goes through here, so
 * the same things happen however the user got there: the selection is cleared, and the view that
 * is left / shown is announced so animations and `viewEnter` triggers can react.
 *
 * This module does not know about the engines (they depend on it, to let scripts navigate).
 * store/engines.ts `connectEngines()` registers the announcements with `setViewLifecycle`; until then
 * navigation just works silently.
 */
import type { Id, NavigationPath, ObjectRef } from '../types';
import { createRootPath, currentViewId, enterSubgraph as enterPath, exitSubgraph as exitPath, findPathToView, jumpTo, sanitizePath } from '../core/navigation/graphPath';
import { own } from '../core/model/queries';
import { getActiveProject } from './mutator';
import { useNavigationStore } from './navigationStore';
import { useSelectionStore } from './selectionStore';

export interface ViewLifecycle {
  /** `viewId` is about to be left (it is still the visible view). */
  leaving(viewId: Id): void;
  /** `viewId` has just become the visible view. */
  entered(viewId: Id): void;
}

let lifecycle: ViewLifecycle | null = null;

export function setViewLifecycle(next: ViewLifecycle | null): void {
  lifecycle = next;
}

/** Unregisters `registered`, unless something else has replaced it since (a stale cleanup must not undo a newer connection). */
export function clearViewLifecycle(registered: ViewLifecycle): void {
  if (lifecycle === registered) lifecycle = null;
}

const samePath = (a: NavigationPath, b: NavigationPath): boolean => a.length === b.length && a.every((step, index) => step.viewId === b[index].viewId);

/** The id of the visible view (the root while no route is set yet). */
export function currentViewIdNow(): Id {
  const { path } = useNavigationStore.getState();
  return path.length > 0 ? currentViewId(path) : getActiveProject().rootViewId;
}

/** The current route; a fresh root route is set first when there is none. */
function ensurePath(): NavigationPath {
  const { path } = useNavigationStore.getState();
  if (path.length > 0) return path;
  const root = createRootPath(getActiveProject().rootViewId);
  useNavigationStore.getState().setPath(root);
  return root;
}

function moveTo(next: NavigationPath): boolean {
  const current = ensurePath();
  if (samePath(current, next)) return false;
  lifecycle?.leaving(currentViewId(current));
  useNavigationStore.getState().setPath(next);
  useSelectionStore.getState().clear();
  lifecycle?.entered(currentViewId(next));
  return true;
}

/** Shows the subgraph of `via` (an object of the visible view). False when it has none, or it is already on the route. */
export function enterSubgraph(via: ObjectRef): boolean {
  return moveTo(enterPath(getActiveProject(), ensurePath(), via));
}

/** Opens any view by its route from the root. False when it is already shown or cannot be reached (a view no object owns). */
export function goToView(viewId: Id): boolean {
  const route = findPathToView(getActiveProject(), viewId);
  return route ? moveTo(route) : false;
}

/** Goes up one level. False at the root. */
export function exitSubgraph(): boolean {
  return moveTo(exitPath(ensurePath()));
}

/** Breadcrumb jump: keeps the route up to `index` (0 = the root). */
export function jumpToStep(index: number): boolean {
  return moveTo(jumpTo(ensurePath(), index));
}

/** Announces the visible view as just entered (after a mode switch or a restarted session). */
export function announceViewEntered(): void {
  lifecycle?.entered(currentViewIdNow());
}

/**
 * Brings the route and the selection back in line with the active project. Needed after anything
 * that can remove views or objects behind the user's back: undo, deleting an object that owns the
 * visible subgraph, a script, opening another project, switching mode.
 *  - no route yet: starts at the root (silently);
 *  - a step that no longer exists: the route is cut back to the last valid view, which counts as entered;
 *  - selected objects that are gone are dropped from the selection.
 * Does nothing (and notifies nobody) when everything is already consistent.
 */
export function syncNavigation(): void {
  const project = getActiveProject();
  const { path } = useNavigationStore.getState();

  if (path.length === 0) {
    useNavigationStore.getState().setPath(createRootPath(project.rootViewId));
  } else {
    const sane = sanitizePath(project, path);
    if (!samePath(sane, path)) {
      useNavigationStore.getState().setPath(sane);
      useSelectionStore.getState().clear();
      lifecycle?.entered(currentViewId(sane));
    }
  }

  const view = own(project.views, currentViewIdNow());
  const { nodeIds, edgeIds } = useSelectionStore.getState();
  if (!view) return;
  const nodes = nodeIds.filter((id) => own(view.nodes, id));
  const edges = edgeIds.filter((id) => own(view.edges, id));
  if (nodes.length !== nodeIds.length || edges.length !== edgeIds.length) {
    useSelectionStore.getState().set([...nodes.map((id) => ({ kind: 'node' as const, id })), ...edges.map((id) => ({ kind: 'edge' as const, id }))]);
  }
}

/** Starts again at the root of the active project (new / opened project): clears the route and the selection, silently. */
export function resetNavigation(): void {
  useNavigationStore.getState().reset(getActiveProject().rootViewId);
  useSelectionStore.getState().clear();
}
