import type { LineSet } from '../geo/lines';
import type { View } from './projection';

export interface LineStyle {
  color: string;
  width: number;
  /** Opacity of parts above the horizon and of parts hidden behind the Earth. */
  seen: number;
  hidden: number;
  /** Only draw points this far away (straight-line metres). */
  min?: number;
  max?: number;
}

export function drawLines(ctx: CanvasRenderingContext2D, view: View, set: LineSet, style: LineStyle) {
  const { right: r, up: u, forward: f } = view.pose;
  const { enu, seen, chunks } = set;
  const cx = view.width / 2;
  const cy = view.height / 2;
  const k = view.focal;
  // Near plane, metres. Segments crossing it are clipped, not dropped.
  const NEAR = 1;
  const min = style.min ?? 0;
  const max = style.max ?? Infinity;
  const min2 = min * min;
  const max2 = max * max;
  const paths = [new Path2D(), new Path2D()];

  for (const chunk of chunks) {
    const [ax, ay, az] = chunk.axis;
    const angle = Math.acos(Math.max(-1, Math.min(1, ax * f[0] + ay * f[1] + az * f[2])));
    if (angle > view.cone + chunk.spread || chunk.distance > max) continue;

    let px = 0;
    let py = 0;
    let pz = -1;
    let pen = -1; // which path holds an open sub-path ending at the previous point
    const last = chunk.start + chunk.count - 1;
    // Far-off runs need fewer points: the skipped detail is only a few pixels.
    const skip = chunk.distance > 4_000_000 ? 8 : chunk.distance > 1_500_000 ? 4 : chunk.distance > 300_000 ? 2 : 1;
    let previous = -1;
    for (let i = chunk.start; i <= last; i = i < last ? Math.min(last, i + skip) : last + 1) {
      const e = enu[i * 3];
      const n = enu[i * 3 + 1];
      const h = enu[i * 3 + 2];
      const d2 = e * e + n * n + h * h;
      if (d2 < min2 || d2 > max2) {
        previous = -1;
        pen = -1;
        continue;
      }
      const x = e * r[0] + n * r[1] + h * r[2];
      const y = e * u[0] + n * u[1] + h * u[2];
      const z = e * f[0] + n * f[1] + h * f[2];
      if (previous >= 0 && (z > NEAR || pz > NEAR)) {
        const which = seen[i] ? 0 : 1;
        const path = paths[which];
        const t = (NEAR - pz) / (z - pz);
        if (pz <= NEAR) {
          path.moveTo(cx + (k * (px + (x - px) * t)) / NEAR, cy - (k * (py + (y - py) * t)) / NEAR);
        } else if (pen !== which) {
          path.moveTo(cx + (k * px) / pz, cy - (k * py) / pz);
        }
        if (z > NEAR) {
          path.lineTo(cx + (k * x) / z, cy - (k * y) / z);
          pen = which;
        } else {
          path.lineTo(cx + (k * (px + (x - px) * t)) / NEAR, cy - (k * (py + (y - py) * t)) / NEAR);
          pen = -1;
        }
      } else {
        pen = -1;
      }
      px = x;
      py = y;
      pz = z;
      previous = i;
    }
  }

  ctx.save();
  ctx.strokeStyle = style.color;
  ctx.lineWidth = style.width;
  ctx.globalAlpha = style.seen;
  ctx.stroke(paths[0]);
  ctx.globalAlpha = style.hidden;
  ctx.stroke(paths[1]);
  ctx.restore();
}
