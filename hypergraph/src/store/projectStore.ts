import { produce } from 'immer';
import { create } from 'zustand';
import type { HistorySnapshot, MutationMeta, Project, ProjectRecipe } from '../types';
import { createEmptyProject } from '../core/model/factories';
import type { HistoryManager } from '../core/history/historyManager';
import { createProjectHistory } from '../core/history/createHistory';
import { syncRegistry } from '../core/registry/projectRegistry';

/**
 * The REAL project (what gets saved). Only edit-mode actions mutate it, and every mutation
 * goes through the HistoryManager so it is undoable.
 */
interface ProjectState {
  project: Project;
  history: HistoryManager;
  historySnapshot: HistorySnapshot;
  /** True when there are unsaved changes. */
  dirty: boolean;

  newProject(name?: string): void;
  /** Replace the project (open/import). Clears history. */
  loadProject(project: Project): void;
  mutate(label: string, recipe: ProjectRecipe, meta?: MutationMeta): void;
  undo(): void;
  redo(): void;
  /** Call after begin/endTransaction so subscribers see the new history state. */
  refreshHistorySnapshot(): void;
  markSaved(): void;
  /** For a project that is not on the server yet (an import): it counts as unsaved until it is saved. */
  markDirty(): void;
}

const createHistory = (): HistoryManager => createProjectHistory();

/** An empty project whose registry already lists what the defaults use (fonts, ...), so the first edit is not also a registry change. */
const freshProject = (name?: string): Project => produce(createEmptyProject(name), (draft) => syncRegistry(draft));

const initialHistory = createHistory();

export const useProjectStore = create<ProjectState>((set, get) => ({
  project: freshProject(),
  history: initialHistory,
  historySnapshot: initialHistory.snapshot(),
  dirty: false,

  newProject: (name) => {
    const history = createHistory();
    set({ project: freshProject(name), history, historySnapshot: history.snapshot(), dirty: false });
  },
  loadProject: (project) => {
    const history = createHistory();
    set({ project, history, historySnapshot: history.snapshot(), dirty: false });
  },
  mutate: (label, recipe, meta = { source: 'user' }) => {
    const { project, history } = get();
    const next = history.apply(project, label, recipe, meta);
    // a recipe that changed nothing leaves the project (and "unsaved changes") as it was
    set({ project: next, historySnapshot: history.snapshot(), dirty: get().dirty || next !== project });
  },
  undo: () => {
    const { project, history } = get();
    set({ project: history.undo(project), historySnapshot: history.snapshot(), dirty: true });
  },
  redo: () => {
    const { project, history } = get();
    set({ project: history.redo(project), historySnapshot: history.snapshot(), dirty: true });
  },
  refreshHistorySnapshot: () => set({ historySnapshot: get().history.snapshot() }),
  markSaved: () => set({ dirty: false }),
  markDirty: () => set({ dirty: true }),
}));
