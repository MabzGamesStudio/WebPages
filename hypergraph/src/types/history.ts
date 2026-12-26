import type { Draft, Patch } from 'immer';
import type { Project } from './project';

/** Who caused a change. Triggers/scripts are undoable just like user actions. */
export type ChangeSource = 'user' | 'trigger' | 'script' | 'preset' | 'import' | 'system';

export interface MutationMeta {
  source: ChangeSource;
  /**
   * Consecutive mutations with the same mergeKey (within a short window) collapse into
   * one undo step, e.g. dragging a slider or moving a node.
   */
  mergeKey?: string;
}

/** Every change to a Project is expressed as an immer recipe so it yields patches. */
export type ProjectRecipe = (draft: Draft<Project>) => void;

export interface HistoryEntry {
  id: string;
  label: string;
  source: ChangeSource;
  timestamp: number;
  mergeKey?: string;
  patches: Patch[];
  inversePatches: Patch[];
}

export interface HistorySnapshot {
  canUndo: boolean;
  canRedo: boolean;
  undoLabel: string | null;
  redoLabel: string | null;
  /** Increments on every change; lets React re-render on history changes. */
  version: number;
}
