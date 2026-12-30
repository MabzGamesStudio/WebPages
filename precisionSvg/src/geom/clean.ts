import { dist, cross, sub, dot, len } from './vec';
import { Seg, SubPath, line, arc, startOf, endOf } from './segment';

function merged(a: Seg, b: Seg): Seg | null {
  if (a.k === 'L' && b.k === 'L') {
    const u = sub(a.b, a.a), w = sub(b.b, b.a);
    return dist(a.b, b.a) < 1e-5 && Math.abs(cross(u, w)) <= 1e-9 * len(u) * len(w) && dot(u, w) > 0 ? line(a.a, b.b) : null;
  }
  if (a.k === 'A' && b.k === 'A') {
    return dist(a.c, b.c) < 1e-6 && Math.abs(a.r - b.r) < 1e-6 && a.da * b.da > 0 && dist(endOf(a), startOf(b)) < 1e-5
      && Math.abs(a.da + b.da) <= Math.PI * 2 + 1e-7 ? arc(a.c, a.r, a.a0, a.da + b.da) : null;
  }
  return null;
}

/** Rejoin pieces that were only split for bookkeeping. */
export function simplify(path: SubPath): SubPath {
  const segs: Seg[] = [];
  for (const g of path.segs) {
    const m = segs.length ? merged(segs[segs.length - 1], g) : null;
    if (m) segs[segs.length - 1] = m;
    else segs.push(g);
  }
  if (path.closed && segs.length > 1) {
    const m = merged(segs[segs.length - 1], segs[0]);
    if (m) { segs[0] = m; segs.pop(); }
  }
  return { ...path, segs };
}

/** Follow segments head to tail without ever reversing one. */
export function chainDirected(segs: Seg[], tol = 1e-4): SubPath[] {
  const pool = [...segs];
  const out: SubPath[] = [];
  while (pool.length) {
    const run = [pool.shift()!];
    for (;;) {
      const tail = endOf(run[run.length - 1]);
      if (dist(tail, startOf(run[0])) < tol && run.length > 0) break;
      let best = -1, d = tol;
      pool.forEach((g, i) => { const x = dist(startOf(g), tail); if (x < d) { d = x; best = i; } });
      if (best < 0) break;
      run.push(...pool.splice(best, 1));
    }
    out.push({ segs: run, closed: dist(endOf(run[run.length - 1]), startOf(run[0])) < tol });
  }
  return out.map(simplify);
}
