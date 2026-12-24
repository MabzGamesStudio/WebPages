/**
 * Region fill ("paint bucket") on exact geometry: split every curve at every
 * intersection, then walk the planar graph to find the face around a point.
 * Lines stay lines and arcs stay arcs in the result.
 */
import { Vec, dist, wrap, sub, cross } from './vec';
import { Seg, SubPath, startOf, endOf, reverse, splitAt, pointAt, tangentAt, bbox, derivative } from './segment';
import { intersect } from './intersect';

const NODE_TOL = 1e-5;

export function splitAll(segs: Seg[]): Seg[] {
  const cuts: number[][] = segs.map(() => []);
  const boxes = segs.map(bbox);
  for (let i = 0; i < segs.length; i++) {
    for (let j = i + 1; j < segs.length; j++) {
      const a = boxes[i], b = boxes[j];
      if (a.x0 > b.x1 + 1e-6 || b.x0 > a.x1 + 1e-6 || a.y0 > b.y1 + 1e-6 || b.y0 > a.y1 + 1e-6) continue;
      for (const h of intersect(segs[i], segs[j])) { cuts[i].push(h.t); cuts[j].push(h.u); }
    }
  }
  return segs.flatMap((s, i) => splitAt(s, cuts[i]));
}

interface Half { seg: Seg; from: number; to: number; twin: number; angle: number; curv: number; used: boolean }

/** Signed curvature at the start of a segment (used to order tangent edges). */
function curvature(s: Seg): number {
  if (s.k === 'L') return 0;
  if (s.k === 'A') return Math.sign(s.da) / s.r;
  const t = 1e-4, a = derivative(s, t), b = derivative(s, t + 1e-4);
  const l = Math.hypot(a.x, a.y);
  return l < 1e-9 ? 0 : cross(a, sub(b, a)) / 1e-4 / (l * l * l);
}

function buildGraph(segs: Seg[]) {
  const nodes: Vec[] = [];
  const grid = new Map<string, number[]>();
  const nodeFor = (p: Vec) => {
    const gx = Math.round(p.x * 100), gy = Math.round(p.y * 100);
    for (let dx = -1; dx <= 1; dx++)
      for (let dy = -1; dy <= 1; dy++)
        for (const i of grid.get(`${gx + dx},${gy + dy}`) ?? []) if (dist(nodes[i], p) < NODE_TOL) return i;
    nodes.push(p);
    const key = `${gx},${gy}`;
    grid.set(key, [...(grid.get(key) ?? []), nodes.length - 1]);
    return nodes.length - 1;
  };
  const halves: Half[] = [];
  const seen: { a: number; b: number; m: Vec }[] = [];
  for (const seg of segs) {
    const a = nodeFor(startOf(seg)), b = nodeFor(endOf(seg)), m = pointAt(seg, 0.5);
    if (a === b && dist(m, nodes[a]) < NODE_TOL) continue;
    // Drop duplicate edges (overlapping geometry).
    if (seen.some((e) => ((e.a === a && e.b === b) || (e.a === b && e.b === a)) && dist(e.m, m) < 1e-4)) continue;
    seen.push({ a, b, m });
    const i = halves.length;
    for (const [s, from, to, twin] of [[seg, a, b, i + 1], [reverse(seg), b, a, i]] as const) {
      const d = tangentAt(s, 0);
      halves.push({ seg: s, from, to, twin, angle: wrap(Math.atan2(d.y, d.x)), curv: curvature(s), used: false });
    }
  }
  // Remove dangling edges: they never bound a face.
  const alive = halves.map(() => true);
  const degree = nodes.map(() => 0);
  for (const h of halves) degree[h.from]++;
  for (let changed = true; changed;) {
    changed = false;
    halves.forEach((h, i) => {
      if (alive[i] && h.from !== h.to && degree[h.from] === 1) {
        alive[i] = alive[h.twin] = false;
        degree[h.from]--; degree[h.to]--;
        changed = true;
      }
    });
  }
  const out: number[][] = nodes.map(() => []);
  halves.forEach((h, i) => { if (alive[i]) out[h.from].push(i); });
  for (const list of out) {
    list.sort((i, j) => {
      let a = halves[i].angle, b = halves[j].angle;
      if (a > Math.PI * 2 - 1e-7) a = 0;
      if (b > Math.PI * 2 - 1e-7) b = 0;
      return Math.abs(a - b) > 1e-7 ? a - b : halves[i].curv - halves[j].curv;
    });
  }
  return { halves, out, alive };
}

/** Signed area by Green's theorem (positive = clockwise on a y-down screen). */
export function signedArea(segs: Seg[]): number {
  let area = 0;
  for (const s of segs) {
    if (s.k === 'L') area += (s.a.x * s.b.y - s.b.x * s.a.y) / 2;
    else if (s.k === 'A') {
      const p = startOf(s), q = endOf(s);
      area += (s.r * s.r * s.da + s.c.x * (q.y - p.y) - s.c.y * (q.x - p.x)) / 2;
    } else {
      // Exact for cubics: 4-point Gauss integrates the degree-5 integrand.
      for (const [x, w] of [[-0.8611363115940526, 0.3478548451374538], [-0.3399810435848563, 0.6521451548625461],
        [0.3399810435848563, 0.6521451548625461], [0.8611363115940526, 0.3478548451374538]]) {
        const t = (x + 1) / 2;
        area += (w / 2) * cross(pointAt(s, t), derivative(s, t)) / 2;
      }
    }
  }
  return area;
}

export const flatten = (segs: Seg[], n = 24): Vec[] =>
  segs.flatMap((s) => (s.k === 'L' ? [s.a] : Array.from({ length: n }, (_, i) => pointAt(s, i / n))));

export function insidePolygon(p: Vec, poly: Vec[]): boolean {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const a = poly[i], b = poly[j];
    if (a.y > p.y !== b.y > p.y && p.x < ((b.x - a.x) * (p.y - a.y)) / (b.y - a.y) + a.x) inside = !inside;
  }
  return inside;
}

/** Outer boundary plus holes of the face containing `p`, or null if `p` is not enclosed. */
export function findRegion(segs: Seg[], p: Vec): SubPath[] | null {
  const { halves, out, alive } = buildGraph(splitAll(segs));
  const cycles: { segs: Seg[]; area: number; poly: Vec[] }[] = [];
  for (let start = 0; start < halves.length; start++) {
    if (halves[start].used || !alive[start]) continue;
    const cycle: Seg[] = [];
    let i = start;
    while (!halves[i].used) {
      halves[i].used = true;
      cycle.push(halves[i].seg);
      const list = out[halves[i].to];
      const k = list.indexOf(halves[i].twin);
      i = list[(k - 1 + list.length) % list.length];
    }
    if (i !== start) continue;
    const area = signedArea(cycle);
    if (Math.abs(area) > 1e-6) cycles.push({ segs: cycle, area, poly: flatten(cycle, 48) });
  }
  const bounded = cycles.filter((c) => c.area > 0 && insidePolygon(p, c.poly)).sort((a, b) => a.area - b.area);
  const face = bounded[0];
  if (!face) return null;
  // Holes: outlines of disconnected islands lying inside the face.
  const holes = cycles.filter((c) => c.area < 0 && -c.area < face.area - 1e-6 && !insidePolygon(p, c.poly)
    && c.segs.every((s) => insidePolygon(pointAt(s, 0.5), face.poly))
    && c.segs.some((s) => !face.segs.some((f) => dist(pointAt(f, 0.5), pointAt(s, 0.5)) < 1e-4)));
  const top = holes.filter((h) => !holes.some((o) => o !== h && -o.area > -h.area + 1e-6 && insidePolygon(pointAt(h.segs[0], 0.5), o.poly)));
  return [{ segs: face.segs, closed: true }, ...top.map((h) => ({ segs: h.segs, closed: true }))];
}

/** Chain loose segments end to end into as few subpaths as possible. */
export function chain(segs: Seg[], tol = 1e-4): SubPath[] {
  const pool = [...segs];
  const result: SubPath[] = [];
  while (pool.length) {
    const run = [pool.shift()!];
    for (let grew = true; grew;) {
      grew = false;
      for (let i = 0; i < pool.length; i++) {
        const s = pool[i], head = startOf(run[0]), tail = endOf(run[run.length - 1]);
        if (dist(startOf(s), tail) < tol) run.push(s);
        else if (dist(endOf(s), tail) < tol) run.push(reverse(s));
        else if (dist(endOf(s), head) < tol) run.unshift(s);
        else if (dist(startOf(s), head) < tol) run.unshift(reverse(s));
        else continue;
        pool.splice(i, 1);
        grew = true;
        break;
      }
    }
    result.push({ segs: run, closed: dist(startOf(run[0]), endOf(run[run.length - 1])) < tol });
  }
  return result;
}

