/**
 * Boolean operations on exact outlines: split everything at every crossing, then
 * keep the pieces where the result differs from one side to the other.
 */
import { Vec, v, dist } from './vec';
import { Seg, SubPath, pointAt, tangentAt, reverse, startOf, endOf } from './segment';
import { splitAll } from './region';
import { insidePaths } from './inside';
import { chainDirected } from './clean';

export type BooleanKind = 'union' | 'subtract' | 'intersect' | 'exclude';

const RULES: Record<BooleanKind, (inside: boolean[]) => boolean> = {
  union: (i) => i.some(Boolean),
  subtract: (i) => i[0] && !i.slice(1).some(Boolean),
  intersect: (i) => i.every(Boolean),
  exclude: (i) => i.filter(Boolean).length % 2 === 1,
};

export function booleanOp(operands: SubPath[][], kind: BooleanKind): SubPath[] {
  const keep = RULES[kind];
  const result = (p: Vec) => keep(operands.map((o) => insidePaths(o, p)));
  const pieces = splitAll(operands.flatMap((o) => o.flatMap((path) => path.segs)));
  const seen: Seg[] = [];
  const edges: Seg[] = [];
  for (const g of pieces) {
    const m = pointAt(g, 0.5), a = startOf(g), b = endOf(g);
    if (seen.some((s) => dist(pointAt(s, 0.5), m) < 1e-5
      && ((dist(startOf(s), a) < 1e-5 && dist(endOf(s), b) < 1e-5) || (dist(startOf(s), b) < 1e-5 && dist(endOf(s), a) < 1e-5)))) continue;
    seen.push(g);
    const t = tangentAt(g, 0.5), eps = 2e-6;
    const one = result(v(m.x - t.y * eps, m.y + t.x * eps));
    const other = result(v(m.x + t.y * eps, m.y - t.x * eps));
    // Orient every boundary piece with the result on the same side.
    if (one !== other) edges.push(one ? g : reverse(g));
  }
  return chainDirected(edges).filter((p) => p.closed);
}
