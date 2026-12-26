import type { GraphNode, NodeAppearance } from '../../types';
import { renderLabelTemplate } from '../../core/appearance/template';
import { drawShapeAppearance } from './drawShape';

/**
 * Draws one node with an ALREADY RESOLVED appearance, in world space. Order:
 *   shadow -> fill (solid/gradient) -> image (clipped to the shape) -> stroke -> label.
 * Parts whose zoomScaling flag is false are drawn under an inverse-zoom transform
 * about the node center so they keep a constant on-screen size.
 */
export function drawNode(ctx: CanvasRenderingContext2D, node: GraphNode, appearance: NodeAppearance, zoom: number): void {
  const text = appearance.label.visible ? renderLabelTemplate(appearance.label.template, node) : '';
  drawShapeAppearance(ctx, node.position, appearance, appearance.zoomScaling, zoom, text);
}
