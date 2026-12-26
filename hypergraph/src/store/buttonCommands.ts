/** The built-in actions a button can run (ButtonConfig.command). They only read and navigate. */
import type { ButtonCommand, Id } from '../types';
import { codeRefOf, indexCodebase, type CodeEntry } from '../core/codebase/dependencies';
import { own } from '../core/model/queries';
import { useDialogStore } from './dialogStore';
import { getActiveProject } from './mutator';
import { currentViewIdNow, goToView } from './navigationController';
import { notify } from './notificationStore';
import { useSelectionStore } from './selectionStore';
import { useViewportStore } from './viewportStore';

/** Shows the graph holding `entry`, centred on it and selected. */
export function revealNode(entry: CodeEntry): void {
  useDialogStore.getState().close();
  if (entry.viewId !== currentViewIdNow() && !goToView(entry.viewId)) {
    notify.info('That graph can no longer be reached.');
    return;
  }
  const { canvasSize, set } = useViewportStore.getState();
  const { x, y } = entry.node.position;
  set(entry.viewId, { zoom: 1, x: canvasSize.w / 2 - x, y: canvasSize.h / 2 - y });
  useSelectionStore.getState().set([{ kind: 'node', id: entry.node.id }]);
}

/** Runs `command` for the node `nodeId` of the visible view. */
export function runButtonCommand(command: ButtonCommand, nodeId: Id): void {
  const project = getActiveProject();
  let viewId = currentViewIdNow();
  const view = own(project.views, viewId);
  let node = view ? own(view.nodes, nodeId) : undefined;
  if (!node) return;

  // a reference stands for a node of another graph
  const ref = codeRefOf(node);
  if (ref?.reference) {
    const real = indexCodebase(project, ref.codebase).get(ref.key);
    if (!real) {
      notify.info('The thing this refers to was deleted.');
      return;
    }
    if (command === 'goto') return revealNode(real);
    viewId = real.viewId;
    node = real.node;
  }
  if (command === 'goto') {
    const target = ref?.target ? indexCodebase(project, ref.codebase).get(ref.target) : undefined;
    if (target) revealNode(target);
    return;
  }

  const open = useDialogStore.getState().open;
  if (command === 'code' || command === 'notes') open({ kind: command, viewId, nodeId: node.id });
  else open({ kind: 'deps', viewId, nodeId: node.id, depth: command === 'deps' ? 1 : Math.max(1, project.settings.dependencyDepth) });
}
