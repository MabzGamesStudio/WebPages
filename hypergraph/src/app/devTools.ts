import { createEdge, createEdgeBetween, createNode, createEmptyProject } from '../core/model/factories';
import * as mutations from '../core/model/mutations';
import { useProjectStore } from '../store/projectStore';
import { useRuntimeStore } from '../store/runtimeStore';
import { useSelectionStore } from '../store/selectionStore';
import { useUiStore } from '../store/uiStore';
import { useViewportStore } from '../store/viewportStore';
import { useNavigationStore } from '../store/navigationStore';
import { mutateActive } from '../store/mutator';
import { resetNavigation } from '../store/navigationController';
import type { Project } from '../types';

/**
 * Development only (see main.tsx): puts the stores and a few model helpers on `window.__hg`, so a
 * scripted browser session (or you, in the console) can set up a scene without clicking it
 * together:   __hg.mutate('x', (draft) => __hg.mutations.addNode(draft, __hg.viewId(), __hg.createNode({x: 0, y: 0})))
 */
export function installDevTools(): void {
  const api = {
    stores: { project: useProjectStore, runtime: useRuntimeStore, selection: useSelectionStore, ui: useUiStore, viewport: useViewportStore, navigation: useNavigationStore },
    createEmptyProject,
    createNode,
    createEdge,
    createEdgeBetween,
    mutations,
    mutate: mutateActive,
    viewId: (): string => {
      const { path } = useNavigationStore.getState();
      return path.length > 0 ? path[path.length - 1].viewId : useProjectStore.getState().project.rootViewId;
    },
    /** Replaces the open project, like opening one from the server. */
    load: (project: Project): void => {
      useProjectStore.getState().loadProject(project);
      useViewportStore.getState().reset();
      resetNavigation();
    },
  };
  (window as unknown as { __hg: typeof api }).__hg = api;
}
