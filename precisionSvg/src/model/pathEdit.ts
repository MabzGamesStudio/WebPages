import { Vec, sub, add, dist, polar } from '../geom/vec';
import { Seg, SubPath, startOf, endOf, line, cubic, arcThrough } from '../geom/segment';

/** Replace one segment; neighbours that shared a moved endpoint follow it. */
export function setSegment(paths: SubPath[], i: number, j: number, next: Seg): SubPath[] {
  return paths.map((path, a) => {
    if (a !== i) return path;
    const old = path.segs[j], segs = [...path.segs];
    segs[j] = next;
    const n = segs.length;
    const follow = (k: number, end: 'start' | 'end', from: Vec, to: Vec) => {
      if (k === j || dist(from, to) < 1e-12) return;
      const g = segs[k], at = end === 'start' ? startOf(g) : endOf(g);
      if (dist(at, from) > 1e-6) return;
      const d = sub(to, from);
      if (g.k === 'L') segs[k] = end === 'start' ? line(to, g.b) : line(g.a, to);
      else if (g.k === 'C') segs[k] = end === 'start' ? cubic(to, add(g.p1, d), g.p2, g.p3) : cubic(g.p0, g.p1, add(g.p2, d), to);
      else segs[k] = arcThrough(end === 'start' ? to : startOf(g), polar(g.c, g.r, g.a0 + g.da / 2), end === 'start' ? endOf(g) : to) ?? g;
    };
    if (j > 0 || path.closed) follow((j - 1 + n) % n, 'end', startOf(old), startOf(next));
    if (j < n - 1 || path.closed) follow((j + 1) % n, 'start', endOf(old), endOf(next));
    return { ...path, segs };
  });
}
