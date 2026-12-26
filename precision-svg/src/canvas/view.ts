import * as store from '../model/store';
import { shapeBox } from '../model/shapes';
import { unionBox, Box } from '../geom/segment';

/** Current canvas size in CSS pixels, maintained by CanvasView. */
export const size = { w: 800, h: 600 };

export function fitBox(b: Box, pad = 40) {
  const w = Math.max(b.x1 - b.x0, 1e-6), h = Math.max(b.y1 - b.y0, 1e-6);
  const zoom = Math.max(0.02, Math.min(2000, Math.min((size.w - pad * 2) / w, (size.h - pad * 2) / h)));
  store.set({ view: { zoom, x: size.w / 2 - ((b.x0 + b.x1) / 2) * zoom, y: size.h / 2 - ((b.y0 + b.y1) / 2) * zoom } });
}

export function fitView() {
  const { width, height } = store.get().doc.artboard;
  fitBox({ x0: 0, y0: 0, x1: width, y1: height });
}

export function fitSelection() {
  const s = store.get();
  const box = unionBox(store.selected(s).map(shapeBox).filter((b): b is Box => !!b));
  if (box) fitBox(box, 60);
  else fitView();
}

export function zoomBy(factor: number) {
  const { view } = store.get();
  const zoom = Math.max(0.02, Math.min(2000, view.zoom * factor));
  const k = zoom / view.zoom;
  store.set({ view: { zoom, x: size.w / 2 - (size.w / 2 - view.x) * k, y: size.h / 2 - (size.h / 2 - view.y) * k } });
}
