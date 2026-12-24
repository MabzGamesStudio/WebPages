/** Commands shared by buttons and keyboard shortcuts. */
import { v, rad, Vec } from '../geom/vec';
import { unionBox, Box } from '../geom/segment';
import { Matrix, translation, rotation, scaling, mirror } from '../geom/matrix';
import type { Shape } from '../model/types';
import { shapeBox, transformShape, scaledStroke, uid } from '../model/shapes';
import { explode, join } from '../model/ops';
import * as store from '../model/store';

let clipboard: Shape[] = [];
const editable = () => store.selected().filter((s) => !s.locked);
const ids = () => editable().map((s) => s.id);
const copyOf = (s: Shape, m: Matrix): Shape => ({ ...transformShape(structuredClone(s), m), id: uid() });

export const selectionBox = (shapes = store.selected()) => unionBox(shapes.map(shapeBox).filter((b): b is Box => !!b));
export const boxCenter = (b: Box) => v((b.x0 + b.x1) / 2, (b.y0 + b.y1) / 2);

export function transform(m: Matrix, asCopy = false, scaleStroke = false) {
  const list = editable();
  if (!list.length) return;
  const run = (s: Shape) => (scaleStroke ? scaledStroke(transformShape(s, m), m) : transformShape(s, m));
  if (asCopy) store.addShapes(list.map((s) => ({ ...run(s), id: uid() })));
  else store.updateShapes(ids(), run);
}

export const move = (dx: number, dy: number, copy = false) => transform(translation(dx, dy), copy);
export const rotateBy = (degrees: number, c: Vec, copy = false) => transform(rotation(rad(degrees), c), copy);
export const scaleBy = (k: number, c: Vec, strokes: boolean) => transform(scaling(k, k, c), false, strokes);
export const flip = (axis: 'h' | 'v', c: Vec, copy = false) => transform(mirror(c, axis === 'h' ? Math.PI / 2 : 0), copy);

export function remove() {
  const gone = ids();
  if (!gone.length) return;
  const { doc } = store.get();
  store.commit({ ...doc, shapes: doc.shapes.filter((s) => !gone.includes(s.id)) }, { selection: [] });
}
export const copy = () => { clipboard = structuredClone(store.selected()); };
export const cut = () => { copy(); remove(); };
export const paste = (offset = store.get().settings.gridSize) => {
  if (clipboard.length) store.addShapes(clipboard.map((s) => copyOf(s, translation(offset, offset))));
};
export const duplicate = () => {
  const g = store.get().settings.gridSize;
  if (store.selected().length) store.addShapes(store.selected().map((s) => copyOf(s, translation(g, g))));
};
export const selectAll = () => store.set({ selection: store.get().doc.shapes.filter((s) => s.visible && !s.locked).map((s) => s.id) });

export function reorder(dir: 'front' | 'back' | 'up' | 'down') {
  const { doc, selection } = store.get();
  if (!selection.length) return;
  let shapes = [...doc.shapes];
  const on = (s: Shape) => selection.includes(s.id);
  if (dir === 'front') shapes = [...shapes.filter((s) => !on(s)), ...shapes.filter(on)];
  else if (dir === 'back') shapes = [...shapes.filter(on), ...shapes.filter((s) => !on(s))];
  else {
    const step = dir === 'up' ? 1 : -1;
    const order = dir === 'up' ? [...shapes.keys()].reverse() : [...shapes.keys()];
    for (const i of order) {
      const j = i + step;
      if (on(shapes[i]) && shapes[j] && !on(shapes[j])) [shapes[i], shapes[j]] = [shapes[j], shapes[i]];
    }
  }
  store.commit({ ...doc, shapes });
}

export type Align = 'left' | 'centerX' | 'right' | 'top' | 'centerY' | 'bottom';
export function align(how: Align) {
  const list = editable();
  const { width, height } = store.get().doc.artboard;
  // One object aligns to the artboard; several align to each other.
  const target = list.length > 1 ? selectionBox(list) : { x0: 0, y0: 0, x1: width, y1: height };
  if (!target) return;
  store.updateShapes(ids(), (s) => {
    const b = shapeBox(s);
    if (!b) return s;
    const dx = how === 'left' ? target.x0 - b.x0 : how === 'right' ? target.x1 - b.x1 : how === 'centerX' ? boxCenter(target).x - boxCenter(b).x : 0;
    const dy = how === 'top' ? target.y0 - b.y0 : how === 'bottom' ? target.y1 - b.y1 : how === 'centerY' ? boxCenter(target).y - boxCenter(b).y : 0;
    return transformShape(s, translation(dx, dy));
  });
}

export function distribute(axis: 'x' | 'y') {
  const list = editable();
  if (list.length < 3) return store.notify('Select at least three objects to distribute.');
  const items = list.map((s) => ({ s, c: boxCenter(shapeBox(s)!) })).sort((a, b) => a.c[axis] - b.c[axis]);
  const first = items[0].c[axis], step = (items[items.length - 1].c[axis] - first) / (items.length - 1);
  const moves = new Map(items.map((it, i) => [it.s.id, first + i * step - it.c[axis]]));
  store.updateShapes(ids(), (s) => transformShape(s, translation(axis === 'x' ? moves.get(s.id)! : 0, axis === 'y' ? moves.get(s.id)! : 0)));
}

export function joinSelected() {
  const made = join(editable());
  if (!made) return store.notify('Select two or more curves to join.');
  store.replaceShapes(ids(), [made]);
}
export function explodeSelected() {
  const list = editable().filter((s) => s.type !== 'text');
  if (!list.length) return;
  store.replaceShapes(list.map((s) => s.id), list.flatMap(explode));
}
