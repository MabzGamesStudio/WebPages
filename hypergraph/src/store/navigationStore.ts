import { create } from 'zustand';
import type { Id, NavigationPath, ObjectRef, Project } from '../types';
import { createRootPath, enterSubgraph, exitSubgraph, jumpTo } from '../core/navigation/graphPath';

/** The path the user has taken into nested graph views. The last step is the visible view. */
interface NavigationState {
  path: NavigationPath;
  reset(rootViewId: Id): void;
  enter(project: Project, via: ObjectRef): void;
  exit(): void;
  jumpTo(index: number): void;
  setPath(path: NavigationPath): void;
}

export const useNavigationStore = create<NavigationState>((set, get) => ({
  path: [],
  reset: (rootViewId) => set({ path: createRootPath(rootViewId) }),
  enter: (project, via) => set({ path: enterSubgraph(project, get().path, via) }),
  exit: () => set({ path: exitSubgraph(get().path) }),
  jumpTo: (index) => set({ path: jumpTo(get().path, index) }),
  setPath: (path) => set({ path }),
}));
