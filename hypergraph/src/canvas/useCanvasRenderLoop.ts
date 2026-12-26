import { useEffect, useRef, type RefObject } from 'react';
import { animationEngine } from '../store/engines';
import { useInteractionStore } from '../store/interactionStore';
import { useNavigationStore } from '../store/navigationStore';
import { useProjectStore } from '../store/projectStore';
import { subscribeRenderRequests } from '../store/renderRequest';
import { useRuntimeStore } from '../store/runtimeStore';
import { useSelectionStore } from '../store/selectionStore';
import { useUiStore } from '../store/uiStore';
import { useViewportStore } from '../store/viewportStore';
import { buildScene } from './buildScene';
import { renderScene } from './renderer/renderScene';

/**
 * Draws the canvas ON DEMAND: a frame is scheduled when something it shows may have changed
 * (any store the scene is built from, a `requestRender()`, a new size) and, while animations are
 * playing, on every following frame. A still picture costs nothing.
 *
 * The canvas backing store is kept at `size * devicePixelRatio`; it is resized at draw time, so a
 * change of the browser zoom (which changes the ratio) is picked up by the next frame too.
 */
export function useCanvasRenderLoop(
  canvasRef: RefObject<HTMLCanvasElement | null>,
  size: { w: number; h: number },
  cursorWorldRef: RefObject<{ x: number; y: number } | null>,
): void {
  const sizeRef = useRef(size);
  sizeRef.current = size;
  const scheduleRef = useRef<() => void>(() => undefined);

  useEffect(() => {
    let frame = 0;

    const draw = (): void => {
      const canvas = canvasRef.current;
      const { w, h } = sizeRef.current;
      if (!canvas || w === 0 || h === 0) return;
      const dpr = window.devicePixelRatio || 1;
      const pixelW = Math.floor(w * dpr);
      const pixelH = Math.floor(h * dpr);
      if (canvas.width !== pixelW) canvas.width = pixelW;
      if (canvas.height !== pixelH) canvas.height = pixelH;
      const ctx = canvas.getContext('2d');
      if (!ctx) return;
      const scene = buildScene({ w, h }, dpr, cursorWorldRef.current);
      if (scene) renderScene(ctx, scene);
    };

    const onFrame = (): void => {
      frame = 0;
      try {
        draw();
      } finally {
        // keep going while anything is playing (the frame that sees the last one finish is drawn first)
        if (animationEngine.isAnimating()) schedule();
      }
    };

    const schedule = (): void => {
      if (frame === 0) frame = requestAnimationFrame(onFrame);
    };
    scheduleRef.current = schedule;

    const stops = [
      useProjectStore.subscribe(schedule),
      useRuntimeStore.subscribe(schedule),
      useSelectionStore.subscribe(schedule),
      useInteractionStore.subscribe(schedule),
      useViewportStore.subscribe(schedule),
      useNavigationStore.subscribe(schedule),
      useUiStore.subscribe(schedule),
      subscribeRenderRequests(schedule),
    ];
    schedule();

    return () => {
      for (const stop of stops) stop();
      if (frame !== 0) cancelAnimationFrame(frame);
      scheduleRef.current = () => undefined;
    };
  }, [canvasRef, cursorWorldRef]);

  // resizing the backing store clears it: draw again
  useEffect(() => {
    scheduleRef.current();
  }, [size.w, size.h]);
}
