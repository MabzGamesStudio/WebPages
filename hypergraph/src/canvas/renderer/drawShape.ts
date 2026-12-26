import type { ShapeAppearance, Vec2, ZoomScaling } from '../../types';
import { footprintOutline, frameOutline, outlineBounds, outlineToPath2D, shapeFrame } from '../../core/geometry/shapes';
import { partScale } from '../../core/geometry/viewport';
import { drawLabel } from './drawLabel';
import { getCachedImage } from './imageCache';
import { applyShadow, clearShadow, dashPattern, isVisiblePaint, toCanvasPaint } from './paint';

/**
 * Draws everything a node body and an edge badge have in common: shadow, fill, image (clipped to
 * the shape), stroke and label, in that order. The shape, the image and the text each follow
 * their own zoomScaling flag: a part that does not scale keeps its on-screen size, which means it
 * is drawn 1 / zoom times its stored size about the shape's center.
 *
 * `labelText` is the already expanded label template. World space, resolved appearance.
 */
export function drawShapeAppearance(
  ctx: CanvasRenderingContext2D,
  anchor: Vec2,
  appearance: ShapeAppearance,
  scaling: ZoomScaling,
  zoom: number,
  labelText: string,
): void {
  const shapeScale = partScale(scaling.shape, zoom);
  const frame = shapeFrame(anchor, appearance, shapeScale);
  const outline = frameOutline(frame);
  // 'none' still holds an image and a label, in its box
  const footprint = footprintOutline(frame);
  const box = outlineBounds(footprint);
  if (!box) return;

  ctx.save();
  try {
    ctx.globalAlpha *= Math.min(1, Math.max(0, appearance.opacity));

    const hasBody = outline.kind !== 'none';
    const path = hasBody ? outlineToPath2D(outline) : null;
    const fill = hasBody ? toCanvasPaint(ctx, appearance.fill, box) : null;
    const strokeWidth = Math.max(0, appearance.stroke.width) * shapeScale;
    const strokeVisible = hasBody && strokeWidth > 0 && isVisiblePaint(appearance.stroke.paint);
    const image = appearance.image.src ? getCachedImage(appearance.image.src) : null;

    // The shadow belongs to the first thing that is actually painted.
    let shadowPending = appearance.shadow.enabled;
    const withShadow = (paint: () => void): void => {
      if (shadowPending) {
        applyShadow(ctx, appearance.shadow);
        paint();
        clearShadow(ctx);
        shadowPending = false;
      } else {
        paint();
      }
    };

    if (path && fill !== null) {
      ctx.fillStyle = fill;
      withShadow(() => ctx.fill(path));
    }

    if (image) {
      ctx.save();
      ctx.clip(outlineToPath2D(footprint));
      ctx.globalAlpha *= Math.min(1, Math.max(0, appearance.image.opacity));
      const imageScale = partScale(scaling.image, zoom) / shapeScale;
      const bw = frame.size.w * imageScale;
      const bh = frame.size.h * imageScale;
      const nw = image.naturalWidth || image.width || 1;
      const nh = image.naturalHeight || image.height || 1;
      let w = bw;
      let h = bh;
      if (appearance.image.fit !== 'stretch') {
        const factor = appearance.image.fit === 'cover' ? Math.max(bw / nw, bh / nh) : Math.min(bw / nw, bh / nh);
        w = nw * factor;
        h = nh * factor;
      }
      if (w > 0 && h > 0) {
        const draw = (): void => ctx.drawImage(image, frame.center.x - w / 2, frame.center.y - h / 2, w, h);
        if (fill === null && !strokeVisible) withShadow(draw);
        else draw();
      }
      ctx.restore();
    }

    if (path && strokeVisible) {
      const stroke = toCanvasPaint(ctx, appearance.stroke.paint, box);
      if (stroke !== null) {
        ctx.strokeStyle = stroke;
        ctx.lineWidth = strokeWidth;
        ctx.lineJoin = 'round';
        ctx.setLineDash(dashPattern(appearance.stroke.dash, strokeWidth, 'butt', shapeScale));
        withShadow(() => ctx.stroke(path));
        ctx.setLineDash([]);
      }
    }

    if (appearance.label.visible && labelText !== '') {
      if (scaling.text) {
        drawLabel(ctx, appearance.label, labelText, frame.center, frame.size);
      } else {
        ctx.translate(frame.center.x, frame.center.y);
        ctx.scale(1 / zoom, 1 / zoom);
        drawLabel(ctx, appearance.label, labelText, { x: 0, y: 0 }, { w: frame.size.w * zoom, h: frame.size.h * zoom });
      }
    }
  } finally {
    ctx.restore();
  }
}
