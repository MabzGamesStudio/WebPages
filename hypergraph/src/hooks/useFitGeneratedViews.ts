import { useEffect } from 'react';
import { zoomToFit } from '../app/actions';
import { own } from '../core/model/queries';
import { useActiveProject } from '../store/selectors';
import { useNavigationStore } from '../store/navigationStore';
import { useViewportStore } from '../store/viewportStore';
import { currentViewId } from '../core/navigation/graphPath';

/** A generated graph (codebase folder, file...) is laid out around (0, 0): frame it the first time it is opened. */
export function useFitGeneratedViews(): void {
  const path = useNavigationStore((s) => s.path);
  const project = useActiveProject();
  const viewId = path.length > 0 ? currentViewId(path) : project.rootViewId;
  const generated = own(project.views, viewId)?.noPortals === true;

  useEffect(() => {
    if (!generated || useViewportStore.getState().viewports[viewId]) return;
    zoomToFit();
    const fitted = useViewportStore.getState().viewports[viewId];
    const { canvasSize, set } = useViewportStore.getState();
    // a graph with two nodes should not fill the window with them
    if (fitted && fitted.zoom > 1) {
      const center = { x: (canvasSize.w / 2 - fitted.x) / fitted.zoom, y: (canvasSize.h / 2 - fitted.y) / fitted.zoom };
      set(viewId, { zoom: 1, x: canvasSize.w / 2 - center.x, y: canvasSize.h / 2 - center.y });
    }
  }, [viewId, generated]);
}
