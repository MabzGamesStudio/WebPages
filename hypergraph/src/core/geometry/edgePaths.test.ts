import { afterEach, describe, expect, it, vi } from 'vitest';
import { createStyleResolver } from '../appearance/resolve';
import { createEdgeBetween } from '../model/factories';
import { updateEdge, updateNode } from '../model/mutations';
import { createHarness } from '../testing/harness';
import {
  buildEdgeRoute,
  computeBadgePosition,
  flattenRoute,
  getBadgePosition,
  pointAndAngleAt,
  routeLength,
  routeToPath2D,
  type EdgeRoute,
} from './edgePaths';

class RecordingPath {
  calls: string[] = [];
  moveTo() { this.calls.push('moveTo'); }
  lineTo() { this.calls.push('lineTo'); }
  bezierCurveTo() { this.calls.push('bezierCurveTo'); }
}

afterEach(() => vi.unstubAllGlobals());

/** A at (0,0) and B at (200,0): default nodes are circles of radius 32. */
function pair() {
  const h = createHarness();
  const A = h.node('A', 0, 0);
  const B = h.node('B', 200, 0);
  const edge = h.edge(A, B, 'e');
  const route = (zoom?: number) => {
    const styles = createStyleResolver(h.project);
    return buildEdgeRoute(h.view().edges[edge.id], h.view(), styles, zoom);
  };
  return { h, A, B, edge, route };
}

describe('straight edges', () => {
  it('run from the tail outline to the head outline', () => {
    const { route } = pair();
    const r = route();
    expect(r.start).toEqual({ x: 32, y: 0 });
    expect(r.segments).toEqual([{ kind: 'line', to: { x: 168, y: 0 } }]);
    expect(r.startAngle).toBe(0);
    expect(r.endAngle).toBe(0);
  });

  it('follow the direction between the nodes', () => {
    const h = createHarness();
    const A = h.node('A', 0, 0);
    const B = h.node('B', 100, 100);
    const e = h.edge(A, B);
    const r = buildEdgeRoute(h.view().edges[e.id], h.view(), createStyleResolver(h.project));
    expect(r.startAngle).toBeCloseTo(Math.PI / 4);
    expect(r.start.x).toBeCloseTo(32 / Math.SQRT2);
    expect(r.start.y).toBeCloseTo(32 / Math.SQRT2);
  });

  it('point backwards for an edge drawn right to left', () => {
    const h = createHarness();
    const A = h.node('A', 200, 0);
    const B = h.node('B', 0, 0);
    const e = h.edge(A, B);
    const r = buildEdgeRoute(h.view().edges[e.id], h.view(), createStyleResolver(h.project));
    expect(Math.abs(r.startAngle)).toBeCloseTo(Math.PI);
    expect(r.start.x).toBeCloseTo(168);
  });

  it('give parallel edges identical routes (they differ only in id and properties)', () => {
    const { h, A, B, edge, route } = pair();
    const second = h.edge(A, B, 'e2');
    const styles = createStyleResolver(h.project);
    expect(buildEdgeRoute(h.view().edges[second.id], h.view(), styles)).toEqual(route());
    expect(second.id).not.toBe(edge.id);
  });

  it('fall back to center-to-center for overlapping nodes instead of drawing backwards', () => {
    const h = createHarness();
    const A = h.node('A', 0, 0);
    const B = h.node('B', 10, 0);
    const e = h.edge(A, B);
    const r = buildEdgeRoute(h.view().edges[e.id], h.view(), createStyleResolver(h.project));
    expect(r.start).toEqual({ x: 0, y: 0 });
    expect(r.segments).toEqual([{ kind: 'line', to: { x: 10, y: 0 } }]);
    expect(r.endAngle).toBe(0);
  });

  it('collapse to a point for two nodes on exactly the same spot', () => {
    const h = createHarness();
    const A = h.node('A', 5, 5);
    const B = h.node('B', 5, 5);
    const e = h.edge(A, B);
    const r = buildEdgeRoute(h.view().edges[e.id], h.view(), createStyleResolver(h.project));
    expect(r.start).toEqual({ x: 5, y: 5 });
    expect(r.segments).toEqual([{ kind: 'line', to: { x: 5, y: 5 } }]);
    expect(r.startAngle).toBe(0);
  });

  it('use the on-screen size of nodes that do not scale with zoom', () => {
    const { h, A, route } = pair();
    h.run('Constant size', (d) => updateNode(d, h.rootId, A.id, { appearance: { zoomScaling: { shape: false } } }));
    expect(route(2).start.x).toBeCloseTo(16); // 32 world units on screen = 16 at zoom 2
    expect(route(1).start.x).toBeCloseTo(32);
  });

  it('use an offset shape position as the attachment center', () => {
    const { h, A, route } = pair();
    h.run('Offset', (d) => updateNode(d, h.rootId, A.id, { appearance: { offset: { x: 0, y: 50 } } }));
    const r = route();
    expect(Math.hypot(r.start.x - 0, r.start.y - 50)).toBeCloseTo(32); // on the outline of the shape centered at (0, 50)
    expect(r.start.y).toBeLessThan(50); // and leaving it towards B, which is higher up
  });

  it('return a harmless zero-length route when an endpoint node is missing', () => {
    const h = createHarness();
    const A = h.node('A');
    const broken = { ...createEdgeBetween(A, A), tail: 'ghost', position: { x: 7, y: 9 } };
    const r = buildEdgeRoute(broken, h.view(), createStyleResolver(h.project));
    expect(r).toEqual({ start: { x: 7, y: 9 }, segments: [], startAngle: 0, endAngle: 0 });
  });
});

describe('curved and piecewise edges', () => {
  it('bezier edges attach towards their control points', () => {
    const { h, edge } = pair();
    h.run('Curve', (d) => updateEdge(d, h.rootId, edge.id, { geometry: { kind: 'bezier', c1: { x: 0, y: -100 }, c2: { x: 200, y: -100 } } }));
    const r = buildEdgeRoute(h.view().edges[edge.id], h.view(), createStyleResolver(h.project));
    expect(r.start.x).toBeCloseTo(0);
    expect(r.start.y).toBeCloseTo(-32); // straight up from A
    expect(r.startAngle).toBeCloseTo(-Math.PI / 2);
    expect(r.endAngle).toBeCloseTo(Math.PI / 2); // arrives going down into B
    expect(r.segments).toEqual([{ kind: 'bezier', c1: { x: 0, y: -100 }, c2: { x: 200, y: -100 }, to: expect.objectContaining({ x: expect.closeTo(200, 6), y: expect.closeTo(-32, 6) }) }]);
  });

  it('piecewise edges pass through their waypoints and end with an implicit hop to the head', () => {
    const { h, edge } = pair();
    h.run('Waypoint', (d) => updateEdge(d, h.rootId, edge.id, { geometry: { kind: 'piecewise', segments: [{ kind: 'line', to: { x: 100, y: 100 } }] } }));
    const r = buildEdgeRoute(h.view().edges[edge.id], h.view(), createStyleResolver(h.project));
    expect(r.segments).toHaveLength(2);
    expect(r.segments[0]).toEqual({ kind: 'line', to: { x: 100, y: 100 } });
    const last = r.segments[1];
    expect(last.kind).toBe('line');
    // The head attachment is on B's outline, towards the waypoint
    expect(Math.hypot(last.to.x - 200, last.to.y)).toBeCloseTo(32);
    expect(r.startAngle).toBeGreaterThan(0); // heads down-right towards the waypoint
    expect(r.endAngle).toBeLessThan(0); // then up-right into B
  });

  it('an empty piecewise route behaves like a straight line', () => {
    const { h, edge, route } = pair();
    const straight = route();
    h.run('Piecewise', (d) => updateEdge(d, h.rootId, edge.id, { geometry: { kind: 'piecewise', segments: [] } }));
    expect(route()).toEqual(straight);
  });
});

describe('self-loops', () => {
  it('get an automatic loop above the node that starts and ends on its outline', () => {
    const h = createHarness();
    const A = h.node('A', 50, 50);
    const e = h.edge(A, A, 'loop');
    const r = buildEdgeRoute(h.view().edges[e.id], h.view(), createStyleResolver(h.project));
    const end = r.segments[0].to;
    expect(Math.hypot(r.start.x - 50, r.start.y - 50)).toBeCloseTo(32);
    expect(Math.hypot(end.x - 50, end.y - 50)).toBeCloseTo(32);
    expect(r.start.y).toBeLessThan(50); // above the node
    expect(end.y).toBeLessThan(50);
    expect(r.start.x).toBeLessThan(end.x); // leaves on the left, comes back on the right
    expect(Math.sin(r.startAngle)).toBeLessThan(0); // leaving upwards
    expect(Math.sin(r.endAngle)).toBeGreaterThan(0); // arriving downwards
    expect(r.segments[0].kind).toBe('bezier');
  });

  it('respect an explicit curve instead of the automatic loop', () => {
    const h = createHarness();
    const A = h.node('A', 0, 0);
    const e = h.edge(A, A, 'loop');
    h.run('Own loop', (d) => updateEdge(d, h.rootId, e.id, { geometry: { kind: 'bezier', c1: { x: 100, y: 0 }, c2: { x: 100, y: 60 } } }));
    const r = buildEdgeRoute(h.view().edges[e.id], h.view(), createStyleResolver(h.project));
    expect(r.start.x).toBeCloseTo(32); // leaves to the right, towards c1
    expect(r.start.y).toBeCloseTo(0);
  });
});

describe('measuring routes', () => {
  const lShape: EdgeRoute = {
    start: { x: 0, y: 0 },
    segments: [{ kind: 'line', to: { x: 100, y: 0 } }, { kind: 'line', to: { x: 100, y: 100 } }],
    startAngle: 0,
    endAngle: Math.PI / 2,
  };

  it('measures arc length and finds points and tangents along it', () => {
    expect(routeLength(lShape)).toBeCloseTo(200);
    const mid = pointAndAngleAt(lShape, 0.5);
    expect(mid.point.x).toBeCloseTo(100);
    expect(mid.point.y).toBeCloseTo(0);
    const late = pointAndAngleAt(lShape, 0.75);
    expect(late.point.x).toBeCloseTo(100);
    expect(late.point.y).toBeCloseTo(50);
    expect(late.angle).toBeCloseTo(Math.PI / 2);
  });

  it('returns the exact end angles and clamps the fraction', () => {
    expect(pointAndAngleAt(lShape, 0)).toEqual({ point: { x: 0, y: 0 }, angle: 0 });
    expect(pointAndAngleAt(lShape, 1)).toEqual({ point: { x: 100, y: 100 }, angle: Math.PI / 2 });
    expect(pointAndAngleAt(lShape, -3).point).toEqual({ x: 0, y: 0 });
    expect(pointAndAngleAt(lShape, 7).point).toEqual({ x: 100, y: 100 });
    expect(pointAndAngleAt(lShape, Number.NaN).point).toEqual({ x: 0, y: 0 });
  });

  it('handles an empty route', () => {
    const empty: EdgeRoute = { start: { x: 3, y: 4 }, segments: [], startAngle: 1, endAngle: 2 };
    expect(routeLength(empty)).toBe(0);
    expect(pointAndAngleAt(empty, 0.5)).toEqual({ point: { x: 3, y: 4 }, angle: 1 });
    expect(flattenRoute(empty, 1)).toEqual([{ x: 3, y: 4 }]);
  });

  it('flattens curves finer for smaller tolerances, within the requested accuracy', () => {
    const curve: EdgeRoute = {
      start: { x: 0, y: 0 },
      segments: [{ kind: 'bezier', c1: { x: 0, y: 200 }, c2: { x: 200, y: 200 }, to: { x: 200, y: 0 } }],
      startAngle: Math.PI / 2,
      endAngle: -Math.PI / 2,
    };
    const coarse = flattenRoute(curve, 5);
    const fine = flattenRoute(curve, 0.1);
    expect(fine.length).toBeGreaterThan(coarse.length);
    expect(coarse[0]).toEqual({ x: 0, y: 0 });
    expect(coarse[coarse.length - 1]).toEqual({ x: 200, y: 0 });

    // The true curve is symmetric and peaks at 150 (3/4 of the control height).
    const peak = Math.max(...fine.map((p) => p.y));
    expect(peak).toBeGreaterThan(149.5);
    expect(peak).toBeLessThanOrEqual(150 + 1e-9);
    // Length against a brute-force reference
    let reference = 0;
    let previous = { x: 0, y: 0 };
    for (let i = 1; i <= 20000; i += 1) {
      const t = i / 20000;
      const u = 1 - t;
      const p = { x: 3 * u * t * t * 200 + t * t * t * 200, y: 3 * u * u * t * 200 + 3 * u * t * t * 200 };
      reference += Math.hypot(p.x - previous.x, p.y - previous.y);
      previous = p;
    }
    expect(Math.abs(routeLength(curve) - reference) / reference).toBeLessThan(0.005);
  });

  it('draws routes with the matching Path2D calls', () => {
    vi.stubGlobal('Path2D', RecordingPath);
    const route: EdgeRoute = {
      start: { x: 0, y: 0 },
      segments: [{ kind: 'line', to: { x: 1, y: 1 } }, { kind: 'bezier', c1: { x: 2, y: 2 }, c2: { x: 3, y: 3 }, to: { x: 4, y: 4 } }],
      startAngle: 0,
      endAngle: 0,
    };
    expect((routeToPath2D(route) as unknown as RecordingPath).calls).toEqual(['moveTo', 'lineTo', 'bezierCurveTo']);
  });
});

describe('badge position', () => {
  it('sits at badgeAnchor along the route when automatic, and at the stored position when manual', () => {
    const { h, edge } = pair();
    const at = () => {
      const styles = createStyleResolver(h.project);
      return [computeBadgePosition(h.view().edges[edge.id], h.view(), styles), getBadgePosition(h.view().edges[edge.id], h.view(), styles)];
    };
    const [computed, used] = at();
    expect(computed.x).toBeCloseTo(100); // halfway between 32 and 168
    expect(used).toEqual(computed);

    h.run('Anchor', (d) => updateEdge(d, h.rootId, edge.id, { appearance: { badgeAnchor: 0.25 } }));
    expect(at()[0].x).toBeCloseTo(32 + 0.25 * 136);

    h.run('Manual', (d) => updateEdge(d, h.rootId, edge.id, { badgePlacement: 'manual', position: { x: 77, y: -40 } }));
    expect(at()[1]).toEqual({ x: 77, y: -40 });
  });
});
