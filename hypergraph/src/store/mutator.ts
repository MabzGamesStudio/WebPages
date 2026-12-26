/**
 * THE single entry point for changing graph data from anywhere (tools, panels, presets,
 * scripts, triggers). It routes to the right target by mode:
 *
 *   edit mode -> useProjectStore  (real, saved, undoable)
 *   view mode -> useRuntimeStore  (temporary sandbox, own undo stack)
 *
 * Do NOT call useProjectStore.mutate directly from components; use mutateActive.
 */
import type { HistorySnapshot, MutationMeta, Project, ProjectRecipe } from '../types';
import type { HistoryManager } from '../core/history/historyManager';
import { NodeLimitError } from '../core/model/errors';
import { notify } from './notificationStore';
import { useProjectStore } from './projectStore';
import { useRuntimeStore } from './runtimeStore';
import { useUiStore } from './uiStore';

function inSandbox(): boolean {
  return useUiStore.getState().mode === 'view' && useRuntimeStore.getState().sandbox !== null;
}

/** The project the canvas and panels should currently show. */
export function getActiveProject(): Project {
  return inSandbox() ? useRuntimeStore.getState().sandbox! : useProjectStore.getState().project;
}

export function getActiveHistory(): HistoryManager {
  return inSandbox() ? useRuntimeStore.getState().history : useProjectStore.getState().history;
}

export function getActiveHistorySnapshot(): HistorySnapshot {
  return inSandbox() ? useRuntimeStore.getState().historySnapshot : useProjectStore.getState().historySnapshot;
}

export function mutateActive(label: string, recipe: ProjectRecipe, meta: MutationMeta = { source: 'user' }): void {
  try {
    if (inSandbox()) useRuntimeStore.getState().mutate(label, recipe, meta);
    else useProjectStore.getState().mutate(label, recipe, meta);
  } catch (error) {
    // the recipe was refused as a whole: nothing changed, so say why and carry on
    if (!(error instanceof NodeLimitError)) throw error;
    notify.error(error.message);
  }
}

export function undoActive(): void {
  if (inSandbox()) useRuntimeStore.getState().undo();
  else useProjectStore.getState().undo();
}

export function redoActive(): void {
  if (inSandbox()) useRuntimeStore.getState().redo();
  else useProjectStore.getState().redo();
}

/** Groups everything done inside `fn` (e.g. a whole trigger cascade) into one undo step. */
export function runInActiveTransaction<T>(label: string, fn: () => T, meta: MutationMeta = { source: 'trigger' }): T {
  const history = getActiveHistory();
  history.beginTransaction(label, meta);
  try {
    return fn();
  } finally {
    history.endTransaction();
    if (inSandbox()) useRuntimeStore.getState().refreshHistorySnapshot();
    else useProjectStore.getState().refreshHistorySnapshot();
  }
}
