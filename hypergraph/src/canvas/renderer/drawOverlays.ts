import type { GraphView, Rect, Vec2 } from '../../types';
import type { EdgeDraft } from '../../store/interactionStore';
import type { StyleResolver } from '../../core/appearance/resolve';
import { footprintOutline, outlineBoundaryPoint, shapeFrame } from '../../core/geometry/shapes';
import { partScale } from '../../core/geometry/viewport';
import { own } from '../../core/model/queries';
import { SELECTION_COLOR } from './drawSelection';

/** Translucent selection rectangle (world space). */
export function drawMarquee(ctx: CanvasRenderingContext2D, rect: Rect, zoom: number): void {
  ctx.save();
  ctx.fillStyle = 'rgba(76, 141, 255, 0.12)';
  ctx.fillRect(rect.x, rect.y, rect.w, rect.h);
  ctx.strokeStyle = SELECTION_COLOR;
  ctx.lineWidth = 1 / zoom;
  ctx.setLineDash([5 / zoom, 4 / zoom]);
  ctx.strokeRect(rect.x, rect.y, rect.w, rect.h);
  ctx.restore();
}

/**
 * Rubber-band preview of the edge being created from `draft.tail` to the cursor: a dashed line
 * that leaves the tail node's outline, with an arrow head at the cursor.
 */
export function drawEdgeDraft(
  ctx: CanvasRenderingContext2D,
  draft: EdgeDraft,
  view: GraphView,
  styles: StyleResolver,
  cursorWorld: Vec2,
  zoom: number,
): void {
  const tail = own(view.nodes, draft.tail);
  if (!tail) return;
  const appearance = styles.node(tail);
  const frame = shapeFrame(tail.position, appearance, partScale(appearance.zoomScaling.shape, zoom));
  const start = outlineBoundaryPoint(footprintOutline(frame), frame.center, cursorWorld);

  const dx = cursorWorld.x - start.x;
  const dy = cursorWorld.y - start.y;
  const length = Math.hypot(dx, dy);
  const angle = Math.atan2(dy, dx);
  const head = 12 / zoom;

  ctx.save();
  try {
    ctx.strokeStyle = SELECTION_COLOR;
    ctx.fillStyle = SELECTION_COLOR;
    ctx.lineWidth = 2 / zoom;
    ctx.lineCap = 'round';
    ctx.setLineDash([7 / zoom, 5 / zoom]);
    ctx.beginPath();
    ctx.moveTo(start.x, start.y);
    // stop short of the head so the dashes do not poke through it
    const reach = Math.max(0, length - head * 0.8);
    ctx.lineTo(start.x + Math.cos(angle) * reach, start.y + Math.sin(angle) * reach);
    ctx.stroke();
    ctx.setLineDash([]);

    if (length > head) {
      ctx.translate(cursorWorld.x, cursorWorld.y);
      ctx.rotate(angle);
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.lineTo(-head, -head * 0.4);
      ctx.lineTo(-head, head * 0.4);
      ctx.closePath();
      ctx.fill();
    }
  } finally {
    ctx.restore();
  }
}
