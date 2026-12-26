/**
 * Copy, cut and paste of nodes and the edges between them, inside the editor (the browser clipboard
 * is not used: this is not text). The copy is a snapshot, so later edits of the originals, or
 * deleting them (cut), do not change what gets pasted.
 */
import type { GraphEdge, GraphNode, Id, ObjectRef, Vec2 } from '../types';
import { visibleWorldRect } from '../core/geometry/viewport';
import { snapToGrid } from '../core/geometry/snap';
import { DUPLICATE_OFFSET, planDuplicate } from '../core/model/duplicate';
import { addMany } from '../core/model/mutations';
import { own } from '../core/model/queries';
import { cloneData } from '../utils/deepMerge';
import { getActiveProject, mutateActive } from '../store/mutator';
import { currentViewIdNow } from '../store/navigationController';
import { notify } from '../store/notificationStore';
import { useSelectionStore } from '../store/selectionStore';
import { useUiStore } from '../store/uiStore';
import { useViewportStore } from '../store/viewportStore';
import { cameraOf, deleteSelection, selectedRefs } from './actions';

interface Clipboard {
  nodes: Record<Id, GraphNode>;
  edges: Record<Id, GraphEdge>;
  /** The view it was copied from: pasting there steps the copies aside, pasting elsewhere centers them. */
  viewId: Id;
  /** Times it was pasted into `viewId`, so each paste lands a step further than the last. */
  pastes: number;
}

let clipboard: Clipboard | null = null;

/** What is on the clipboard, for the UI (paste enabled) and tests. */
export const clipboardSize = (): { nodes: number; edges: number } => ({ nodes: Object.keys(clipboard?.nodes ?? {}).length, edges: Object.keys(clipboard?.edges ?? {}).length });

export function clearClipboard(): void {
  clipboard = null;
}

const plural = (count: number, word: string): string => `${count} ${word}${count === 1 ? '' : 's'}`;

/**
 * Remembers the selected nodes and the edges between them (selected or not; an edge needs both of
 * its nodes). Portal nodes are automatic and are not copied. Returns whether anything was copied.
 */
export function copySelection(): boolean {
  const viewId = currentViewIdNow();
  const view = own(getActiveProject().views, viewId);
  const refs = selectedRefs();
  if (!view || refs.length === 0) return false;

  const nodes: Record<Id, GraphNode> = {};
  for (const ref of refs) {
    const node = ref.kind === 'node' ? own(view.nodes, ref.id) : undefined;
    if (node && !node.portal) nodes[node.id] = cloneData(node);
  }
  if (Object.keys(nodes).length === 0) {
    notify.info('Select at least one node to copy (an edge needs both of its nodes).');
    return false;
  }
  const edges: Record<Id, GraphEdge> = {};
  for (const edge of Object.values(view.edges)) {
    if (Object.hasOwn(nodes, edge.tail) && Object.hasOwn(nodes, edge.head)) edges[edge.id] = cloneData(edge);
  }
  clipboard = { nodes, edges, viewId, pastes: 0 };
  return true;
}

/** Copy, then delete what was copied (one undo step for the delete; locked objects and portals stay). */
export function cutSelection(): void {
  if (copySelection()) deleteSelection();
}

const center = (nodes: GraphNode[]): Vec2 => {
  const xs = nodes.map((n) => n.position.x);
  const ys = nodes.map((n) => n.position.y);
  return { x: (Math.min(...xs) + Math.max(...xs)) / 2, y: (Math.min(...ys) + Math.max(...ys)) / 2 };
};

/**
 * Puts a new copy of the clipboard into the visible view and selects it, as one undoable step.
 * In the view it was copied from, every paste sits one step (the duplicate offset) further down and
 * right; in another view the copy is centered on what is on screen. Subgraphs are not copied.
 */
export function pasteClipboard(): void {
  if (!clipboard) {
    notify.info('Nothing to paste: copy some nodes first.');
    return;
  }
  const viewId = currentViewIdNow();
  const project = getActiveProject();
  if (!own(project.views, viewId)) return;

  const originals = Object.values(clipboard.nodes);
  let offset: Vec2;
  if (viewId === clipboard.viewId) {
    clipboard.pastes += 1;
    offset = { x: DUPLICATE_OFFSET.x * clipboard.pastes, y: DUPLICATE_OFFSET.y * clipboard.pastes };
  } else {
    const visible = visibleWorldRect(cameraOf(viewId), useViewportStore.getState().canvasSize);
    let target: Vec2 = { x: visible.x + visible.w / 2, y: visible.y + visible.h / 2 };
    if (useUiStore.getState().snapToGrid) target = snapToGrid(target, project.settings.gridSize);
    const from = center(originals);
    offset = { x: target.x - from.x, y: target.y - from.y };
  }

  const wanted: ObjectRef[] = originals.map((n) => ({ kind: 'node', id: n.id }));
  const plan = planDuplicate(clipboard, wanted, offset);
  mutateActive(`Paste ${plural(plan.nodes.length + plan.edges.length, 'object')}`, (draft) => addMany(draft, viewId, plan.nodes, plan.edges));
  useSelectionStore.getState().set([...plan.nodes.map((n): ObjectRef => ({ kind: 'node', id: n.id })), ...plan.edges.map((e): ObjectRef => ({ kind: 'edge', id: e.id }))]);
  if (plan.withoutSubgraph.length > 0) notify.info('Subgraphs are not copied: the pasted objects start without one.');
}
