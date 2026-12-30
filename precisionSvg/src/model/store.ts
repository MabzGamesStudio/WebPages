import { useSyncExternalStore } from 'react';
import type { Doc, Paint, Shape, Stroke } from './types';
import { defaultStroke } from './shapes';
import { syncFills, relink, isLinked } from './fills';
import { enforceShape, getPath, setPath, hasLocks } from './locks';
import type { Vec } from '../geom/vec';

export type Tool =
  | 'select' | 'pan' | 'line' | 'polyline' | 'xline' | 'circle' | 'circle3' | 'arc' | 'arc3' | 'ellipse' | 'rect'
  | 'polygon' | 'star' | 'bezier' | 'function' | 'text' | 'fill' | 'trim' | 'extend' | 'fillet' | 'measure';

export interface Settings {
  gridVisible: boolean; gridSize: number; gridMajor: number; gridSnap: boolean;
  objectSnap: boolean; snaps: { end: boolean; mid: boolean; center: boolean; quad: boolean; intersection: boolean; tangent: boolean; perpendicular: boolean; nearest: boolean };
  angleStep: number; precision: number; rulers: boolean; outline: boolean;
  sides: number; filletRadius: number;
  arrange: { offset: number; join: 'round' | 'miter'; dx: number; dy: number; angle: number; factor: number; strokes: boolean; count: number; sweep: number; pivot: { x: number; y: number } | null };
  /** Locked settings, as paths into the state such as "settings.gridSize". */
  locked: string[];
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
const PREFS_KEY = 'precision-svg:prefs';

function prefs(): { settings?: Partial<Settings>; style?: State['style'] } {
  try { return JSON.parse(localStorage.getItem(PREFS_KEY) ?? '{}') ?? {}; } catch { return {}; }
}
const saved = prefs();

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
    arrange: { offset: 12, join: 'round', dx: 32, dy: 0, angle: 45, factor: 1.5, strokes: true, count: 6, sweep: 360, pivot: null },
    locked: [],
    ...saved.settings,
    ...(saved.settings?.arrange && { arrange: { ...{ offset: 12, join: 'round' as const }, ...saved.settings.arrange } }),
  },
  style: saved.style ?? { fills: [], stroke: defaultStroke(), construction: false },
  cursor: null,
  message: '',
};

const listeners = new Set<() => void>();
let saveTimer: ReturnType<typeof setTimeout> | undefined;

export const get = () => state;
export const subscribe = (l: () => void) => { listeners.add(l); return () => { listeners.delete(l); }; };

/** Put locked settings back after a change. */
function holdSettings(next: State): State {
  let held = next;
  for (const key of state.settings.locked) {
    if (!next.settings.locked.includes(key)) continue;
    const before = getPath(state, key);
    if (JSON.stringify(getPath(held, key)) !== JSON.stringify(before)) {
      held = { ...setPath(held, key, before), message: 'That setting is locked.' };
    }
  }
  return held;
}

export function set(patch: Partial<State>) {
  const docChanged = patch.doc && patch.doc !== state.doc;
  const prefsChanged = patch.settings || patch.style;
  state = holdSettings({ ...state, ...patch });
  if (docChanged) {
    clearTimeout(saveTimer);
    saveTimer = setTimeout(() => {
      try { localStorage.setItem(AUTOSAVE_KEY, JSON.stringify(state.doc)); } catch { /* quota or blocked */ }
    }, 300);
  }
  if (prefsChanged) {
    try { localStorage.setItem(PREFS_KEY, JSON.stringify({ settings: state.settings, style: state.style })); } catch { /* quota or blocked */ }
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

/** Re-impose document and field locks on an edit of the current document. */
function guard(prev: Doc, next: Doc): Doc {
  let doc = next, refused = false;
  for (const key of prev.locks ?? []) {
    if (next.locks?.includes(key) && getPath(doc, key) !== getPath(prev, key)) {
      doc = setPath(doc, key, getPath(prev, key));
      refused = true;
    }
  }
  if (doc.shapes !== prev.shapes) {
    const before = new Map(prev.shapes.map((s) => [s.id, s]));
    let altered = false;
    const shapes = doc.shapes.map((s) => {
      const old = before.get(s.id);
      if (!old) return s;
      let held = enforceShape(old, s);
      // Restoring the locks may undo the whole edit: treat that as refused.
      if (held !== old && held !== s && JSON.stringify(held) === JSON.stringify(old)) held = old;
      if (held !== s) altered = true;
      if (held === old && s !== old) refused = true;
      return held;
    });
    if (altered) doc = { ...doc, shapes };
  }
  if (refused) {
    if (state.message !== LOCKED) state = { ...state, message: LOCKED };
    // Nothing at all got through: keep the previous document so no empty undo step appears.
    const untouched = doc.shapes.length === prev.shapes.length && doc.shapes.every((s, i) => s === prev.shapes[i])
      && JSON.stringify(doc.artboard) === JSON.stringify(prev.artboard) && doc.locks === prev.locks;
    if (untouched) return prev;
  }
  return doc;
}
const LOCKED = 'A locked value prevents that change.';

/** Locks first, then let linked fills follow whatever moved. */
function follow(base: Doc, next: Doc): Doc {
  const doc = syncFills(base, state.doc, guard(base, next));
  if (doc.shapes.some((s) => isLinked(s) && !s.paths.length)) state = { ...state, message: 'A linked fill has no enclosed area right now.' };
  return doc;
}

/** One undoable change. During a gesture (drag or scrub) it only previews. */
export function commit(next: Doc, extra: Partial<State> = {}, force = false) {
  if (next === state.doc) return;
  const doc = force ? next : follow(gesture ?? state.doc, next);
  if (doc === state.doc) return set(extra);
  if (gesture) set({ ...extra, doc });
  else set({ ...extra, doc, past: [...state.past.slice(-LIMIT), state.doc], future: [] });
}

/** Live drag updates that collapse into a single undo step. */
export const beginGesture = () => { gesture = state.doc; };
export const preview = (next: Doc) => set({ doc: follow(gesture ?? state.doc, next) });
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

/**
 * Replace shapes in place so stacking order is preserved. All-or-nothing: refused
 * when it would discard or alter a locked value.
 */
export function replaceShapes(remove: string[], insert: Shape[], selection = insert.map((s) => s.id)): boolean {
  for (const old of state.doc.shapes.filter((s) => remove.includes(s.id) && hasLocks(s))) {
    const kept = insert.find((s) => s.id === old.id);
    if (!kept || enforceShape(old, kept) !== kept) {
      set({ message: `"${old.name}" has locked values. Unlock them first.` });
      return false;
    }
  }
  const at = state.doc.shapes.findIndex((s) => remove.includes(s.id));
  const rest = relink(state.doc.shapes.filter((s) => !remove.includes(s.id)), remove, insert.filter((s) => !state.doc.shapes.includes(s)));
  rest.splice(at < 0 ? rest.length : at, 0, ...insert);
  commit({ ...state.doc, shapes: rest }, { selection });
  return true;
}

export const notify = (message: string) => set({ message });
