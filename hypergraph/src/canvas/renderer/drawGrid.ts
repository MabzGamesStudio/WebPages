import type { ProjectSettings, Viewport } from '../../types';

/**
 * Draws the background grid in screen space (crisp 1px lines, no scaling artifacts).
 * Lines are spaced by settings.gridSize * zoom; fades out when lines would be < 6px apart.
 */
export function drawGrid(
  ctx: CanvasRenderingContext2D,
  viewport: Viewport,
  canvasSize: { w: number; h: number },
  settings: Pick<ProjectSettings, 'gridSize' | 'gridColor'>,
): void {
  const step = settings.gridSize * viewport.zoom;
  if (step < 6) return;

  const offsetX = ((viewport.x % step) + step) % step;
  const offsetY = ((viewport.y % step) + step) % step;

  ctx.save();
  ctx.strokeStyle = settings.gridColor;
  ctx.lineWidth = 1;
  ctx.beginPath();
  for (let x = offsetX; x <= canvasSize.w; x += step) {
    ctx.moveTo(Math.round(x) + 0.5, 0);
    ctx.lineTo(Math.round(x) + 0.5, canvasSize.h);
  }
  for (let y = offsetY; y <= canvasSize.h; y += step) {
    ctx.moveTo(0, Math.round(y) + 0.5);
    ctx.lineTo(canvasSize.w, Math.round(y) + 0.5);
  }
  ctx.stroke();
  ctx.restore();
}
