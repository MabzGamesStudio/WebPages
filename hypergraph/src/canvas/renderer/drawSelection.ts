import type { GraphEdge, GraphNode, GraphView, Vec2 } from '../../types';
import type { StyleResolver } from '../../core/appearance/resolve';
import { buildEdgeRoute, flattenRoute, getBadgePosition, routeEnd } from '../../core/geometry/edgePaths';
import { EDGE_HANDLE_RADIUS_PX, getEdgeHandles } from '../../core/geometry/handles';
import { footprintOutline, outlineToPath2D, shapeFrame } from '../../core/geometry/shapes';
import { partScale } from '../../core/geometry/viewport';

export const SELECTION_COLOR = '#4c8dff';
const SELECTION_FILL = 'rgba(76, 141, 255, 0.08)';
const HOVER_COLOR = 'rgba(76, 141, 255, 0.65)';
const GLOW_COLOR = 'rgba(76, 141, 255, 0.4)';
const HOVER_GLOW_COLOR = 'rgba(76, 141, 255, 0.22)';

/** Space (CSS px) between a shape and its selection outline. */
const OUTLINE_GAP_PX = 5;

/**
 * Selection / hover chrome in world space, drawn over the content: outline around the shape,
 * and for single selection in edit mode the manipulation handles (edge control points,
 * piecewise waypoints). Line widths are divided by zoom so chrome stays 1-2 screen px.
 *
 * A locked object gets a dashed outline.
 */
export function drawNodeSelection(ctx: CanvasRenderingContext2D, node: GraphNode, styles: StyleResolver, zoom: number, hovered: boolean): void {
  const appearance = styles.node(node);
  const frame = shapeFrame(node.position, appearance, partScale(appearance.zoomScaling.shape, zoom));
  const grow = (2 * OUTLINE_GAP_PX) / zoom;
  const path = outlineToPath2D(footprintOutline({ ...frame, size: { w: frame.size.w + grow, h: frame.size.h + grow } }));

  ctx.save();
  try {
    if (!hovered) {
      ctx.fillStyle = SELECTION_FILL;
      ctx.fill(path);
    }
    ctx.strokeStyle = hovered ? HOVER_COLOR : SELECTION_COLOR;
    ctx.lineWidth = (hovered ? 1.5 : 2) / zoom;
    ctx.lineJoin = 'round';
    if (node.locked) ctx.setLineDash([6 / zoom, 4 / zoom]);
    ctx.stroke(path);
  } finally {
    ctx.restore();
  }
}

function strokePolyline(ctx: CanvasRenderingContext2D, points: Vec2[]): void {
  ctx.beginPath();
  points.forEach((p, i) => (i === 0 ? ctx.moveTo(p.x, p.y) : ctx.lineTo(p.x, p.y)));
  ctx.stroke();
}

export function drawEdgeSelection(
  ctx: CanvasRenderingContext2D,
  edge: GraphEdge,
  view: GraphView,
  styles: StyleResolver,
  zoom: number,
  hovered: boolean,
  showHandles: boolean,
): void {
  const appearance = styles.edge(edge);
  const route = buildEdgeRoute(edge, view, styles, zoom);
  if (route.segments.length === 0) return;
  const points = flattenRoute(route, 0.25 / zoom);
  const lineWidth = Math.max(0, appearance.line.width) * partScale(appearance.zoomScaling.line, zoom);

  ctx.save();
  try {
    // a glow under the line's own width, so a thin edge is still clearly marked
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.strokeStyle = hovered ? HOVER_GLOW_COLOR : GLOW_COLOR;
    ctx.lineWidth = lineWidth + 8 / zoom;
    if (edge.locked) ctx.setLineDash([8 / zoom, 6 / zoom]);
    strokePolyline(ctx, points);
    ctx.setLineDash([]);

    // the badge
    const badge = appearance.badge;
    const anchor = getBadgePosition(edge, view, styles, zoom);
    const frame = shapeFrame(anchor, badge, partScale(appearance.zoomScaling.shape, zoom));
    const grow = (2 * OUTLINE_GAP_PX) / zoom;
    const path = outlineToPath2D(footprintOutline({ ...frame, size: { w: frame.size.w + grow, h: frame.size.h + grow } }));
    ctx.strokeStyle = hovered ? HOVER_COLOR : SELECTION_COLOR;
    ctx.lineWidth = (hovered ? 1.5 : 2) / zoom;
    ctx.stroke(path);

    if (showHandles && !hovered) drawHandles(ctx, edge, route.start, routeEnd(route), zoom);
  } finally {
    ctx.restore();
  }
}

/** Guide lines from the ends of the curve to its control points, then the grab points themselves. */
function drawHandles(ctx: CanvasRenderingContext2D, edge: GraphEdge, start: Vec2, end: Vec2, zoom: number): void {
  const { geometry } = edge;
  if (geometry.kind === 'straight') return;

  ctx.strokeStyle = SELECTION_COLOR;
  ctx.lineWidth = 1 / zoom;
  ctx.setLineDash([4 / zoom, 3 / zoom]);
  ctx.beginPath();
  if (geometry.kind === 'bezier') {
    ctx.moveTo(start.x, start.y);
    ctx.lineTo(geometry.c1.x, geometry.c1.y);
    ctx.moveTo(end.x, end.y);
    ctx.lineTo(geometry.c2.x, geometry.c2.y);
  } else {
    let previous = start;
    for (const segment of geometry.segments) {
      if (segment.kind === 'bezier') {
        ctx.moveTo(previous.x, previous.y);
        ctx.lineTo(segment.c1.x, segment.c1.y);
        ctx.moveTo(segment.to.x, segment.to.y);
        ctx.lineTo(segment.c2.x, segment.c2.y);
      }
      previous = segment.to;
    }
  }
  ctx.stroke();
  ctx.setLineDash([]);

  const radius = EDGE_HANDLE_RADIUS_PX / zoom;
  ctx.fillStyle = '#ffffff';
  ctx.strokeStyle = SELECTION_COLOR;
  ctx.lineWidth = 2 / zoom;
  for (const handle of getEdgeHandles(edge)) {
    const { x, y } = handle.position;
    ctx.beginPath();
    if (handle.part === 'to') ctx.rect(x - radius, y - radius, radius * 2, radius * 2); // waypoints are squares
    else ctx.arc(x, y, radius, 0, Math.PI * 2); // control points are circles
    ctx.fill();
    ctx.stroke();
  }
}
