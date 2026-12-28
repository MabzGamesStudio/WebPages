import { horizonDip } from '../geo/wgs84';
import { outlinedText } from './labels';
import { onScreen, projectAzEl, type View } from './projection';

const CARDINALS = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'];

/** The true curved-Earth horizon with a compass scale on it. */
export function drawHorizon(ctx: CanvasRenderingContext2D, view: View, height: number) {
  const el = -horizonDip(height);
  ctx.save();
  ctx.strokeStyle = 'rgba(255,255,255,0.85)';
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  let drawing = false;
  for (let az = 0; az <= 360; az += 2) {
    const p = projectAzEl(view, az, el);
    if (!p) drawing = false;
    else if (drawing) ctx.lineTo(p.x, p.y);
    else {
      ctx.moveTo(p.x, p.y);
      drawing = true;
    }
  }
  ctx.stroke();

  ctx.font = '600 12px system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'top';
  for (let az = 0; az < 360; az += 15) {
    const p = projectAzEl(view, az, el);
    if (!p || !onScreen(view, p, 20)) continue;
    ctx.fillStyle = '#fff';
    ctx.fillRect(p.x - 0.5, p.y - 4, 1, 8);
    const text = az % 45 === 0 ? CARDINALS[az / 45] : `${az}°`;
    outlinedText(ctx, text, p.x, p.y + 8, az === 0 ? '#ff6b6b' : '#fff');
  }
  ctx.restore();
}
