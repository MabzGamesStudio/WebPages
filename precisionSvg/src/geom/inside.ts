/** Point containment on exact curves (no flattening). */
import { Vec, sub, cross, dot, TAU } from './vec';
import { Seg, SubPath, bbox, slice, startOf, endOf } from './segment';

/** Angle swept around p. Away from a piece's box it equals the angle between its ends. */
function swept(g: Seg, p: Vec, depth: number): number {
  const b = bbox(g);
  if (depth > 40 || p.x < b.x0 - 1e-12 || p.x > b.x1 + 1e-12 || p.y < b.y0 - 1e-12 || p.y > b.y1 + 1e-12) {
    const a = sub(startOf(g), p), c = sub(endOf(g), p);
    return Math.atan2(cross(a, c), dot(a, c));
  }
  return swept(slice(g, 0, 0.5), p, depth + 1) + swept(slice(g, 0.5, 1), p, depth + 1);
}

/** Even-odd across subpaths. */
export function insidePaths(paths: SubPath[], p: Vec): boolean {
  let inside = false;
  for (const path of paths) {
    const turns = Math.round(path.segs.reduce((a, g) => a + swept(g, p, 0), 0) / TAU);
    if (Math.abs(turns) % 2 === 1) inside = !inside;
  }
  return inside;
}
