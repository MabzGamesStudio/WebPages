import type { Vec2 } from '../../types';
import { rectFromPoints } from '../../utils/math';
import type { CanvasTool } from './CanvasTool';
import { CLICK_SLOP_PX, hitToRef } from './hitRef';

export type MultiSelectScope = 'all' | 'nodes' | 'edges';

/**
 * Drag a rectangle to select everything it touches (restricted to nodes or to edges for the two
 * narrow variants). Shift / Ctrl / Cmd adds to the selection instead of replacing it. A click
 * without dragging picks the object under the pointer (when it fits the scope) or clears the
 * selection.
 */
export function createMultiSelectTool(scope: MultiSelectScope): CanvasTool {
  const only = scope === 'nodes' ? 'node' : scope === 'edges' ? 'edge' : undefined;
  const id = scope === 'all' ? 'multiSelect' : scope === 'nodes' ? 'multiSelectNodes' : 'multiSelectEdges';

  let press: { startWorld: Vec2; startScreen: Vec2; additive: boolean; dragging: boolean } | null = null;

  return {
    id,
    cursor: 'crosshair',
    cursorFor: () => 'crosshair',
    onDeactivate(ctx) {
      press = null;
      ctx.setMarquee(null);
    },
    onPointerDown(e) {
      if (e.button !== 0) return;
      press = { startWorld: e.world, startScreen: e.screen, additive: e.shiftKey || e.ctrlKey || e.metaKey, dragging: false };
    },
    onPointerMove(e, ctx) {
      if (!press) return;
      if (!press.dragging && Math.hypot(e.screen.x - press.startScreen.x, e.screen.y - press.startScreen.y) > CLICK_SLOP_PX) press.dragging = true;
      if (press.dragging) ctx.setMarquee(rectFromPoints(press.startWorld, e.world));
    },
    onPointerUp(e, ctx) {
      const finished = press;
      press = null;
      if (!finished) return;
      ctx.setMarquee(null);

      if (finished.dragging) {
        ctx.select(ctx.hitTestRect(rectFromPoints(finished.startWorld, e.world), only), finished.additive);
        return;
      }
      const ref = hitToRef(ctx.hitTest(e.world));
      if (ref && (only === undefined || ref.kind === only)) {
        if (finished.additive) ctx.toggleSelect(ref);
        else ctx.select([ref]);
      } else if (!finished.additive) {
        ctx.clearSelection();
      }
    },
  };
}
