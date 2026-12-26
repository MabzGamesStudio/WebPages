import { create } from 'zustand';
import type { Id, Viewport } from '../types';

export const DEFAULT_VIEWPORT: Viewport = { x: 0, y: 0, zoom: 1 };

/** Used until the canvas reports its real size (and in tests): a typical laptop plane. */
export const DEFAULT_CANVAS_SIZE = { w: 800, h: 600 } as const;

/**
 * Camera per graph view, so navigating into a subgraph and back restores where you were.
 * Runtime-only (the project only stores each view's `initialViewport`).
 */
interface ViewportState {
  viewports: Record<Id, Viewport>;
  /** Size of the visible canvas in CSS px, published by components/HypergraphCanvas. Camera actions (zoom to fit, preset placement) need it. */
  canvasSize: { w: number; h: number };
  get(viewId: Id, fallback?: Viewport): Viewport;
  set(viewId: Id, viewport: Viewport): void;
  setCanvasSize(size: { w: number; h: number }): void;
  reset(): void;
}

export const useViewportStore = create<ViewportState>((set, get) => ({
  viewports: {},
  canvasSize: { ...DEFAULT_CANVAS_SIZE },
  get: (viewId, fallback = DEFAULT_VIEWPORT) => get().viewports[viewId] ?? fallback,
  set: (viewId, viewport) => set((s) => ({ viewports: { ...s.viewports, [viewId]: viewport } })),
  setCanvasSize: (size) => {
    if (!(size.w > 0 && size.h > 0)) return; // a collapsed canvas (hidden tab, first layout pass) would break fitting
    const current = get().canvasSize;
    if (current.w !== size.w || current.h !== size.h) set({ canvasSize: { w: size.w, h: size.h } });
  },
  reset: () => set({ viewports: {} }),
}));
