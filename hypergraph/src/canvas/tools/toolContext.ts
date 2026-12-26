import type { GraphView, Id, ObjectRef, Viewport } from '../../types';
import { createStyleResolver } from '../../core/appearance/resolve';
import { hitTest, hitTestRect, type Hit } from '../../core/geometry/hitTest';
import { snapToGrid } from '../../core/geometry/snap';
import { getObject, own } from '../../core/model/queries';
import { runButtonCommand } from '../../store/buttonCommands';
import { buttonEventName, createUserEvent, SystemEvents } from '../../core/triggers/triggerEvents';
import { dispatchTrigger } from '../../store/engines';
import { useInteractionStore } from '../../store/interactionStore';
import { getActiveProject, mutateActive } from '../../store/mutator';
import { currentViewIdNow, enterSubgraph } from '../../store/navigationController';
import { notify } from '../../store/notificationStore';
import { useSelectionStore } from '../../store/selectionStore';
import { useUiStore } from '../../store/uiStore';
import { useViewportStore } from '../../store/viewportStore';
import type { ToolContext } from './CanvasTool';

function sameHit(a: Hit, b: Hit): boolean {
  if (a === b) return true;
  if (a === null || b === null || a.kind !== b.kind) return false;
  if (a.kind === 'button' && b.kind === 'button') return a.ownerId === b.ownerId && a.buttonId === b.buttonId;
  return 'id' in a && 'id' in b && a.id === b.id;
}

/** The visible view of the active project (the root while the route is empty or stale). */
function currentView(): GraphView {
  const project = getActiveProject();
  return own(project.views, currentViewIdNow()) ?? project.views[project.rootViewId];
}

function currentViewport(view: GraphView): Viewport {
  return useViewportStore.getState().get(view.id, view.initialViewport);
}

/**
 * Builds a ToolContext bound to the current stores. Wiring:
 *   getProject/mutate  -> store/mutator (edit = real + undoable, view = sandbox)
 *   getView/viewport   -> navigationStore + viewportStore
 *   selection          -> selectionStore
 *   hover/marquee/draft-> interactionStore
 *   snap               -> core/geometry/snap when uiStore.snapToGrid
 *   raiseClick/Button  -> store/engines.dispatchTrigger with core/triggers/triggerEvents factories
 *
 * The context holds no state of its own: every call reads the stores, so one instance can be kept
 * for the life of the canvas.
 */
export function createToolContext(): ToolContext {
  return {
    getProject: getActiveProject,
    getView: currentView,
    getViewport: () => currentViewport(currentView()),
    setViewport: (viewport) => useViewportStore.getState().set(currentView().id, viewport),

    hitTest: (world) => {
      const project = getActiveProject();
      const view = currentView();
      return hitTest(view, world, currentViewport(view), createStyleResolver(project), { mode: useUiStore.getState().mode });
    },
    hitTestRect: (rect, only) => {
      const project = getActiveProject();
      const view = currentView();
      return hitTestRect(view, rect, createStyleResolver(project), only, currentViewport(view).zoom, useUiStore.getState().mode);
    },
    snap: (point) => (useUiStore.getState().snapToGrid ? snapToGrid(point, getActiveProject().settings.gridSize) : point),

    getSelection: () => {
      const { nodeIds, edgeIds } = useSelectionStore.getState();
      return { nodeIds, edgeIds };
    },
    select: (refs, additive = false) => {
      const selection = useSelectionStore.getState();
      if (additive) selection.add(refs);
      else selection.set(refs);
    },
    toggleSelect: (ref: ObjectRef) => useSelectionStore.getState().toggle(ref),
    clearSelection: () => useSelectionStore.getState().clear(),

    mutate: (label, recipe, meta) => mutateActive(label, recipe, meta),

    setHover: (hit) => {
      if (!sameHit(useInteractionStore.getState().hover, hit)) useInteractionStore.getState().setHover(hit);
    },
    setMarquee: (rect) => useInteractionStore.getState().setMarquee(rect),
    setEdgeDraft: (draft) => useInteractionStore.getState().setEdgeDraft(draft),
    getEdgeDraft: () => useInteractionStore.getState().edgeDraft,

    raiseClick: (ref) => dispatchTrigger(createUserEvent(SystemEvents.click, currentViewIdNow(), ref)),
    raiseButton: (ownerRef: ObjectRef, buttonId: Id) => {
      const command = getObject(currentView(), ownerRef)?.buttons.find((b) => b.id === buttonId)?.command;
      if (command) runButtonCommand(command, ownerRef.id);
      else dispatchTrigger(createUserEvent(buttonEventName(buttonId), currentViewIdNow(), ownerRef));
    },
    enterSubgraph: (ref) => {
      if (!enterSubgraph(ref)) notify.info('This object has no subgraph.');
    },
    editObject: () => useUiStore.getState().focusName(),
  };
}
