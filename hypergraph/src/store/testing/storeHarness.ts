/** Test helpers for code that talks to the stores. Vitest runs in node: no DOM, but zustand and the engines work as they do in the app. */
import type { DataEntry, GraphEdge, GraphNode, Id, ObjectRef, Project, TriggerAction, TriggerSource } from '../../types';
import { createEdgeBetween, createNode } from '../../core/model/factories';
import { addEdge, addNode, createSubgraph, updateEdge, updateNode } from '../../core/model/mutations';
import { newId } from '../../utils/id';
import { useConsoleStore } from '../consoleStore';
import { useDialogStore } from '../dialogStore';
import { animationEngine } from '../engines';
import { useInteractionStore } from '../interactionStore';
import { getActiveProject, mutateActive } from '../mutator';
import { useNavigationStore } from '../navigationStore';
import { setViewLifecycle } from '../navigationController';
import { useNotificationStore } from '../notificationStore';
import { useProjectStore } from '../projectStore';
import { useRuntimeStore } from '../runtimeStore';
import { useSelectionStore } from '../selectionStore';
import { useUiStore } from '../uiStore';
import { DEFAULT_CANVAS_SIZE, useViewportStore } from '../viewportStore';

/** Puts every store and engine back to a fresh, empty edit session. Call it in `beforeEach`. */
export function resetStores(): void {
  setViewLifecycle(null);
  useProjectStore.getState().newProject();
  useRuntimeStore.getState().endSession();
  useUiStore.setState({ mode: 'edit', activeTool: 'select', showGrid: true, snapToGrid: false });
  useNavigationStore.setState({ path: [] });
  useSelectionStore.getState().clear();
  useViewportStore.setState({ viewports: {}, canvasSize: { ...DEFAULT_CANVAS_SIZE } });
  useInteractionStore.setState({ hover: null, marquee: null, edgeDraft: null });
  useConsoleStore.getState().clear();
  useNotificationStore.getState().clear();
  useDialogStore.getState().close();
  animationEngine.clear();
}

export const realProject = (): Project => useProjectStore.getState().project;
export const rootId = (): Id => getActiveProject().rootViewId;

/** Adds a node through the active mutator (one undo step); returns it. */
export function addNodeTo(name: string, x = 0, y = 0, viewId: Id = rootId()): GraphNode {
  const node = createNode({ x, y }, { name });
  mutateActive(`Add ${name}`, (draft) => addNode(draft, viewId, node));
  return node;
}

export function addEdgeTo(tail: GraphNode, head: GraphNode, name = 'Edge', viewId: Id = rootId()): GraphEdge {
  const edge = createEdgeBetween(tail, head, { name });
  mutateActive(`Add ${name}`, (draft) => addEdge(draft, viewId, edge));
  return edge;
}

/** Gives the object a subgraph and returns the new view's id. */
export function addSubgraphTo(ref: ObjectRef, name = 'Inside', viewId: Id = rootId()): Id {
  let created = '';
  mutateActive('Add subgraph', (draft) => {
    created = createSubgraph(draft, viewId, ref, name);
  });
  return created;
}

export function addEntries(ref: ObjectRef, entries: DataEntry[], viewId: Id = rootId()): void {
  const object = getActiveProject().views[viewId][ref.kind === 'node' ? 'nodes' : 'edges'][ref.id];
  const data = [...object.data, ...entries];
  mutateActive('Add data', (draft) =>
    ref.kind === 'node' ? updateNode(draft, viewId, ref.id, { data }) : updateEdge(draft, viewId, ref.id, { data }),
  );
}

/** A script entry plus a trigger entry that runs it when `source` matches. */
export function addScriptTrigger(ref: ObjectRef, source: TriggerSource, js: string, viewId: Id = rootId()): void {
  const scriptEntryId = newId('data_');
  addEntries(
    ref,
    [
      { id: scriptEntryId, kind: 'script', name: 'script', language: 'javascript', source: js, params: [] },
      { id: newId('data_'), kind: 'trigger', name: 'trigger', binding: { source, action: { kind: 'runScript', scriptEntryId }, enabled: true } },
    ],
    viewId,
  );
}

export function addTrigger(ref: ObjectRef, source: TriggerSource, action: TriggerAction, viewId: Id = rootId()): void {
  addEntries(ref, [{ id: newId('data_'), kind: 'trigger', name: 'trigger', binding: { source, action, enabled: true } }], viewId);
}

export const nodeRef = (node: GraphNode): ObjectRef => ({ kind: 'node', id: node.id });
export const edgeRef = (edge: GraphEdge): ObjectRef => ({ kind: 'edge', id: edge.id });
