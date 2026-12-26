import { create } from 'zustand';
import type { HistorySnapshot, MutationMeta, Project, ProjectRecipe } from '../types';
import { createSandbox } from '../core/runtime/sandbox';
import type { HistoryManager } from '../core/history/historyManager';
import { createProjectHistory } from '../core/history/createHistory';

/**
 * View-mode session. Holds a throwaway clone of the project plus its own undo history.
 * Everything a viewer does (clicks, triggers, scripts) lands here and is discarded when
 * the session ends, so view mode can never damage the saved project.
 */
interface RuntimeState {
  sandbox: Project | null;
  history: HistoryManager;
  historySnapshot: HistorySnapshot;

  beginSession(project: Project): void;
  endSession(): void;
  mutate(label: string, recipe: ProjectRecipe, meta?: MutationMeta): void;
  undo(): void;
  redo(): void;
  refreshHistorySnapshot(): void;
}

const createHistory = (): HistoryManager => createProjectHistory();

const initialHistory = createHistory();

export const useRuntimeStore = create<RuntimeState>((set, get) => ({
  sandbox: null,
  history: initialHistory,
  historySnapshot: initialHistory.snapshot(),

  beginSession: (project) => {
    const history = createHistory();
    set({ sandbox: createSandbox(project), history, historySnapshot: history.snapshot() });
  },
  endSession: () => {
    const history = createHistory();
    set({ sandbox: null, history, historySnapshot: history.snapshot() });
  },
  mutate: (label, recipe, meta = { source: 'user' }) => {
    const { sandbox, history } = get();
    if (!sandbox) return;
    set({ sandbox: history.apply(sandbox, label, recipe, meta), historySnapshot: history.snapshot() });
  },
  undo: () => {
    const { sandbox, history } = get();
    if (!sandbox) return;
    set({ sandbox: history.undo(sandbox), historySnapshot: history.snapshot() });
  },
  redo: () => {
    const { sandbox, history } = get();
    if (!sandbox) return;
    set({ sandbox: history.redo(sandbox), historySnapshot: history.snapshot() });
  },
  refreshHistorySnapshot: () => set({ historySnapshot: get().history.snapshot() }),
}));
