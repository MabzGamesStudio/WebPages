// Obstacle-avoiding Manhattan router for the 2D schematic (pure functions, no DOM).
// Works on a quarter-grid-unit lattice so pins at 0.25 / 0.5 / 0.75 offsets land on lattice points.
// A* with a bend penalty and a soft penalty for running along other wires.

export interface Rect { x: number; y: number; w: number; h: number }
export interface Endpoint { x: number; y: number; dx: number; dy: number } // pin + outward direction
export type Pt = { x: number; y: number };

const Q = 4;               // lattice cells per grid unit
const STUB = 2;            // lattice cells a wire leaves a pin straight before it may turn
const MARGIN = 1;          // clearance (cells) kept around every component block
const TURN = 4;            // cost of a bend
const SHARED = 3;          // cost of stepping onto a cell already used by another wire
const DIRS: [number, number][] = [[1, 0], [0, 1], [-1, 0], [0, -1]];

/** Outward direction of a pin on a component's boundary. Top/bottom wins at corners. */
export function outward(px: number, py: number, _w: number, h: number): [number, number] {
  if (py <= 0) return [0, -1];
  if (py >= h) return [0, 1];
  if (px <= 0) return [-1, 0];
  return [1, 0];
}

class MinHeap {
  private k: number[] = [];
  private v: number[] = [];
  get size() { return this.k.length; }
  push(key: number, val: number) {
    let i = this.k.length;
    this.k.push(key); this.v.push(val);
    while (i > 0) {
      const p = (i - 1) >> 1;
      if (this.k[p] <= this.k[i]) break;
      [this.k[p], this.k[i]] = [this.k[i], this.k[p]];
      [this.v[p], this.v[i]] = [this.v[i], this.v[p]];
      i = p;
    }
  }
  pop(): number {
    const top = this.v[0];
    const lk = this.k.pop()!, lv = this.v.pop()!;
    if (this.k.length) {
      this.k[0] = lk; this.v[0] = lv;
      let i = 0;
      for (;;) {
        const l = 2 * i + 1, r = l + 1;
        let m = i;
        if (l < this.k.length && this.k[l] < this.k[m]) m = l;
        if (r < this.k.length && this.k[r] < this.k[m]) m = r;
        if (m === i) break;
        [this.k[m], this.k[i]] = [this.k[i], this.k[m]];
        [this.v[m], this.v[i]] = [this.v[i], this.v[m]];
        i = m;
      }
    }
    return top;
  }
}

const key = (x: number, y: number) => x * 100003 + y;

/** Cells (lattice coordinates) a finished path occupies, for the soft "stay off other wires" cost. */
export function cellsOf(path: Pt[]): number[] {
  const out: number[] = [];
  for (let i = 0; i + 1 < path.length; i++) {
    const [x1, y1, x2, y2] = [path[i].x * Q, path[i].y * Q, path[i + 1].x * Q, path[i + 1].y * Q].map(Math.round);
    const n = Math.max(Math.abs(x2 - x1), Math.abs(y2 - y1));
    for (let s = 0; s <= n; s++) {
      out.push(key(x1 + Math.sign(x2 - x1) * s, y1 + Math.sign(y2 - y1) * s));
    }
  }
  return out;
}

function search(
  sx: number, sy: number, sdir: number, gx: number, gy: number, gdir: number,
  blocked: (x: number, y: number) => boolean, used: Set<number>, pad: number,
): Pt[] | null {
  const minX = Math.min(sx, gx) - pad * Q, maxX = Math.max(sx, gx) + pad * Q;
  const minY = Math.min(sy, gy) - pad * Q, maxY = Math.max(sy, gy) + pad * Q;
  const W = maxX - minX + 1, H = maxY - minY + 1;
  const N = W * H * 4;
  const dist = new Float64Array(N).fill(Infinity);
  const parent = new Int32Array(N).fill(-1);
  const idx = (x: number, y: number, d: number) => (((y - minY) * W + (x - minX)) << 2) | d;
  const heur = (x: number, y: number) => Math.abs(x - gx) + Math.abs(y - gy);

  const heap = new MinHeap();
  const s0 = idx(sx, sy, sdir);
  dist[s0] = 0;
  heap.push(heur(sx, sy), s0);

  while (heap.size) {
    const cur = heap.pop();
    const d = cur & 3, cell = cur >> 2;
    const x = (cell % W) + minX, y = Math.floor(cell / W) + minY;
    const g = dist[cur];
    if (x === gx && y === gy) {
      // (arriving against the stub's direction already paid one extra bend when stepping onto the goal)
      const pts: Pt[] = [];
      let c = cur;
      while (c !== -1) {
        const cc = c >> 2;
        pts.push({ x: ((cc % W) + minX) / Q, y: (Math.floor(cc / W) + minY) / Q });
        c = parent[c];
      }
      return pts.reverse();
    }
    for (let nd = 0; nd < 4; nd++) {
      if (nd === ((d + 2) & 3)) continue; // no U-turns
      const nx = x + DIRS[nd][0], ny = y + DIRS[nd][1];
      if (nx < minX || nx > maxX || ny < minY || ny > maxY) continue;
      const isGoal = nx === gx && ny === gy;
      if (!isGoal && blocked(nx, ny)) continue;
      let cost = g + 1 + (nd !== d ? TURN : 0) + (used.has(key(nx, ny)) ? SHARED : 0);
      if (isGoal && nd !== gdir) cost += TURN;
      const ni = idx(nx, ny, nd);
      if (cost < dist[ni]) {
        dist[ni] = cost;
        parent[ni] = cur;
        heap.push(cost + heur(nx, ny), ni);
      }
    }
  }
  return null;
}

function simplify(p: Pt[]): Pt[] {
  const out: Pt[] = [];
  for (const q of p) {
    const n = out.length;
    if (n && out[n - 1].x === q.x && out[n - 1].y === q.y) continue;
    if (n >= 2) {
      const a = out[n - 2], b = out[n - 1];
      if ((a.x === b.x && b.x === q.x) || (a.y === b.y && b.y === q.y)) { out[n - 1] = q; continue; }
    }
    out.push(q);
  }
  return out;
}

/**
 * Route one wire between two pins, staying MARGIN cells away from every `obstacles` block.
 * `used` holds the cells of wires already routed. Returns corner points in grid units.
 * If no clean path exists (e.g. a pin is boxed in) it returns a plain dog-leg via the stubs.
 */
export function routeWire(a: Endpoint, b: Endpoint, obstacles: Rect[], used: Set<number>): Pt[] {
  const rects = obstacles.map((r) => ({
    x0: Math.round(r.x * Q) - MARGIN, x1: Math.round((r.x + r.w) * Q) + MARGIN,
    y0: Math.round(r.y * Q) - MARGIN, y1: Math.round((r.y + r.h) * Q) + MARGIN,
  }));
  const blocked = (x: number, y: number) => rects.some((r) => x >= r.x0 && x <= r.x1 && y >= r.y0 && y <= r.y1);

  const ax = Math.round(a.x * Q), ay = Math.round(a.y * Q);
  const bx = Math.round(b.x * Q), by = Math.round(b.y * Q);
  const sx = ax + a.dx * STUB, sy = ay + a.dy * STUB;
  const gx = bx + b.dx * STUB, gy = by + b.dy * STUB;
  const sdir = DIRS.findIndex(([x, y]) => x === a.dx && y === a.dy);
  const gdir = DIRS.findIndex(([x, y]) => x === -b.dx && y === -b.dy);

  let mid: Pt[] | null = null;
  if (!blocked(sx, sy) && !blocked(gx, gy)) {
    mid = search(sx, sy, sdir, gx, gy, gdir, blocked, used, 10) ?? search(sx, sy, sdir, gx, gy, gdir, blocked, used, 40);
  }
  const A = { x: a.x, y: a.y }, B = { x: b.x, y: b.y };
  if (!mid) {
    const sA = { x: sx / Q, y: sy / Q }, sB = { x: gx / Q, y: gy / Q };
    return simplify([A, sA, { x: sB.x, y: sA.y }, sB, B]);
  }
  return simplify([A, ...mid, B]);
}
