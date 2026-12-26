import { useEffect, useRef } from 'react';
import { useElementSize } from '../hooks/useElementSize';
import { useViewportStore } from '../store/viewportStore';
import { useCanvasInput } from './useCanvasInput';
import { useCanvasRenderLoop } from './useCanvasRenderLoop';

/**
 * The main plane: a single <canvas> that fills its container. React owns the element and its
 * size; ALL drawing and pointer handling happens imperatively in the hooks below, so panning,
 * zooming and animation never trigger React renders.
 */
export function HypergraphCanvas() {
  const containerRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const cursorWorldRef = useRef<{ x: number; y: number } | null>(null);
  const size = useElementSize(containerRef);

  // Camera actions (zoom to fit, placing presets) read the plane size from the store.
  useEffect(() => {
    useViewportStore.getState().setCanvasSize(size);
  }, [size]);

  useCanvasRenderLoop(canvasRef, size, cursorWorldRef);
  useCanvasInput(canvasRef, cursorWorldRef);

  return (
    <div ref={containerRef} className="hg-canvas">
      <canvas ref={canvasRef} className="hg-canvas__surface" tabIndex={-1} style={{ width: size.w, height: size.h }} />
    </div>
  );
}
