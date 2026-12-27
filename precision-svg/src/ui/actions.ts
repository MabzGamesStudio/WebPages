/** Commands shared by buttons and keyboard shortcuts. */
import { v, rad, lerp, Vec } from '../geom/vec';
import { unionBox, Box, Seg, cubic, ellipseCubics } from '../geom/segment';
import { Matrix, translation, rotation, scaling, mirror } from '../geom/matrix';
import type { Shape } from '../model/types';
import { shapeBox, transformShape, scaledStroke, toPaths, createShape, toPathShape } from '../model/shapes';
import { cloneShapes } from '../model/fills';
import { booleanOp, BooleanKind } from '../geom/boolean';
import { offsetPaths, OffsetJoin } from '../geom/offset';
import { explode, join } from '../model/ops';
import * as store from '../model/store';

let clipboard: Shape[] = [];
const editable = () => store.selected().filter((s) => !s.locked);
const ids = () => editable().map((s) => s.id);

export const selectionBox = (shapes = store.selected()) => unionBox(shapes.map(shapeBox).filter((b): b is Box => !!b));
export const boxCenter = (b: Box) => v((b.x0 + b.x1) / 2, (b.y0 + b.y1) / 2);

export function transform(m: Matrix, asCopy = false, scaleStroke = false) {
  const list = editable();
  if (!list.length) return;
  const run = (s: Shape) => (scaleStroke ? scaledStroke(transformShape(s, m), m) : transformShape(s, m));
  if (asCopy) store.addShapes(cloneShapes(list, run));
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
  if (clipboard.length) store.addShapes(cloneShapes(clipboard, (s) => transformShape(s, translation(offset, offset))));
};
export const duplicate = () => {
  const g = store.get().settings.gridSize;
  if (store.selected().length) store.addShapes(cloneShapes(store.selected(), (s) => transformShape(s, translation(g, g))));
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

const isClosed = (s: Shape) => s.type !== 'text' && s.type !== 'xline' && toPaths(s).length > 0 && toPaths(s).every((p) => p.closed);

/** Combine closed shapes. Subtract takes everything away from the lowest one in the stack. */
export function boolean(kind: BooleanKind) {
  const list = editable();
  const usable = list.filter(isClosed);
  if (usable.length < 2 || usable.length !== list.length) return store.notify('Select two or more closed shapes (join open curves first; outline text first).');
  const paths = booleanOp(usable.map(toPaths), kind);
  if (!paths.length) return store.notify('That leaves nothing, so the shapes were kept.');
  const base = usable[0];
  const made = createShape({ type: 'path', paths }, { fills: base.fills, stroke: base.stroke, construction: base.construction });
  made.name = kind[0].toUpperCase() + kind.slice(1);
  made.opacity = base.opacity;
  if (store.replaceShapes(usable.map((s) => s.id), [made])) store.notify(`${made.name} done.`);
}

function offsetOne(s: Shape, d: number, join: OffsetJoin): Shape | null {
  const keep = { fills: s.type === 'line' || s.type === 'arc' ? [] : s.fills, stroke: s.stroke, construction: s.construction };
  // Keep the exact parametric type wherever the offset is still that type.
  if (s.type === 'circle') return s.r + d > 0 ? createShape({ type: 'circle', c: s.c, r: s.r + d }, keep) : null;
  if (s.type === 'arc') return s.r + d > 0 ? createShape({ type: 'arc', c: s.c, r: s.r + d, start: s.start, sweep: s.sweep }, keep) : null;
  if (s.type === 'line') {
    const l = Math.hypot(s.p2.x - s.p1.x, s.p2.y - s.p1.y);
    if (!l) return null;
    const n = v((-(s.p2.y - s.p1.y) / l) * d, ((s.p2.x - s.p1.x) / l) * d);
    return createShape({ type: 'line', p1: v(s.p1.x + n.x, s.p1.y + n.y), p2: v(s.p2.x + n.x, s.p2.y + n.y) }, keep);
  }
  if (s.type === 'xline') {
    const a = rad(s.angle);
    return createShape({ type: 'xline', p: v(s.p.x - Math.sin(a) * d, s.p.y + Math.cos(a) * d), angle: s.angle }, keep);
  }
  if (s.type === 'rect' && (join === 'miter' || s.radius > 0) && s.w + 2 * d > 0 && s.h + 2 * d > 0) {
    return createShape({ type: 'rect', c: s.c, w: s.w + 2 * d, h: s.h + 2 * d, radius: s.radius > 0 ? Math.max(0, s.radius + d) : 0, rotation: s.rotation }, keep);
  }
  if (s.type === 'text') return null;
  const paths = offsetPaths(toPaths(s), d, join);
  return paths.length ? createShape({ type: 'path', paths }, keep) : null;
}

/** Add offset copies of the selection. */
export function offset(distance: number, join: OffsetJoin) {
  const made = store.selected().map((s) => {
    const out = offsetOne(s, distance, join);
    if (out) { out.name = `Offset ${s.name}`; out.opacity = s.opacity; }
    return out;
  }).filter((s): s is Shape => !!s);
  if (!made.length) return store.notify('Nothing to offset: the distance collapses the shape, or it is text.');
  store.addShapes(made);
  store.notify('Offset copy added.');
}

/** Turn every edge into a cubic so it gains draggable handles. */
export function toBezier() {
  const curve = (g: Seg): Seg[] => (g.k === 'C' ? [g]
    : g.k === 'A' ? ellipseCubics(g.c, g.r, g.r, 0, g.a0, g.da)
      : [cubic(g.a, lerp(g.a, g.b, 1 / 3), lerp(g.a, g.b, 2 / 3), g.b)]);
  const list = editable().filter((s) => s.type !== 'text' && s.type !== 'xline');
  if (!list.length) return;
  const made = list.map((s) => {
    const path = toPathShape(s) as Extract<Shape, { type: 'path' }>;
    return { ...path, paths: path.paths.map((p) => ({ ...p, segs: p.segs.flatMap(curve) })) };
  });
  store.replaceShapes(list.map((s) => s.id), made);
}
