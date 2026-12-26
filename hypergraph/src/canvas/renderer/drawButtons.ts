import type { AppMode, GraphObject, Vec2 } from '../../types';
import { footprintOutline, outlineBounds, outlineToPath2D } from '../../core/geometry/shapes';
import { drawLabel } from './drawLabel';
import { toCanvasPaint } from './paint';

const FALLBACK_FILL = '#2a2f3d';
const HOVER_TINT = 'rgba(255, 255, 255, 0.18)';
const BORDER = 'rgba(255, 255, 255, 0.55)';

/**
 * Draws the ButtonConfig controls attached to an object (shape, size, offset, label), honoring
 * each button's `visibleIn` against the current mode. `anchor` is where the object's buttons
 * hang from: a node's position, or an edge's badge position. Buttons are hit-tested by
 * core/geometry/hitTest with the same frames, so what is drawn is what can be clicked.
 */
export function drawButtons(
  ctx: CanvasRenderingContext2D,
  object: GraphObject,
  anchor: Vec2,
  mode: AppMode,
  zoom: number,
  hoveredButtonId: string | null = null,
): void {
  for (const button of object.buttons) {
    if (button.visibleIn !== 'both' && button.visibleIn !== mode) continue;
    const center = { x: anchor.x + button.offset.x, y: anchor.y + button.offset.y };
    const outline = footprintOutline({ shape: button.shape, params: {}, center, size: button.size });
    const box = outlineBounds(outline);
    if (!box) continue;
    const path = outlineToPath2D(outline);

    ctx.save();
    try {
      ctx.fillStyle = toCanvasPaint(ctx, button.fill, box) ?? FALLBACK_FILL;
      ctx.fill(path);
      if (hoveredButtonId === button.id) {
        ctx.fillStyle = HOVER_TINT;
        ctx.fill(path);
      }
      ctx.strokeStyle = BORDER;
      ctx.lineWidth = 1.5 / zoom;
      ctx.stroke(path);
      drawLabel(ctx, { visible: true, template: '', style: { ...button.textStyle, align: 'center', verticalAlign: 'middle' } }, button.label, center, button.size);
    } finally {
      ctx.restore();
    }
  }
}
