/**
 * Pure helpers for the user's route through nested graph views
 * (root -> node subgraph -> edge subgraph -> ...). The store (navigationStore) holds the
 * current path; these functions compute the next one.
 *
 * Because a view is the subgraph of at most one object, the route to any view is unique.
 */
import type { Id, NavigationPath, ObjectRef, PathStep, Project } from '../../types';
import { buildOwnerMap, getObject, own } from '../model/queries';

export function createRootPath(rootViewId: Id): NavigationPath {
  return [{ viewId: rootViewId }];
}

export function currentStep(path: NavigationPath): PathStep {
  return path[path.length - 1];
}

export function currentViewId(path: NavigationPath): Id {
  return currentStep(path).viewId;
}

/** Append the subgraph of `via` (an object in the current view). Returns the same path if it has none. */
export function enterSubgraph(project: Project, path: NavigationPath, via: ObjectRef): NavigationPath {
  const here = own(project.views, currentViewId(path));
  const object = here ? getObject(here, via) : undefined;
  const target = object?.subgraph;
  if (!target || !own(project.views, target)) return path;
  if (path.some((step) => step.viewId === target)) return path; // never loop back into the route
  return [...path, { viewId: target, via }];
}

/** Pop one level; never pops the root. */
export function exitSubgraph(path: NavigationPath): NavigationPath {
  return path.length > 1 ? path.slice(0, -1) : path;
}

/** Breadcrumb jump: keep steps [0..index]. */
export function jumpTo(path: NavigationPath, index: number): NavigationPath {
  if (path.length === 0) return path;
  const last = Math.min(Math.max(index, 0), path.length - 1);
  return path.slice(0, last + 1);
}

/** The route from the root to `viewId`; null for views not reachable from the root (unowned views). */
export function findPathToView(project: Project, viewId: Id): NavigationPath | null {
  if (!own(project.views, viewId)) return null;
  const owners = buildOwnerMap(project);
  const steps: PathStep[] = [];
  const seen = new Set<Id>();
  let cursor = viewId;

  while (cursor !== project.rootViewId) {
    if (seen.has(cursor)) return null;
    seen.add(cursor);
    const owner = owners.get(cursor);
    if (!owner) return null;
    steps.push({ viewId: cursor, via: owner.ref });
    cursor = owner.viewId;
  }
  return [{ viewId: project.rootViewId }, ...steps.reverse()];
}

/** Drops steps whose view/object no longer exists or no longer links onward (after deletes or undo). */
export function sanitizePath(project: Project, path: NavigationPath): NavigationPath {
  if (path.length === 0 || path[0].viewId !== project.rootViewId || !own(project.views, project.rootViewId)) {
    return createRootPath(project.rootViewId);
  }
  const kept: NavigationPath = [path[0]];
  for (const step of path.slice(1)) {
    const parent = own(project.views, currentViewId(kept));
    const object = parent && step.via ? getObject(parent, step.via) : undefined;
    if (!object || object.subgraph !== step.viewId || !own(project.views, step.viewId)) break;
    kept.push(step);
  }
  return kept;
}

/** Breadcrumb labels: the root view's name, then the name of each object that was entered. */
export function pathLabels(project: Project, path: NavigationPath): string[] {
  return path.map((step, index) => {
    const view = own(project.views, step.viewId);
    if (index === 0 || !step.via) return view?.name ?? step.viewId;
    const parent = own(project.views, path[index - 1].viewId);
    const object = parent ? getObject(parent, step.via) : undefined;
    return object?.name ?? view?.name ?? step.viewId;
  });
}
