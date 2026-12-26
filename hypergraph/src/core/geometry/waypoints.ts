import type { EdgeGeometry, PathSegment, Vec2 } from '../../types';

/**
 * Adding and removing the waypoints of an edge's route (pure; the select tool applies the result
 * with `updateEdge`). A piecewise route stores its segments from the tail through the waypoints;
 * the last hop to the head node is implicit and always straight.
 */

const SAMPLES = 32;

const lerp = (a: Vec2, b: Vec2, t: number): Vec2 => ({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t });
const distance = (a: Vec2, b: Vec2): number => Math.hypot(a.x - b.x, a.y - b.y);

/** de Casteljau: the point at `t` and the two control-point pairs of the halves it splits the cubic into. */
function splitCubic(p0: Vec2, c1: Vec2, c2: Vec2, p1: Vec2, t: number): { point: Vec2; left: [Vec2, Vec2]; right: [Vec2, Vec2] } {
  const a = lerp(p0, c1, t);
  const b = lerp(c1, c2, t);
  const c = lerp(c2, p1, t);
  const d = lerp(a, b, t);
  const e = lerp(b, c, t);
  const point = lerp(d, e, t);
  return { point, left: [a, d], right: [e, c] };
}

interface Nearest {
  distance: number;
  /** 0..1 along the hop. */
  t: number;
}

function nearestOnLine(a: Vec2, b: Vec2, p: Vec2): Nearest {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const lengthSquared = dx * dx + dy * dy;
  const t = lengthSquared === 0 ? 0 : Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / lengthSquared));
  return { distance: distance(lerp(a, b, t), p), t };
}

function nearestOnCubic(p0: Vec2, c1: Vec2, c2: Vec2, p1: Vec2, p: Vec2): Nearest {
  let best: Nearest = { distance: Infinity, t: 0 };
  for (let i = 0; i <= SAMPLES; i += 1) {
    const t = i / SAMPLES;
    const d = distance(splitCubic(p0, c1, c2, p1, t).point, p);
    if (d < best.distance) best = { distance: d, t };
  }
  return best;
}

export interface WaypointInsertion {
  geometry: EdgeGeometry;
  /** Index of the new waypoint in `geometry.segments`, so the caller can start dragging it. */
  index: number;
}

/**
 * Puts a waypoint on the route near `point`. A straight or bezier edge becomes a piecewise one with
 * that single waypoint (a bezier's curve is flattened into the two straight hops). On a piecewise
 * route the hop closest to `point` is split: a straight hop at the closest point on it, a bezier
 * hop with de Casteljau so its curve is kept.
 */
export function insertWaypoint(geometry: EdgeGeometry, tail: Vec2, head: Vec2, point: Vec2): WaypointInsertion {
  if (geometry.kind !== 'piecewise') {
    return { geometry: { kind: 'piecewise', segments: [{ kind: 'line', to: { x: point.x, y: point.y } }] }, index: 0 };
  }

  const { segments } = geometry;
  let best = { hop: segments.length, t: 0, distance: Infinity };
  for (let hop = 0; hop <= segments.length; hop += 1) {
    const from = hop === 0 ? tail : segments[hop - 1].to;
    const segment: PathSegment | undefined = segments[hop];
    const found = segment?.kind === 'bezier' ? nearestOnCubic(from, segment.c1, segment.c2, segment.to, point) : nearestOnLine(from, segment ? segment.to : head, point);
    if (found.distance < best.distance) best = { hop, t: found.t, distance: found.distance };
  }

  const from = best.hop === 0 ? tail : segments[best.hop - 1].to;
  const target: PathSegment | undefined = segments[best.hop];

  if (target?.kind === 'bezier') {
    const { point: at, left, right } = splitCubic(from, target.c1, target.c2, target.to, best.t);
    const first: PathSegment = { kind: 'bezier', c1: left[0], c2: left[1], to: at };
    const second: PathSegment = { kind: 'bezier', c1: right[0], c2: right[1], to: target.to };
    return { geometry: { kind: 'piecewise', segments: [...segments.slice(0, best.hop), first, second, ...segments.slice(best.hop + 1)] }, index: best.hop };
  }

  const at = lerp(from, target ? target.to : head, best.t);
  const added: PathSegment = { kind: 'line', to: at };
  return { geometry: { kind: 'piecewise', segments: [...segments.slice(0, best.hop), added, ...segments.slice(best.hop)] }, index: best.hop };
}

/** The route without waypoint `index` (its bezier handles go with it); the last one gone makes the edge straight again. */
export function removeWaypoint(geometry: EdgeGeometry, index: number): EdgeGeometry {
  if (geometry.kind !== 'piecewise' || index < 0 || index >= geometry.segments.length) return geometry;
  const segments = geometry.segments.filter((_, i) => i !== index);
  return segments.length === 0 ? { kind: 'straight' } : { kind: 'piecewise', segments };
}
