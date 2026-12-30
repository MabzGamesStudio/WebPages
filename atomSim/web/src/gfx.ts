// Common interface implemented by the WebGPU renderer and the WebGL2 fallback, plus the picker.

import type { OrbitCamera } from "./camera";
import { Renderer } from "./renderer";
import { GLRenderer } from "./renderGL";

export interface Gfx {
  readonly backend: string;
  atomScale: number;
  carrierSize: number;
  init(): Promise<void>;
  setAtoms(atoms: Uint8Array, count: number, elementTable: Float32Array): void;
  setElements(table: Float32Array): void;
  setCarriers(data: Float32Array, count: number): void;
  render(cam: OrbitCamera, tick: number, layerMask: number, elementMask: number, timeS: number): void;
}

/**
 * Prefer WebGPU; fall back to WebGL2. The canvas context type is locked in by the first
 * getContext() call, and Renderer.init() only calls it after the adapter and device were
 * obtained, so a WebGPU failure leaves the canvas free for WebGL2.
 */
export async function createGfx(canvas: HTMLCanvasElement): Promise<Gfx> {
  if (navigator.gpu) {
    try {
      const r = new Renderer(canvas);
      await r.init();
      return r;
    } catch (e) {
      console.warn("WebGPU unavailable, falling back to WebGL2:", e);
    }
  }
  const g = new GLRenderer(canvas);
  await g.init();
  return g;
}
