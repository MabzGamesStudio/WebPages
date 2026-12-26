import { describe, expect, it } from 'vitest';
import { createStyleResolver } from '../appearance/resolve';
import { updateEdge, updateNode } from '../model/mutations';
import { createHarness } from '../testing/harness';
import { getBadgeBounds, getEdgeBounds, getNodeBounds, getObjectBounds, getViewBounds, unionRects } from './bounds';

describe('unionRects', () => {
  it('covers all rectangles and is null for none', () => {
    expect(unionRects([])).toBeNull();
    expect(unionRects([{ x: 0, y: 0, w: 10, h: 10 }, { x: 20, y: -5, w: 5, h: 5 }])).toEqual({ x: 0, y: -5, w: 25, h: 15 });
  });
});

describe('node bounds', () => {
  it('cover the shape plus half the stroke', () => {
    const h = createHarness();
    const A = h.node('A', 10, 20);
    const b = getNodeBounds(h.view().nodes[A.id], createStyleResolver(h.project));
    // 64x64 circle centered (10, 20), stroke width 2
    expect(b).toEqual({ x: 10 - 33, y: 20 - 33, w: 66, h: 66 });
  });

  it('grow to include the drop shadow, and ignore a stroke that is switched off', () => {
    const h = createHarness();
    const A = h.node('A', 0, 0);
    h.run('Style', (d) =>
      updateNode(d, h.rootId, A.id, {
        appearance: { stroke: { paint: { kind: 'none' } }, shadow: { enabled: true, blur: 4, offset: { x: 10, y: 10 } } },
      }),
    );
    const b = getNodeBounds(h.view().nodes[A.id], createStyleResolver(h.project));
    expect(b.x).toBe(-32); // no stroke on the left, shadow only reaches right/down
    expect(b.y).toBe(-32);
    expect(b.x + b.w).toBe(32 + 10 + 4);
    expect(b.y + b.h).toBe(32 + 10 + 4);
  });

  it('still cover the box of an invisible shape, and follow zoom for constant-size shapes', () => {
    const h = createHarness();
    const A = h.node('A', 0, 0);
    h.run('Invisible', (d) =>
      updateNode(d, h.rootId, A.id, { appearance: { shape: 'none', stroke: { width: 0 }, zoomScaling: { shape: false } } }),
    );
    const styles = createStyleResolver(h.project);
    expect(getNodeBounds(h.view().nodes[A.id], styles)).toEqual({ x: -32, y: -32, w: 64, h: 64 });
    expect(getNodeBounds(h.view().nodes[A.id], styles, 2)).toEqual({ x: -16, y: -16, w: 32, h: 32 });
  });
});

describe('edge bounds', () => {
  function pair() {
    const h = createHarness();
    const A = h.node('A', 0, 0);
    const B = h.node('B', 200, 0);
    const e = h.edge(A, B);
    return { h, e, styles: () => createStyleResolver(h.project) };
  }

  it('cover the route with line width and the arrow head', () => {
    const { h, e, styles } = pair();
    const b = getEdgeBounds(h.view().edges[e.id], h.view(), styles());
    // route runs x 32..168 on y = 0; the head triangle (14) is wider than half the line (1.5)
    expect(b.x).toBeCloseTo(32 - 14);
    expect(b.x + b.w).toBeCloseTo(168 + 14);
    expect(b.y).toBeCloseTo(-14);
    expect(b.h).toBeCloseTo(28);
  });

  it('include a badge that was moved away from the line', () => {
    const { h, e, styles } = pair();
    h.run('Move badge', (d) => updateEdge(d, h.rootId, e.id, { badgePlacement: 'manual', position: { x: 100, y: 300 } }));
    const b = getEdgeBounds(h.view().edges[e.id], h.view(), styles());
    expect(b.y + b.h).toBeCloseTo(300 + 5 + 1); // badge radius 5 + half stroke
    expect(getBadgeBounds(h.view().edges[e.id], h.view(), styles())).toEqual({ x: 94, y: 294, w: 12, h: 12 });
  });

  it('have no badge box when the badge shape is none', () => {
    const { h, e, styles } = pair();
    h.run('No badge', (d) => updateEdge(d, h.rootId, e.id, { appearance: { badge: { shape: 'none' } } }));
    expect(getBadgeBounds(h.view().edges[e.id], h.view(), styles())).toBeNull();
  });

  it('dispatch through getObjectBounds', () => {
    const { h, e, styles } = pair();
    const node = Object.values(h.view().nodes)[0];
    expect(getObjectBounds(node, h.view(), styles())).toEqual(getNodeBounds(node, styles()));
    expect(getObjectBounds(h.view().edges[e.id], h.view(), styles())).toEqual(getEdgeBounds(h.view().edges[e.id], h.view(), styles()));
  });
});

describe('view bounds', () => {
  it('cover every visible object and skip hidden ones', () => {
    const h = createHarness();
    const A = h.node('A', 0, 0);
    const B = h.node('B', 200, 0);
    const far = h.node('Far', 5000, 5000);
    h.edge(A, B);
    const styles = () => createStyleResolver(h.project);
    const withFar = getViewBounds(h.view(), styles())!;
    expect(withFar.x + withFar.w).toBeGreaterThan(5000);

    h.run('Hide far', (d) => updateNode(d, h.rootId, far.id, { hidden: true }));
    const without = getViewBounds(h.view(), styles())!;
    expect(without.x + without.w).toBeLessThan(300);
    expect(without.x).toBeLessThan(-30);
  });

  it('is null for an empty view', () => {
    const h = createHarness();
    expect(getViewBounds(h.view(), createStyleResolver(h.project))).toBeNull();
  });
});
