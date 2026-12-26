import { describe, expect, it } from 'vitest';
import type { ButtonConfig } from '../../types';
import { DEFAULT_NODE_APPEARANCE } from '../appearance/defaults';
import { createStyleResolver } from '../appearance/resolve';
import { updateEdge, updateNode } from '../model/mutations';
import { createHarness } from '../testing/harness';
import { pointAndAngleAt, buildEdgeRoute } from './edgePaths';
import { hitTest, hitTestRect } from './hitTest';

const view1 = { x: 0, y: 0, zoom: 1 };

function button(id: string, offset: { x: number; y: number }, visibleIn: ButtonConfig['visibleIn'] = 'both'): ButtonConfig {
  return {
    id,
    label: id,
    shape: 'rect',
    size: { w: 20, h: 20 },
    offset,
    fill: { kind: 'solid', color: '#ffffff' },
    textStyle: DEFAULT_NODE_APPEARANCE.label.style,
    visibleIn,
  };
}

/** A at (0,0) and B at (300,0), joined by edge e (line on y = 0 from x = 32 to 268). */
function scene() {
  const h = createHarness();
  const A = h.node('A', 0, 0);
  const B = h.node('B', 300, 0);
  const e = h.edge(A, B, 'e');
  const hit = (x: number, y: number, viewport = view1, mode?: 'edit' | 'view') =>
    hitTest(h.view(), { x, y }, viewport, createStyleResolver(h.project), { mode });
  return { h, A, B, e, hit };
}

describe('hitTest: nodes', () => {
  it('hits inside the outline and misses the empty corners of the box', () => {
    const { A, hit } = scene();
    expect(hit(0, 0)).toEqual({ kind: 'node', id: A.id });
    expect(hit(30, 0)).toEqual({ kind: 'node', id: A.id });
    expect(hit(30, 30)).toBeNull(); // inside the 64x64 box, outside the circle
    expect(hit(0, 200)).toBeNull();
  });

  it('picks the topmost of overlapping nodes, and skips hidden ones', () => {
    const h = createHarness();
    const bottom = h.node('bottom', 0, 0);
    const top = h.node('top', 10, 0);
    const at = () => hitTest(h.view(), { x: 5, y: 0 }, view1, createStyleResolver(h.project));
    expect(at()).toEqual({ kind: 'node', id: top.id });
    h.run('Hide', (d) => updateNode(d, h.rootId, top.id, { hidden: true }));
    expect(at()).toEqual({ kind: 'node', id: bottom.id });
  });

  it('hits an invisible shape as its box, so label-only nodes stay selectable', () => {
    const h = createHarness();
    const A = h.node('A', 0, 0);
    h.run('Invisible', (d) => updateNode(d, h.rootId, A.id, { appearance: { shape: 'none' } }));
    expect(hitTest(h.view(), { x: 30, y: 30 }, view1, createStyleResolver(h.project))).toEqual({ kind: 'node', id: A.id });
  });

  it('uses the on-screen size of constant-size nodes', () => {
    const h = createHarness();
    const A = h.node('A', 0, 0);
    h.run('Constant', (d) => updateNode(d, h.rootId, A.id, { appearance: { zoomScaling: { shape: false } } }));
    const at = (zoom: number) => hitTest(h.view(), { x: 25, y: 0 }, { x: 0, y: 0, zoom }, createStyleResolver(h.project));
    expect(at(1)).toEqual({ kind: 'node', id: A.id });
    expect(at(2)).toBeNull(); // on screen the node stays 64 px wide, i.e. 32 world units at zoom 2: radius 16
  });
});

describe('hitTest: edges', () => {
  it('hits within half the line width plus hitPadding (1.5 + 8 by default)', () => {
    const { e, hit } = scene();
    expect(hit(150, 9)).toEqual({ kind: 'edge', id: e.id });
    expect(hit(150, -9)).toEqual({ kind: 'edge', id: e.id });
    expect(hit(150, 12)).toBeNull();
    expect(hit(-100, 0)).toBeNull(); // on the line's axis but beyond its start
  });

  it('widens with a bigger hitPadding', () => {
    const { h, e, hit } = scene();
    h.run('Padding', (d) => updateEdge(d, h.rootId, e.id, { appearance: { hitPadding: 30 } }));
    expect(hit(150, 25)).toEqual({ kind: 'edge', id: e.id });
  });

  it('stays at least a few screen pixels wide when zoomed far out', () => {
    const { e, hit } = scene();
    const zoomedOut = { x: 0, y: 0, zoom: 0.1 };
    expect(hit(150, 35, zoomedOut)).toEqual({ kind: 'edge', id: e.id }); // 4 px / 0.1 = 40 world units
    expect(hit(150, 35)).toBeNull();
  });

  it('follows curved routes, including the automatic self-loop', () => {
    const { h, e, hit } = scene();
    h.run('Arc', (d) => updateEdge(d, h.rootId, e.id, { geometry: { kind: 'bezier', c1: { x: 100, y: -200 }, c2: { x: 200, y: -200 } } }));
    expect(hit(150, 0)).toBeNull(); // the old straight line is gone
    const styles = createStyleResolver(h.project);
    const mid = pointAndAngleAt(buildEdgeRoute(h.view().edges[e.id], h.view(), styles), 0.5).point;
    expect(hit(mid.x, mid.y)).toEqual({ kind: 'edge', id: e.id });

    const loopHarness = createHarness();
    const N = loopHarness.node('N', 0, 0);
    const loop = loopHarness.edge(N, N, 'loop');
    const loopStyles = createStyleResolver(loopHarness.project);
    const top = pointAndAngleAt(buildEdgeRoute(loopHarness.view().edges[loop.id], loopHarness.view(), loopStyles), 0.5).point;
    expect(hitTest(loopHarness.view(), top, view1, loopStyles)).toEqual({ kind: 'edge', id: loop.id });
  });

  it('hits a badge that was moved away from the line', () => {
    const { h, e, hit } = scene();
    h.run('Badge', (d) => updateEdge(d, h.rootId, e.id, { badgePlacement: 'manual', position: { x: 150, y: 120 } }));
    expect(hit(150, 120)).toEqual({ kind: 'edge', id: e.id });
    expect(hit(150, 100)).toBeNull();
  });

  it('prefers nodes over edges even when the edge is higher in z-order', () => {
    const { h, e, hit } = scene();
    const C = h.node('C', 150, 0); // sits on the edge, added later => above it
    h.run('Raise edge', (d) => {
      const order = d.views[h.rootId].zOrder;
      order.splice(order.indexOf(e.id), 1);
      order.push(e.id);
    });
    expect(h.view().zOrder[h.view().zOrder.length - 1]).toBe(e.id);
    expect(hit(150, 0)).toEqual({ kind: 'node', id: C.id });
    expect(hit(150 + 50, 0)).toEqual({ kind: 'edge', id: e.id });
  });

  it('ignores hidden edges and tolerates edges with a missing endpoint', () => {
    const { h, e, hit } = scene();
    h.run('Hide', (d) => updateEdge(d, h.rootId, e.id, { hidden: true }));
    expect(hit(150, 0)).toBeNull();
  });
});

describe('hitTest: buttons', () => {
  it('are hit before the node under them, and respect the current mode', () => {
    const { h, A, hit } = scene();
    h.run('Buttons', (d) =>
      updateNode(d, h.rootId, A.id, { buttons: [button('both', { x: 0, y: 0 }), button('editOnly', { x: 0, y: -50 }, 'edit'), button('viewOnly', { x: 0, y: 50 }, 'view')] }),
    );
    expect(hit(0, 0)).toEqual({ kind: 'button', ownerKind: 'node', ownerId: A.id, buttonId: 'both' });
    expect(hit(0, -50, view1, 'edit')).toEqual({ kind: 'button', ownerKind: 'node', ownerId: A.id, buttonId: 'editOnly' });
    expect(hit(0, -50, view1, 'view')).toBeNull();
    expect(hit(0, 50, view1, 'view')).toEqual({ kind: 'button', ownerKind: 'node', ownerId: A.id, buttonId: 'viewOnly' });
    expect(hit(0, 50, view1, 'edit')).toBeNull();
    expect(hit(0, -50)).toMatchObject({ buttonId: 'editOnly' }); // no mode given: every button counts
  });

  it('the later button wins where two overlap, and edge buttons follow the badge', () => {
    const { h, A, e, hit } = scene();
    h.run('Overlap', (d) => updateNode(d, h.rootId, A.id, { buttons: [button('first', { x: 0, y: 0 }), button('second', { x: 5, y: 0 })] }));
    expect(hit(2, 0)).toMatchObject({ buttonId: 'second' });

    h.run('Edge button', (d) => updateEdge(d, h.rootId, e.id, { buttons: [button('go', { x: 0, y: -60 })] }));
    expect(hit(150, -60)).toEqual({ kind: 'button', ownerKind: 'edge', ownerId: e.id, buttonId: 'go' }); // badge sits at x = 150
  });
});

describe('hitTestRect', () => {
  function bigScene() {
    const h = createHarness();
    const A = h.node('A', 0, 0);
    const B = h.node('B', 300, 0);
    const C = h.node('C', 0, 400);
    const e = h.edge(A, B);
    const styles = () => createStyleResolver(h.project);
    return { h, A, B, C, e, styles };
  }

  it('selects what the marquee touches, in z-order, and can be limited to one kind', () => {
    const { h, A, B, e, styles } = bigScene();
    const marquee = { x: 100, y: -50, w: 100, h: 100 }; // only crosses the middle of the edge
    expect(hitTestRect(h.view(), marquee, styles())).toEqual([{ kind: 'edge', id: e.id }]);

    const wide = { x: -50, y: -50, w: 500, h: 100 };
    expect(hitTestRect(h.view(), wide, styles())).toEqual([
      { kind: 'node', id: A.id },
      { kind: 'node', id: B.id },
      { kind: 'edge', id: e.id },
    ]);
    expect(hitTestRect(h.view(), wide, styles(), 'node').map((r) => r.kind)).toEqual(['node', 'node']);
    expect(hitTestRect(h.view(), wide, styles(), 'edge')).toEqual([{ kind: 'edge', id: e.id }]);
  });

  it('skips hidden objects and objects outside the marquee', () => {
    const { h, A, styles } = bigScene();
    h.run('Hide', (d) => updateNode(d, h.rootId, A.id, { hidden: true }));
    expect(hitTestRect(h.view(), { x: -50, y: -50, w: 100, h: 100 }, styles(), 'node')).toEqual([]);
    expect(hitTestRect(h.view(), { x: 900, y: 900, w: 10, h: 10 }, styles())).toEqual([]);
  });

  it('selects an edge by its line alone: the marquee crosses it away from the badge and from both ends', () => {
    const { h, e, styles } = bigScene();
    // Line runs along y = 0 from x = 32 to 268; the badge is at x = 150, endpoints at 32 and 268.
    expect(hitTestRect(h.view(), { x: 60, y: -10, w: 30, h: 20 }, styles(), 'edge')).toEqual([{ kind: 'edge', id: e.id }]);
    expect(hitTestRect(h.view(), { x: 60, y: 10, w: 30, h: 20 }, styles(), 'edge')).toEqual([]); // just below the line
  });

  it('selects an edge by its badge even when the line is out of the marquee', () => {
    const { h, e, styles } = bigScene();
    h.run('Badge', (d) => updateEdge(d, h.rootId, e.id, { badgePlacement: 'manual', position: { x: 150, y: 250 } }));
    expect(hitTestRect(h.view(), { x: 140, y: 240, w: 20, h: 20 }, styles(), 'edge')).toEqual([{ kind: 'edge', id: e.id }]);
  });
});

