import { describe, expect, it } from 'vitest';
import type { NodeAppearance } from '../../types';
import { createHarness, portalsOf } from '../testing/harness';
import { createSubgraph, resetAppearance, updateEdge, updateNode } from '../model/mutations';
import { setTagStyle } from '../registry/projectRegistry';
import { applyAnimationOverrides, resolveEdgeAppearance, resolveNodeAppearance } from './resolve';

describe('appearance cascade', () => {
  it('returns the project default itself when an object has no overrides', () => {
    const h = createHarness();
    const A = h.node('A');
    const resolved = resolveNodeAppearance(h.view().nodes[A.id], h.project);
    expect(resolved).toBe(h.project.settings.defaultNodeAppearance);
  });

  it('layers defaults < tag styles (in tag order) < the object itself', () => {
    const h = createHarness();
    const A = h.node('A');
    h.run('Styles', (d) => {
      setTagStyle(d, 'warm', { node: { shape: 'diamond', size: { w: 100, h: 100 }, opacity: 0.5 } });
      setTagStyle(d, 'cool', { node: { shape: 'star', opacity: 0.25 } });
      updateNode(d, h.rootId, A.id, { tags: ['warm', 'cool'], appearance: { opacity: 0.9 } });
    });
    const r = resolveNodeAppearance(h.view().nodes[A.id], h.project);
    expect(r.shape).toBe('star'); // later tag wins over earlier tag
    expect(r.size).toEqual({ w: 100, h: 100 }); // only the first tag sets it
    expect(r.opacity).toBe(0.9); // the object's own value beats every tag
    expect(r.stroke).toEqual(h.project.settings.defaultNodeAppearance.stroke); // untouched -> default
  });

  it('propagates changes of the project defaults to objects that did not override the value', () => {
    const h = createHarness();
    const A = h.node('A');
    const B = h.node('B');
    h.run('Pin B', (d) => updateNode(d, h.rootId, B.id, { appearance: { fill: { kind: 'solid', color: '#00ff00' } } }));
    h.run('New default', (d) => {
      d.settings.defaultNodeAppearance.fill = { kind: 'solid', color: '#ff00ff' };
    });
    expect(resolveNodeAppearance(h.view().nodes[A.id], h.project).fill).toEqual({ kind: 'solid', color: '#ff00ff' });
    expect(resolveNodeAppearance(h.view().nodes[B.id], h.project).fill).toEqual({ kind: 'solid', color: '#00ff00' });
  });

  it('replaces a whole paint when the variant changes, leaving no stale fields', () => {
    const h = createHarness();
    const A = h.node('A');
    h.run('Gradient tag', (d) => {
      setTagStyle(d, 'fancy', {
        node: { fill: { kind: 'gradient', gradient: { kind: 'linear', angleDeg: 90, stops: [{ offset: 0, color: '#000' }, { offset: 1, color: '#fff' }] } } },
      });
      updateNode(d, h.rootId, A.id, { tags: ['fancy'] });
    });
    const fromTag = resolveNodeAppearance(h.view().nodes[A.id], h.project).fill;
    expect(fromTag.kind).toBe('gradient');
    expect(fromTag).not.toHaveProperty('color');

    h.run('Own solid', (d) => updateNode(d, h.rootId, A.id, { appearance: { fill: { kind: 'solid', color: '#123456' } } }));
    const own = resolveNodeAppearance(h.view().nodes[A.id], h.project).fill;
    expect(own).toEqual({ kind: 'solid', color: '#123456' });
  });

  it('reuses the cached result until something it depends on changes', () => {
    const h = createHarness();
    const A = h.node('A');
    h.run('Tag', (d) => {
      setTagStyle(d, 't', { node: { shape: 'diamond' } });
      updateNode(d, h.rootId, A.id, { tags: ['t'], appearance: { opacity: 0.5 } });
    });
    const first = resolveNodeAppearance(h.view().nodes[A.id], h.project);
    expect(resolveNodeAppearance(h.view().nodes[A.id], h.project)).toBe(first);

    h.run('Restyle tag', (d) => setTagStyle(d, 't', { node: { shape: 'hexagon' } }));
    const second = resolveNodeAppearance(h.view().nodes[A.id], h.project);
    expect(second).not.toBe(first);
    expect(second.shape).toBe('hexagon');
  });

  it('resolves edges the same way, including the badge', () => {
    const h = createHarness();
    const A = h.node('A');
    const B = h.node('B');
    const e = h.edge(A, B);
    h.run('Style', (d) => {
      setTagStyle(d, 'bold', { edge: { line: { width: 9 } } });
      updateEdge(d, h.rootId, e.id, { tags: ['bold'], appearance: { badge: { size: { w: 30, h: 30 } }, hitPadding: 20 } });
    });
    const r = resolveEdgeAppearance(h.view().edges[e.id], h.project);
    expect(r.line.width).toBe(9);
    expect(r.line.cap).toBe('round'); // default survives next to the tag's partial line style
    expect(r.badge.size).toEqual({ w: 30, h: 30 });
    expect(r.badge.shape).toBe('circle');
    expect(r.hitPadding).toBe(20);
  });
});

describe('portal look', () => {
  it('comes from the shared "portal" tag style, which an explicit override still beats', () => {
    const h = createHarness();
    const A = h.node('A');
    const B = h.node('B');
    h.edge(A, B);
    let subId = '';
    h.run('Subgraph', (d) => {
      subId = createSubgraph(d, h.rootId, { kind: 'node', id: A.id });
    });
    const portal = portalsOf(h.project, subId)[0];
    expect(portal.appearance).toEqual({}); // nothing stored on the node itself
    expect(resolveNodeAppearance(portal, h.project).shape).toBe('hexagon');
    expect(resolveNodeAppearance(portal, h.project).stroke.dash).toBe('dashed');

    h.run('Restyle all portals', (d) => setTagStyle(d, 'portal', { node: { shape: 'diamond' } }));
    expect(resolveNodeAppearance(h.view(subId).nodes[portal.id], h.project).shape).toBe('diamond');

    h.run('Pin one', (d) => updateNode(d, subId, portal.id, { appearance: { shape: 'star' } }));
    expect(resolveNodeAppearance(h.view(subId).nodes[portal.id], h.project).shape).toBe('star');
  });
});

describe('resetAppearance', () => {
  it('removes explicit overrides so the object inherits again, pruning empty branches', () => {
    const h = createHarness();
    const A = h.node('A');
    h.run('Style', (d) =>
      updateNode(d, h.rootId, A.id, {
        appearance: { fill: { kind: 'solid', color: '#abcdef' }, label: { style: { color: '#111111', fontSize: 30 } }, opacity: 0.4 },
      }),
    );
    h.run('Reset color', (d) => resetAppearance(d, h.rootId, [{ kind: 'node', id: A.id }], ['label.style.color', 'fill']));
    expect(h.view().nodes[A.id].appearance).toEqual({ label: { style: { fontSize: 30 } }, opacity: 0.4 });

    h.run('Reset font size', (d) => resetAppearance(d, h.rootId, [{ kind: 'node', id: A.id }], ['label.style.fontSize']));
    expect(h.view().nodes[A.id].appearance).toEqual({ opacity: 0.4 }); // label/style pruned

    h.run('Reset all', (d) => resetAppearance(d, h.rootId, [{ kind: 'node', id: A.id }]));
    expect(h.view().nodes[A.id].appearance).toEqual({});
    expect(resolveNodeAppearance(h.view().nodes[A.id], h.project).opacity).toBe(1);
  });
});

describe('animation overrides', () => {
  const h = createHarness();
  const A = h.node('A');
  const B = h.node('B');
  const e = h.edge(A, B);
  const node = resolveNodeAppearance(h.view().nodes[A.id], h.project);
  const edge = resolveEdgeAppearance(h.view().edges[e.id], h.project);

  it('applies sampled values without touching the input', () => {
    const before = structuredClone(node);
    const out = applyAnimationOverrides(node, {
      opacity: 0.3,
      fill: { kind: 'solid', color: '#ff0000' },
      'label.template': 'hello',
      'image.src': 'data:image/png;base64,AAAA',
    });
    expect(out.opacity).toBe(0.3);
    expect(out.fill).toEqual({ kind: 'solid', color: '#ff0000' });
    expect(out.label.template).toBe('hello');
    expect(out.label.style).toBe(node.label.style); // untouched branches are shared, not cloned
    expect(out.image.src).toBe('data:image/png;base64,AAAA');
    expect(node).toEqual(before);
  });

  it('returns the same object when there is nothing to apply', () => {
    expect(applyAnimationOverrides(node, {})).toBe(node);
  });

  it('ignores unknown paths, wrong types, non-finite numbers and forbidden keys', () => {
    const out: NodeAppearance = applyAnimationOverrides(node, {
      nope: 1,
      opacity: 'half',
      size: 5,
      'stroke.width': Number.NaN,
      '__proto__.polluted': true,
      'constructor.prototype.polluted': true,
    });
    expect(out).toEqual(node);
    expect(({} as Record<string, unknown>).polluted).toBeUndefined();
  });

  it('maps bare line-ish paths onto the line for edges and reaches the badge explicitly', () => {
    const out = applyAnimationOverrides(edge, {
      opacity: 0.2,
      'shadow.blur': 20,
      'line.width': 11,
      'badge.label.template': 'tick',
      'tailHead.size': 30,
    });
    expect(out.line.opacity).toBe(0.2);
    expect(out.line.shadow.blur).toBe(20);
    expect(out.line.width).toBe(11);
    expect(out.badge.label.template).toBe('tick');
    expect(out.tailHead.size).toBe(30);
    expect(edge.line.width).toBe(3);
  });

  it('is applied by the resolvers', () => {
    const resolved = resolveNodeAppearance(h.view().nodes[A.id], h.project, { opacity: 0.1 });
    expect(resolved.opacity).toBe(0.1);
    expect(resolveNodeAppearance(h.view().nodes[A.id], h.project).opacity).toBe(1);
  });
});
