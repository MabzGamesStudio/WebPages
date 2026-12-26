import type { Vec2 } from '../types';
import { currentViewId } from '../core/navigation/graphPath';
import { getActiveProject } from '../store/mutator';
import { animationEngine, engineClockMs } from '../store/engines';
import { useInteractionStore } from '../store/interactionStore';
import { useNavigationStore } from '../store/navigationStore';
import { useSelectionStore } from '../store/selectionStore';
import { useUiStore } from '../store/uiStore';
import { useViewportStore } from '../store/viewportStore';
import type { RenderScene } from './renderer/renderTypes';

/**
 * Snapshot of all stores -> RenderScene for one frame. Called from the render loop (not React
 * render), so reading via getState() is correct here and avoids re-rendering React per frame.
 */
export function buildScene(
  canvasSize: { w: number; h: number },
  devicePixelRatio: number,
  cursorWorld: Vec2 | null,
): RenderScene | null {
  const project = getActiveProject();
  const path = useNavigationStore.getState().path;
  const viewId = path.length > 0 ? currentViewId(path) : project.rootViewId;
  const view = project.views[viewId];
  if (!view) return null;

  const ui = useUiStore.getState();
  const selection = useSelectionStore.getState();
  const interaction = useInteractionStore.getState();

  return {
    project,
    view,
    viewport: useViewportStore.getState().get(viewId, view.initialViewport),
    canvasSize,
    devicePixelRatio,
    mode: ui.mode,
    showGrid: ui.showGrid,
    selection: { nodeIds: new Set(selection.nodeIds), edgeIds: new Set(selection.edgeIds) },
    hover: interaction.hover,
    overrides: animationEngine.tick(project, engineClockMs()),
    marquee: interaction.marquee,
    edgeDraft: interaction.edgeDraft,
    cursorWorld,
  };
}
