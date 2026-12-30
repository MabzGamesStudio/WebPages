/** Drag handles. Each grip knows how to rebuild its shape when moved. */
import { Vec, v, add, sub, mul, len, mid, dist, deg, rad, angleOf, polar, rotate, wrap } from '../geom/vec';
import { Seg, startOf, endOf, pointAt, arcThrough, line, cubic } from '../geom/segment';
import { translation } from '../geom/matrix';
import type { Shape } from '../model/types';
import { polygonVertices, rectCorners, transformShape } from '../model/shapes';

export interface Grip { p: Vec; kind: 'point' | 'move' | 'handle'; anchor?: Vec; drag: (to: Vec, alone?: boolean) => Shape }

type PathShape = Extract<Shape, { type: 'path' }>;

function pathGrips(s: PathShape): Grip[] {
  const grips: Grip[] = [];
  const nodes: Vec[] = [];
  const same = (a: Vec, b: Vec) => dist(a, b) < 1e-6;
  /** Move every segment end (and attached Bézier handle) sitting on `from`. */
  const moveNode = (from: Vec, to: Vec): PathShape => {
    const d = sub(to, from);
    const fix = (g: Seg): Seg => {
      const a = same(startOf(g), from), b = same(endOf(g), from);
      if (!a && !b) return g;
      if (g.k === 'L') return line(a ? to : g.a, b ? to : g.b);
      if (g.k === 'C') return cubic(a ? to : g.p0, a ? add(g.p1, d) : g.p1, b ? add(g.p2, d) : g.p2, b ? to : g.p3);
      const p = a ? to : startOf(g), q = b ? to : endOf(g);
      return arcThrough(p, pointAt(g, 0.5), q) ?? line(p, q);
    };
    return { ...s, paths: s.paths.map((path) => ({ ...path, segs: path.segs.map(fix) })) };
  };
  const replace = (i: number, j: number, g: Seg): PathShape => ({
    ...s, paths: s.paths.map((path, a) => (a !== i ? path : { ...path, segs: path.segs.map((x, b) => (b === j ? g : x)) })),
  });
  /** Move a Bézier handle; its partner across a smooth node swings with it unless `alone`. */
  const moveHandle = (i: number, j: number, which: 'p1' | 'p2', to: Vec, alone?: boolean): PathShape => {
    const path = s.paths[i], g = path.segs[j] as Extract<Seg, { k: 'C' }>;
    const moved = replace(i, j, { ...g, [which]: to });
    const n = path.segs.length, k = which === 'p1' ? j - 1 : j + 1;
    const index = path.closed ? (k + n) % n : k;
    const other = path.segs[index];
    if (alone || index === j || other?.k !== 'C') return moved;
    const node = which === 'p1' ? g.p0 : g.p3;
    const key = which === 'p1' ? 'p2' : 'p1';
    const a = sub(g[which], node), b = sub(other[key], node), c = sub(to, node);
    const smooth = same(which === 'p1' ? other.p3 : other.p0, node) && Math.abs(a.x * b.y - a.y * b.x) < 1e-3 * len(a) * len(b) && a.x * b.x + a.y * b.y < 0;
    if (!smooth || len(c) < 1e-9) return moved;
    const mirrored = sub(node, mul(c, len(b) / len(c)));
    return { ...moved, paths: moved.paths.map((q, x) => (x !== i ? q : { ...q, segs: q.segs.map((seg, y) => (y === index ? { ...other, [key]: mirrored } : seg)) })) };
  };
  s.paths.forEach((path, i) => path.segs.forEach((g, j) => {
    for (const p of [startOf(g), endOf(g)]) {
      if (nodes.some((n) => same(n, p))) continue;
      nodes.push(p);
      grips.push({ p, kind: 'point', drag: (to) => moveNode(p, to) });
    }
    if (g.k === 'C') {
      grips.push({ p: g.p1, kind: 'handle', anchor: g.p0, drag: (to, alone) => moveHandle(i, j, 'p1', to, alone) });
      grips.push({ p: g.p2, kind: 'handle', anchor: g.p3, drag: (to, alone) => moveHandle(i, j, 'p2', to, alone) });
    } else if (g.k === 'A') {
      grips.push({ p: pointAt(g, 0.5), kind: 'handle', anchor: g.c, drag: (to) => replace(i, j, arcThrough(startOf(g), to, endOf(g)) ?? g) });
    }
  }));
  // Dense paths (imports, traced regions) stay responsive.
  return grips.sort((a, b) => Number(b.kind === 'handle') - Number(a.kind === 'handle')).slice(0, 600);
}

export function gripsFor(s: Shape): Grip[] {
  const moveBy = (from: Vec) => (to: Vec) => transformShape(s, translation(to.x - from.x, to.y - from.y));
  switch (s.type) {
    case 'line': {
      const m = mid(s.p1, s.p2);
      return [
        { p: s.p1, kind: 'point', drag: (to) => ({ ...s, p1: to }) },
        { p: s.p2, kind: 'point', drag: (to) => ({ ...s, p2: to }) },
        { p: m, kind: 'move', drag: moveBy(m) },
      ];
    }
    case 'xline': return [
      { p: s.p, kind: 'move', drag: (to) => ({ ...s, p: to }) },
      { p: polar(s.p, 60, rad(s.angle)), kind: 'handle', anchor: s.p, drag: (to) => ({ ...s, angle: deg(angleOf(s.p, to)) }) },
    ];
    case 'circle': return [
      { p: s.c, kind: 'move', drag: (to) => ({ ...s, c: to }) },
      ...[0, 90, 180, 270].map((a): Grip => ({ p: polar(s.c, s.r, rad(a)), kind: 'point', drag: (to) => ({ ...s, r: dist(s.c, to) || s.r }) })),
    ];
    case 'arc': {
      const at = (a: number) => polar(s.c, s.r, rad(a));
      const end = s.start + s.sweep, sign = Math.sign(s.sweep) || 1;
      const span = (from: number, to: number) => sign * (deg(wrap(rad(sign * (to - from)))) || 360);
      return [
        { p: s.c, kind: 'move', drag: (to) => ({ ...s, c: to }) },
        { p: at(s.start), kind: 'point', drag: (to) => { const a = deg(angleOf(s.c, to)); return { ...s, r: dist(s.c, to) || s.r, start: a, sweep: span(a, end) }; } },
        { p: at(end), kind: 'point', drag: (to) => ({ ...s, r: dist(s.c, to) || s.r, sweep: span(s.start, deg(angleOf(s.c, to))) }) },
        { p: at(s.start + s.sweep / 2), kind: 'handle', anchor: s.c, drag: (to) => ({ ...s, r: dist(s.c, to) || s.r }) },
      ];
    }
    case 'ellipse': {
      const at = (x: number, y: number) => rotate(v(s.c.x + x, s.c.y + y), s.c, rad(s.rotation));
      const local = (p: Vec) => sub(rotate(p, s.c, -rad(s.rotation)), s.c);
      return [
        { p: s.c, kind: 'move', drag: (to) => ({ ...s, c: to }) },
        { p: at(s.rx, 0), kind: 'point', drag: (to) => ({ ...s, rx: Math.abs(local(to).x) || s.rx }) },
        { p: at(0, s.ry), kind: 'point', drag: (to) => ({ ...s, ry: Math.abs(local(to).y) || s.ry }) },
      ];
    }
    case 'rect': {
      const corners = rectCorners(s);
      return [
        { p: s.c, kind: 'move', drag: (to) => ({ ...s, c: to }) },
        ...corners.map((p, i): Grip => ({
          p, kind: 'point', drag: (to) => {
            const fixed = corners[(i + 2) % 4];
            const d = sub(rotate(to, fixed, -rad(s.rotation)), fixed);
            const c = mid(fixed, to);
            return { ...s, c, w: Math.abs(d.x) || s.w, h: Math.abs(d.y) || s.h };
          },
        })),
      ];
    }
    case 'polygon': {
      const verts = polygonVertices(s);
      const out: Grip[] = [
        { p: s.c, kind: 'move', drag: (to) => ({ ...s, c: to }) },
        { p: verts[0], kind: 'point', drag: (to) => ({ ...s, r: dist(s.c, to) || s.r, inner: s.inner * ((dist(s.c, to) || s.r) / s.r), rotation: deg(angleOf(s.c, to)) + 90 }) },
      ];
      if (s.star) out.push({ p: verts[1], kind: 'handle', anchor: s.c, drag: (to) => ({ ...s, inner: dist(s.c, to) }) });
      return out;
    }
    case 'path': return pathGrips(s);
    case 'function': return [{ p: s.origin, kind: 'move', drag: (to) => ({ ...s, origin: to }) }];
    case 'text': return [{ p: s.p, kind: 'move', drag: (to) => ({ ...s, p: to }) }];
  }
}
