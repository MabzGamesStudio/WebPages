import type { EdgeAppearance, GraphEdge, GraphView, Rect } from '../../types';
import type { StyleResolver } from '../../core/appearance/resolve';
import { renderLabelTemplate } from '../../core/appearance/template';
import { buildEdgeRoute, flattenRoute, getBadgePosition, routeEnd } from '../../core/geometry/edgePaths';
import { pointsBounds, trimPolyline } from '../../core/geometry/polyline';
import { partScale } from '../../core/geometry/viewport';
import { arrowHeadInset, drawArrowHead } from './drawArrowHead';
import { drawShapeAppearance } from './drawShape';
import { applyShadow, dashPattern, isVisiblePaint, strokeAlongPath, toCanvasPaint } from './paint';

/** How closely the curve is followed when it is drawn as straight pieces, in screen pixels. */
const FLATTEN_TOLERANCE_PX = 0.25;

/**
 * Draws one edge with an ALREADY RESOLVED appearance, in world space. Order:
 *   route (core/geometry/edgePaths.buildEdgeRoute) -> line shadow -> stroke with
 *   solid/gradient/along-path paint and dash style -> arrow heads at tail/head ends ->
 *   badge shape + image + label at the badge position.
 *
 * `styles` resolves the endpoint nodes (their size decides where the line attaches).
 */
export function drawEdge(
  ctx: CanvasRenderingContext2D,
  edge: GraphEdge,
  appearance: EdgeAppearance,
  view: GraphView,
  styles: StyleResolver,
  zoom: number,
): void {
  const route = buildEdgeRoute(edge, view, styles, zoom);
  if (route.segments.length === 0) return; // an endpoint is missing (corrupt data): nothing to draw

  const { line } = appearance;
  const lineScale = partScale(appearance.zoomScaling.line, zoom);
  const width = Math.max(0, line.width) * lineScale;
  const points = flattenRoute(route, FLATTEN_TOLERANCE_PX / zoom);

  const tailVisible = appearance.tailHead.shape !== 'none';
  const headVisible = appearance.headHead.shape !== 'none';
  const tailInset = tailVisible ? arrowHeadInset(appearance.tailHead, width, lineScale) : 0;
  const headInset = headVisible ? arrowHeadInset(appearance.headHead, width, lineScale) : 0;

  ctx.save();
  try {
    ctx.globalAlpha *= Math.min(1, Math.max(0, line.opacity));
    applyShadow(ctx, line.shadow);

    // line
    const trimmed = trimPolyline(points, tailInset, headInset);
    if (trimmed.length >= 2 && width > 0 && isVisiblePaint(line.paint)) {
      ctx.lineWidth = width;
      ctx.lineCap = line.cap;
      ctx.lineJoin = line.join;
      ctx.setLineDash(dashPattern(line.dash, width, line.cap, lineScale));
      ctx.lineDashOffset = line.dashOffset * lineScale;

      if (line.paint.kind === 'alongPath') {
        strokeAlongPath(ctx, trimmed, line.paint, 3 / zoom);
      } else {
        const bounds: Rect = pointsBounds(trimmed) ?? { x: 0, y: 0, w: 0, h: 0 };
        const stroke = toCanvasPaint(ctx, line.paint, bounds);
        if (stroke !== null) {
          ctx.strokeStyle = stroke;
          ctx.beginPath();
          trimmed.forEach((p, i) => (i === 0 ? ctx.moveTo(p.x, p.y) : ctx.lineTo(p.x, p.y)));
          ctx.stroke();
        }
      }
      ctx.setLineDash([]);
    }

    // arrow heads: the tail head points backwards along the route
    if (tailVisible) drawArrowHead(ctx, appearance.tailHead, route.start, route.startAngle + Math.PI, width, lineScale);
    if (headVisible) drawArrowHead(ctx, appearance.headHead, routeEnd(route), route.endAngle, width, lineScale);
  } finally {
    ctx.restore();
  }

  // badge (carries the edge's own image and label)
  const badge = appearance.badge;
  if (badge.shape !== 'none' || badge.image.src || (badge.label.visible && badge.label.template !== '')) {
    const text = badge.label.visible ? renderLabelTemplate(badge.label.template, edge) : '';
    drawShapeAppearance(ctx, getBadgePosition(edge, view, styles, zoom), badge, appearance.zoomScaling, zoom, text);
  }
}
