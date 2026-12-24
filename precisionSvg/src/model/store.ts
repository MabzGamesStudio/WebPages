import { useSyncExternalStore } from 'react';
import type { Doc, Paint, Shape, Stroke } from './types';
import { defaultStroke } from './shapes';
import type { Vec } from '../geom/vec';

export type Tool =
  | 'select' | 'pan' | 'line' | 'polyline' | 'xline' | 'circle' | 'circle3' | 'arc' | 'arc3' | 'ellipse' | 'rect'
  | 'polygon' | 'star' | 'bezier' | 'function' | 'text' | 'fill' | 'trim' | 'fillet' | 'measure';

export interface Settings {
  gridVisible: boolean; gridSize: number; gridMajor: number; gridSnap: boolean;
  objectSnap: boolean; snaps: { end: boolean; mid: boolean; center: boolean; quad: boolean; intersection: boolean; tangent: boolean; perpendicular: boolean; nearest: boolean };
  angleStep: number; precision: number; rulers: boolean; outline: boolean;
  sides: number; filletRadius: number;
}

export interface View { x: number; y: number; zoom: number }

export interface State {
  doc: Doc;
  past: Doc[];
  future: Doc[];
  selection: string[];
  tool: Tool;
  view: View;
  settings: Settings;
  style: { fills: Paint[]; stroke: Stroke; construction: boolean };
  cursor: Vec | null;
  message: string;
}

const AUTOSAVE_KEY = 'precision-svg:autosave';

export const emptyDoc = (): Doc => ({
  artboard: { width: 512, height: 512, background: '#ffffff', transparent: false },
  shapes: [],
});

export function isDoc(x: unknown): x is Doc {
  const d = x as Doc;
  return !!d && typeof d.artboard?.width === 'number' && typeof d.artboard?.height === 'number' && Array.isArray(d.shapes)
    && d.shapes.every((s) => s && typeof s.id === 'string' && typeof s.type === 'string' && Array.isArray(s.fills) && !!s.stroke);
}

function load(): Doc {
  try {
    const raw = JSON.parse(localStorage.getItem(AUTOSAVE_KEY) ?? 'null');
    if (isDoc(raw)) return raw;
  } catch { /* storage may be unavailable */ }
  return emptyDoc();
}

let state: State = {
  doc: load(),
  past: [],
  future: [],
  selection: [],
  tool: 'select',
  view: { x: 0, y: 0, zoom: 1 },
  settings: {
    gridVisible: true, gridSize: 16, gridMajor: 4, gridSnap: true, objectSnap: true,
    snaps: { end: true, mid: true, center: true, quad: true, intersection: true, tangent: true, perpendicular: true, nearest: true },
    angleStep: 15, precision: 3, rulers: true, outline: false, sides: 6, filletRadius: 20,
  },
  style: { fills: [], stroke: defaultStroke(), construction: false },
  cursor: null,
  message: '',
};

const listeners = new Set<() => void>();
let saveTimer: ReturnType<typeof setTimeout> | undefined;

export const get = () => state;
export const subscribe = (l: () => void) => { listeners.add(l); return () => { listeners.delete(l); }; };

export function set(patch: Partial<State>) {
  const docChanged = patch.doc && patch.doc !== state.doc;
  state = { ...state, ...patch };
  if (docChanged) {
    clearTimeout(saveTimer);
    saveTimer = setTimeout(() => {
      try { localStorage.setItem(AUTOSAVE_KEY, JSON.stringify(state.doc)); } catch { /* quota or blocked */ }
    }, 300);
  }
  listeners.forEach((l) => l());
}

export function useStore<T>(select: (s: State) => T): T {
  return useSyncExternalStore(
    subscribe,
    () => select(state),
  );
}

const LIMIT = 300;
let gesture: Doc | null = null;

/** One undoable change. */
export function commit(doc: Doc, extra: Partial<State> = {}) {
  if (doc === state.doc) return;
  set({ ...extra, doc, past: [...state.past.slice(-LIMIT), state.doc], future: [] });
}

/** Live drag updates that collapse into a single undo step. */
export const beginGesture = () => { gesture = state.doc; };
export const preview = (doc: Doc) => set({ doc });
export function endGesture() {
  if (gesture && gesture !== state.doc) set({ past: [...state.past.slice(-LIMIT), gesture], future: [] });
  gesture = null;
}
export function cancelGesture() {
  if (gesture) set({ doc: gesture });
  gesture = null;
}

export function undo() {
  const prev = state.past[state.past.length - 1];
  if (!prev) return;
  set({ doc: prev, past: state.past.slice(0, -1), future: [state.doc, ...state.future], selection: state.selection.filter((id) => prev.shapes.some((s) => s.id === id)) });
}
export function redo() {
  const next = state.future[0];
  if (!next) return;
  set({ doc: next, past: [...state.past, state.doc], future: state.future.slice(1) });
}

export const selected = (s: State = state): Shape[] => s.doc.shapes.filter((x) => s.selection.includes(x.id));

export const addShapes = (shapes: Shape[], select = true) =>
  commit({ ...state.doc, shapes: [...state.doc.shapes, ...shapes] }, select ? { selection: shapes.map((s) => s.id) } : {});

export const updateShapes = (ids: string[], fn: (s: Shape) => Shape) =>
  commit({ ...state.doc, shapes: state.doc.shapes.map((s) => (ids.includes(s.id) ? fn(s) : s)) });

/** Replace shapes in place so stacking order is preserved. */
export function replaceShapes(remove: string[], insert: Shape[], selection = insert.map((s) => s.id)) {
  const at = state.doc.shapes.findIndex((s) => remove.includes(s.id));
  const rest = state.doc.shapes.filter((s) => !remove.includes(s.id));
  rest.splice(at < 0 ? rest.length : at, 0, ...insert);
  commit({ ...state.doc, shapes: rest }, { selection });
}

export const notify = (message: string) => set({ message });
