import { announceViewEntered, syncNavigation } from './navigationController';
import { useProjectStore } from './projectStore';
import { useRuntimeStore } from './runtimeStore';
import { useSelectionStore } from './selectionStore';
import { useUiStore } from './uiStore';
import type { AppMode } from '../types';
import { animationEngine } from './engines';

/**
 * Switches between edit and view mode.
 *
 *   -> view: clone the project into the sandbox, drop edit selection, reset animations,
 *            select the "view" tool.
 *   -> edit: discard the sandbox (all temporary view changes vanish), restore the select tool.
 *
 * Entering view mode announces the visible view (`onViewEnter` animations start and the `viewEnter`
 * event is raised, see store/engines.ts connectEngines). The route is checked against the project of the
 * new mode, since a view session can have created or removed views.
 */
export function switchMode(next: AppMode): void {
  const ui = useUiStore.getState();
  if (ui.mode === next) return;

  useSelectionStore.getState().clear();
  animationEngine.clear();

  if (next === 'view') {
    useRuntimeStore.getState().beginSession(useProjectStore.getState().project);
    ui.setMode('view');
    ui.setTool('select');
  } else {
    useRuntimeStore.getState().endSession();
    ui.setMode('edit');
    ui.setTool('select');
  }

  syncNavigation();
  if (next === 'view') announceViewEntered();
}

/** Throw away view-mode changes and restart the session from the saved project. */
export function resetViewSession(): void {
  if (useUiStore.getState().mode !== 'view') return;
  animationEngine.clear();
  useSelectionStore.getState().clear();
  useRuntimeStore.getState().beginSession(useProjectStore.getState().project);
  syncNavigation();
  announceViewEntered();
}
