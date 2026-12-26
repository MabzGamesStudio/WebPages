import { beforeEach, describe, expect, it, vi } from 'vitest';
import { resetStores } from './testing/storeHarness';
import { DEFAULT_CANVAS_SIZE, DEFAULT_VIEWPORT, useViewportStore } from './viewportStore';

beforeEach(resetStores);

describe('viewportStore defaults', () => {
  it('a camera nobody has moved sits at the origin at 100%', () => {
    expect(DEFAULT_VIEWPORT).toEqual({ x: 0, y: 0, zoom: 1 });
    expect(useViewportStore.getState().get('never-seen')).toEqual({ x: 0, y: 0, zoom: 1 });
  });

  it('a freshly started store has the default canvas size and no cameras (not what resetStores sets)', async () => {
    vi.resetModules();
    const fresh = await import('./viewportStore');
    expect(fresh.useViewportStore.getState().canvasSize).toEqual({ w: 800, h: 600 });
    expect(fresh.useViewportStore.getState().canvasSize).not.toBe(fresh.DEFAULT_CANVAS_SIZE); // a copy: setting a size never edits the constant
    expect(fresh.useViewportStore.getState().viewports).toEqual({});
  });
});

describe('viewportStore', () => {
  it('remembers a camera per view and falls back for a view it has not seen', () => {
    const store = useViewportStore.getState();
    store.set('a', { x: 5, y: 6, zoom: 2 });
    expect(useViewportStore.getState().get('a')).toEqual({ x: 5, y: 6, zoom: 2 });
    expect(useViewportStore.getState().get('b')).toEqual(DEFAULT_VIEWPORT);
    expect(useViewportStore.getState().get('b', { x: 1, y: 1, zoom: 3 })).toEqual({ x: 1, y: 1, zoom: 3 });
    useViewportStore.getState().reset();
    expect(useViewportStore.getState().get('a')).toEqual(DEFAULT_VIEWPORT);
  });

  it('starts with a default canvas size until the canvas reports one', () => {
    expect(useViewportStore.getState().canvasSize).toEqual(DEFAULT_CANVAS_SIZE);
    expect(DEFAULT_CANVAS_SIZE).toEqual({ w: 800, h: 600 });
  });

  it('takes the size the canvas reports and copies it', () => {
    const size = { w: 1200, h: 700 };
    useViewportStore.getState().setCanvasSize(size);
    expect(useViewportStore.getState().canvasSize).toEqual({ w: 1200, h: 700 });
    expect(useViewportStore.getState().canvasSize).not.toBe(size);
  });

  it('ignores a collapsed size (hidden panel, first layout pass)', () => {
    useViewportStore.getState().setCanvasSize({ w: 0, h: 500 });
    useViewportStore.getState().setCanvasSize({ w: 500, h: 0 });
    useViewportStore.getState().setCanvasSize({ w: -1, h: -1 });
    useViewportStore.getState().setCanvasSize({ w: Number.NaN, h: 10 });
    expect(useViewportStore.getState().canvasSize).toEqual(DEFAULT_CANVAS_SIZE);
  });

  it('accepts any positive size, however small', () => {
    useViewportStore.getState().setCanvasSize({ w: 0.5, h: 0.25 });
    expect(useViewportStore.getState().canvasSize).toEqual({ w: 0.5, h: 0.25 });
    useViewportStore.getState().setCanvasSize({ w: 1, h: 0.25 });
    expect(useViewportStore.getState().canvasSize).toEqual({ w: 1, h: 0.25 });
    useViewportStore.getState().setCanvasSize({ w: 0.5, h: 1 });
    expect(useViewportStore.getState().canvasSize).toEqual({ w: 0.5, h: 1 });
  });

  it('does not notify subscribers when the size did not change', () => {
    let calls = 0;
    useViewportStore.getState().setCanvasSize({ w: 900, h: 400 });
    const stop = useViewportStore.subscribe(() => (calls += 1));
    useViewportStore.getState().setCanvasSize({ w: 900, h: 400 });
    expect(calls).toBe(0);
    useViewportStore.getState().setCanvasSize({ w: 901, h: 400 });
    expect(calls).toBe(1);
    stop();
  });
});
