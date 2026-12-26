/** React hooks that read the ACTIVE project/view regardless of mode. */
import type { GraphEdge, GraphNode, GraphView, HistorySnapshot, Project } from '../types';
import { currentViewId } from '../core/navigation/graphPath';
import { useNavigationStore } from './navigationStore';
import { useProjectStore } from './projectStore';
import { useRuntimeStore } from './runtimeStore';
import { useSelectionStore } from './selectionStore';
import { useUiStore } from './uiStore';

export function useActiveProject(): Project {
  const mode = useUiStore((s) => s.mode);
  const sandbox = useRuntimeStore((s) => s.sandbox);
  const project = useProjectStore((s) => s.project);
  return mode === 'view' && sandbox ? sandbox : project;
}

export function useCurrentView(): GraphView | undefined {
  const project = useActiveProject();
  const path = useNavigationStore((s) => s.path);
  if (path.length === 0) return project.views[project.rootViewId];
  return project.views[currentViewId(path)];
}

export function useSelectedObjects(): { nodes: GraphNode[]; edges: GraphEdge[] } {
  const view = useCurrentView();
  const nodeIds = useSelectionStore((s) => s.nodeIds);
  const edgeIds = useSelectionStore((s) => s.edgeIds);
  if (!view) return { nodes: [], edges: [] };
  return {
    nodes: nodeIds.map((id) => view.nodes[id]).filter(Boolean),
    edges: edgeIds.map((id) => view.edges[id]).filter(Boolean),
  };
}

export function useHistorySnapshot(): HistorySnapshot {
  const mode = useUiStore((s) => s.mode);
  const sandbox = useRuntimeStore((s) => s.sandbox);
  const real = useProjectStore((s) => s.historySnapshot);
  const sandboxed = useRuntimeStore((s) => s.historySnapshot);
  return mode === 'view' && sandbox ? sandboxed : real;
}
