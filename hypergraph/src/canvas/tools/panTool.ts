import type { Vec2 } from '../../types';
import { panBy } from '../../core/geometry/viewport';
import type { CanvasTool } from './CanvasTool';

let last: Vec2 | null = null;

/** Drag anywhere to move the camera. */
export const panTool: CanvasTool = {
  id: 'pan',
  cursor: 'grab',
  cursorFor: () => (last ? 'grabbing' : 'grab'),
  onDeactivate() {
    last = null;
  },
  onPointerDown(e) {
    if (e.button === 0) last = e.screen;
  },
  onPointerMove(e, ctx) {
    if (!last) return;
    ctx.setViewport(panBy(ctx.getViewport(), { x: e.screen.x - last.x, y: e.screen.y - last.y }));
    last = e.screen;
  },
  onPointerUp() {
    last = null;
  },
};
