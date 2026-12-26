/**
 * Camera over the infinite plane.
 *
 * screen = world * zoom + (x, y)
 *   - (x, y) is the screen-space (CSS px) position of the world origin.
 *   - zoom 1 = 1 world unit per CSS pixel.
 */
export interface Viewport {
  x: number;
  y: number;
  zoom: number;
}
