// Ghost wireframe boxes + labels drawn on a transparent 2D canvas above the 3D view.
// Renderer-agnostic (works the same over WebGPU and WebGL2).

import type { OrbitCamera } from "./camera";

const EDGES: [number, number][] = [
  [0, 1], [1, 3], [3, 2], [2, 0], [4, 5], [5, 7], [7, 6], [6, 4], [0, 4], [1, 5], [2, 6], [3, 7],
];

/**
 * boxes: 8 floats per box [component_index, min xyz, max xyz, has_atoms].
 * label(i) / color(i) give the text and colour of component number i.
 */
export function drawBoxes(
  cv: HTMLCanvasElement, view: HTMLCanvasElement, cam: OrbitCamera, boxes: Float32Array,
  label: (i: number) => string, color: (i: number) => string,
) {
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  const W = view.clientWidth, H = view.clientHeight;
  if (cv.width !== Math.floor(W * dpr) || cv.height !== Math.floor(H * dpr)) {
    cv.width = Math.floor(W * dpr);
    cv.height = Math.floor(H * dpr);
  }
  const ctx = cv.getContext("2d")!;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, W, H);
  if (boxes.length === 0) return;

  const m = cam.matrices(W / Math.max(1, H)).viewProj;
  const proj = (x: number, y: number, z: number) => {
    const cx = m[0] * x + m[4] * y + m[8] * z + m[12];
    const cy = m[1] * x + m[5] * y + m[9] * z + m[13];
    const cw = m[3] * x + m[7] * y + m[11] * z + m[15];
    if (cw <= 1e-4) return null; // behind the camera
    return { x: (cx / cw * 0.5 + 0.5) * W, y: (1 - (cy / cw * 0.5 + 0.5)) * H };
  };

  ctx.font = "12px system-ui, sans-serif";
  ctx.textBaseline = "middle";
  for (let b = 0; b + 7 < boxes.length; b += 8) {
    const ci = boxes[b], x0 = boxes[b + 1], y0 = boxes[b + 2], z0 = boxes[b + 3];
    const x1 = boxes[b + 4], y1 = boxes[b + 5], z1 = boxes[b + 6], hasAtoms = boxes[b + 7] > 0.5;
    const c = color(ci);
    const P = [0, 1, 2, 3, 4, 5, 6, 7].map((k) => proj(k & 1 ? x1 : x0, k & 2 ? y1 : y0, k & 4 ? z1 : z0));
    ctx.strokeStyle = c;
    ctx.lineWidth = 1.5;
    ctx.globalAlpha = hasAtoms ? 0.9 : 0.6;
    ctx.setLineDash(hasAtoms ? [] : [5, 4]);   // dashed = ideal part with no atoms (battery, button, LED...)
    ctx.beginPath();
    for (const [a, d] of EDGES) {
      if (P[a] && P[d]) { ctx.moveTo(P[a]!.x, P[a]!.y); ctx.lineTo(P[d]!.x, P[d]!.y); }
    }
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.globalAlpha = 1;

    // label at the top-front-left corner (corner 2 = min x, max y, min z)
    const anchor = proj((x0 + x1) / 2, y1, z0) ?? P[2];
    if (anchor && anchor.x > -50 && anchor.x < W + 50 && anchor.y > -20 && anchor.y < H + 20) {
      const text = label(ci);
      const tw = ctx.measureText(text).width + 10;
      ctx.fillStyle = "#0e1116cc";
      ctx.fillRect(anchor.x - tw / 2, anchor.y - 18, tw, 16);
      ctx.strokeStyle = c;
      ctx.lineWidth = 1;
      ctx.strokeRect(anchor.x - tw / 2, anchor.y - 18, tw, 16);
      ctx.fillStyle = c;
      ctx.textAlign = "center";
      ctx.fillText(text, anchor.x, anchor.y - 10);
    }
  }
}

/** Return the component index whose projected box is under (px,py) (CSS px), smallest on-screen box wins. */
export function pickBox(
  view: HTMLCanvasElement, cam: OrbitCamera, boxes: Float32Array, px: number, py: number,
): { index: number; min: [number, number, number]; max: [number, number, number] } | null {
  const W = view.clientWidth, H = view.clientHeight;
  const m = cam.matrices(W / Math.max(1, H)).viewProj;
  let best: { index: number; min: [number, number, number]; max: [number, number, number] } | null = null;
  let bestArea = Infinity;
  for (let b = 0; b + 7 < boxes.length; b += 8) {
    const lo: [number, number, number] = [boxes[b + 1], boxes[b + 2], boxes[b + 3]];
    const hi: [number, number, number] = [boxes[b + 4], boxes[b + 5], boxes[b + 6]];
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity, ok = true;
    for (let k = 0; k < 8 && ok; k++) {
      const x = k & 1 ? hi[0] : lo[0], y = k & 2 ? hi[1] : lo[1], z = k & 4 ? hi[2] : lo[2];
      const cw = m[3] * x + m[7] * y + m[11] * z + m[15];
      if (cw <= 1e-4) { ok = false; break; }
      const sx = ((m[0] * x + m[4] * y + m[8] * z + m[12]) / cw * 0.5 + 0.5) * W;
      const sy = (1 - ((m[1] * x + m[5] * y + m[9] * z + m[13]) / cw * 0.5 + 0.5)) * H;
      x0 = Math.min(x0, sx); x1 = Math.max(x1, sx); y0 = Math.min(y0, sy); y1 = Math.max(y1, sy);
    }
    if (!ok || px < x0 || px > x1 || py < y0 || py > y1) continue;
    const area = (x1 - x0) * (y1 - y0);
    if (area < bestArea) { bestArea = area; best = { index: boxes[b], min: lo, max: hi }; }
  }
  return best;
}
