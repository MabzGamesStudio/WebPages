import { describe, expect, it } from 'vitest';
import type { ObjectRef } from '../../types';
import { createEdgeBetween } from './factories';
import { createHarness } from '../testing/harness';
import { createTriggerHarness } from '../testing/triggerHarness';
import { expectInsertable } from '../testing/presetChecks';
import { DUPLICATE_OFFSET, planDuplicate } from './duplicate';
import { addEdge, addMany, createSubgraph, updateEdge, updateNode } from './mutations';
import { validateProject } from './validation';

const node = (id: string): ObjectRef => ({ kind: 'node', id });
const edge = (id: string): ObjectRef => ({ kind: 'edge', id });

/** A -> B -> C, with a parallel B -> C and a self-loop on A. */
function scene() {
  const h = createHarness();
  const A = h.node('A', 0, 0);
  const B = h.node('B', 100, 0);
  const C = h.node('C', 200, 50);
  const ab = h.edge(A, B, 'ab');
  const bc = h.edge(B, C, 'bc');
  const bc2 = h.edge(B, C, 'bc2');
  const loop = h.edge(A, A, 'loop');
  return { h, A, B, C, ab, bc, bc2, loop, plan: (refs: ObjectRef[], offset?: { x: number; y: number }) => planDuplicate(h.view(), refs, offset) };
}

describe('planDuplicate: ids', () => {
  it('gives edges their own edge_ ids too', () => {
    const { A, B, ab, plan } = scene();
    const { edges } = plan([node(A.id), node(B.id)]);
    expect(edges.map((e) => e.id).filter((id) => id !== ab.id)).toEqual(edges.map((e) => e.id));
    for (const edge of edges) expect(edge.id).toMatch(/^edge_[0-9a-f]{12}$/);
  });
});

describe('planDuplicate: nodes', () => {
  it('copies a node with fresh ids, offset 24 right and down, and every other field', () => {
    const { h, A, plan } = scene();
    h.run('Style', (d) => updateNode(d, h.rootId, A.id, { tags: ['hot'], appearance: { opacity: 0.5 }, locked: true, hidden: true }));
    const [copy] = plan([node(A.id)]).nodes;
    const original = h.view().nodes[A.id];
    expect(copy.id).not.toBe(A.id);
    expect(copy.id).toMatch(/^node_[0-9a-f]{12}$/);
    expect(copy.position).toEqual({ x: 24, y: 24 });
    expect(DUPLICATE_OFFSET).toEqual({ x: 24, y: 24 });
    expect({ ...copy, id: '', position: { x: 0, y: 0 } }).toEqual({ ...original, id: '', position: { x: 0, y: 0 } });
    expect(copy.tags).toEqual(['hot']);
    expect(copy.locked).toBe(true);
    expect(copy.hidden).toBe(true);
  });

  it('shares no objects with the original', () => {
    const { h, A, plan } = scene();
    h.run('Style', (d) => updateNode(d, h.rootId, A.id, { tags: ['x'], appearance: { size: { w: 10, h: 10 } } }));
    const [copy] = plan([node(A.id)]).nodes;
    const original = h.view().nodes[A.id];
    expect(copy.tags).not.toBe(original.tags);
    expect(copy.appearance).not.toBe(original.appearance);
    expect(copy.appearance.size).not.toBe(original.appearance.size);
    expect(copy.position).not.toBe(original.position);
    copy.tags.push('y');
    expect(original.tags).toEqual(['x']);
  });

  it('honours another offset, including none', () => {
    const { A, plan } = scene();
    expect(plan([node(A.id)], { x: -5, y: 7 }).nodes[0].position).toEqual({ x: -5, y: 7 });
    expect(plan([node(A.id)], { x: 0, y: 0 }).nodes[0].position).toEqual({ x: 0, y: 0 });
  });

  it('keeps the order of the view, whatever the order of the selection', () => {
    const { A, B, C, plan } = scene();
    expect(plan([node(C.id), node(A.id), node(B.id)]).nodes.map((n) => n.name)).toEqual(['A', 'B', 'C']);
  });

  it('copies each node once even when it is listed twice', () => {
    const { A, plan } = scene();
    expect(plan([node(A.id), node(A.id)]).nodes).toHaveLength(1);
  });

  it('gives every copy a different id', () => {
    const { A, B, C, plan } = scene();
    const { nodes, edges } = plan([node(A.id), node(B.id), node(C.id)]);
    const ids = [...nodes, ...edges].map((o) => o.id);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it('does not change the view', () => {
    const { h, A, B, plan } = scene();
    const before = h.project;
    plan([node(A.id), node(B.id)]);
    expect(h.project).toBe(before);
  });
});

describe('planDuplicate: connections', () => {
  it('copies the edges between the copied nodes, parallel edges and self-loops included, with the new ends', () => {
    const { A, B, C, plan } = scene();
    const { nodes, edges } = plan([node(A.id), node(B.id), node(C.id)]);
    const [a, b, c] = nodes;
    expect(edges.map((e) => [e.name, e.tail, e.head])).toEqual([
      ['ab', a.id, b.id],
      ['bc', b.id, c.id],
      ['bc2', b.id, c.id],
      ['loop', a.id, a.id],
    ]);
  });

  it('keeps the connections inside the set even when the edges are not selected', () => {
    const { A, B, plan } = scene();
    expect(plan([node(A.id), node(B.id)]).edges.map((e) => e.name)).toEqual(['ab', 'loop']);
  });

  it('leaves out edges that reach a node that is not copied, and does not report them when they were not selected', () => {
    const { A, plan } = scene();
    const result = plan([node(A.id)]);
    expect(result.edges.map((e) => e.name)).toEqual(['loop']);
    expect(result.skipped).toEqual([]);
  });

  it('skips a selected edge whose ends are not both copied, and reports it', () => {
    const { A, ab, plan } = scene();
    const result = plan([node(A.id), edge(ab.id)]);
    expect(result.edges.map((e) => e.name)).toEqual(['loop']);
    expect(result.skipped).toEqual([edge(ab.id)]);
  });

  it('copies nothing for an edge selected on its own', () => {
    const { ab, plan } = scene();
    const result = plan([edge(ab.id)]);
    expect(result.nodes).toEqual([]);
    expect(result.edges).toEqual([]);
    expect(result.skipped).toEqual([edge(ab.id)]);
  });

  it('puts the badge and the curve control points of a copied edge the same offset away', () => {
    const { h, A, B, ab, plan } = scene();
    h.run('Curve', (d) =>
      updateEdge(d, h.rootId, ab.id, { geometry: { kind: 'bezier', c1: { x: 10, y: -30 }, c2: { x: 90, y: -30 } }, position: { x: 50, y: -20 } }),
    );
    const [copy] = plan([node(A.id), node(B.id)]).edges;
    expect(copy.position).toEqual({ x: 74, y: 4 });
    expect(copy.geometry).toEqual({ kind: 'bezier', c1: { x: 34, y: -6 }, c2: { x: 114, y: -6 } });
    expect(h.view().edges[ab.id].geometry).toEqual({ kind: 'bezier', c1: { x: 10, y: -30 }, c2: { x: 90, y: -30 } }); // original untouched
  });

  it('moves a piecewise route too', () => {
    const { h, A, B, ab, plan } = scene();
    h.run('Route', (d) =>
      updateEdge(d, h.rootId, ab.id, {
        geometry: { kind: 'piecewise', segments: [{ kind: 'line', to: { x: 50, y: 40 } }, { kind: 'bezier', c1: { x: 60, y: 40 }, c2: { x: 70, y: 40 }, to: { x: 80, y: 0 } }] },
      } as never),
    );
    const [copy] = plan([node(A.id), node(B.id)], { x: 10, y: 10 }).edges;
    expect(copy.geometry).toEqual({
      kind: 'piecewise',
      segments: [{ kind: 'line', to: { x: 60, y: 50 } }, { kind: 'bezier', c1: { x: 70, y: 50 }, c2: { x: 80, y: 50 }, to: { x: 90, y: 10 } }],
    });
  });

  it('keeps edge data, tags and appearance', () => {
    const { h, A, B, ab, plan } = scene();
    h.run('Style', (d) => updateEdge(d, h.rootId, ab.id, { tags: ['road'], appearance: { line: { width: 5 } } }));
    const [copy] = plan([node(A.id), node(B.id)]).edges;
    expect(copy.tags).toEqual(['road']);
    expect(copy.appearance).toEqual({ line: { width: 5 } });
    expect(copy.tail).not.toBe(A.id);
  });
});

describe('planDuplicate: what is not copied', () => {
  it('skips portal nodes and reports them', () => {
    const h = createHarness();
    const owner = h.node('Owner');
    const outside = h.node('Outside', 300, 0);
    h.edge(outside, owner, 'in');
    let inner = '';
    h.run('Subgraph', (d) => {
      inner = createSubgraph(d, h.rootId, node(owner.id), 'Inside');
    });
    const portal = Object.values(h.view(inner).nodes).find((n) => n.portal);
    expect(portal).toBeDefined();
    const kept = h.node('Kept', 0, 0, inner);
    const result = planDuplicate(h.view(inner), [node(portal!.id), node(kept.id)]);
    expect(result.nodes.map((n) => n.name)).toEqual(['Kept']);
    expect(result.edges).toEqual([]);
    expect(result.skipped).toEqual([node(portal!.id)]);
  });

  it('copies a node that owns a subgraph without the subgraph, and says so', () => {
    const h = createHarness();
    const owner = h.node('Owner');
    h.run('Subgraph', (d) => void createSubgraph(d, h.rootId, node(owner.id), 'Inside'));
    const result = planDuplicate(h.view(), [node(owner.id)]);
    expect(result.nodes[0].subgraph).toBeNull();
    expect(result.withoutSubgraph).toEqual([node(owner.id)]);
  });

  it('does the same for an edge that owns a subgraph', () => {
    const { h, A, B, ab, plan } = scene();
    h.run('Subgraph', (d) => void createSubgraph(d, h.rootId, edge(ab.id), 'Inside'));
    const result = plan([node(A.id), node(B.id)]);
    expect(result.edges[0].subgraph).toBeNull();
    expect(result.withoutSubgraph).toEqual([edge(ab.id)]);
  });

  it('reports ids that are not in the view, and ignores the prototype chain', () => {
    const { plan } = scene();
    const result = plan([node('ghost'), edge('ghost'), node('constructor'), edge('toString')]);
    expect(result.nodes).toEqual([]);
    expect(result.skipped).toEqual([node('ghost'), node('constructor'), edge('ghost'), edge('toString')]);
  });

  it('an empty selection copies nothing', () => {
    const { plan } = scene();
    expect(plan([])).toEqual({ nodes: [], edges: [], skipped: [], withoutSubgraph: [] });
  });
});

describe('planDuplicate: data', () => {
  it('keeps data entries and their ids, so a trigger still points at its own script', () => {
    const t = createTriggerHarness();
    const { h } = t;
    const A = h.node('A');
    const scriptId = t.addScriptTrigger({ kind: 'node', id: A.id }, { kind: 'click' }, 'api.log(1)');
    const [copy] = planDuplicate(h.view(), [node(A.id)]).nodes;
    expect(copy.data).toEqual(h.view().nodes[A.id].data);
    expect(copy.data.map((entry) => entry.id)).toContain(scriptId);
    const binding = copy.data.find((entry) => entry.kind === 'trigger');
    expect(binding?.kind === 'trigger' && binding.binding.action).toEqual({ kind: 'runScript', scriptEntryId: scriptId, args: undefined });
  });
});

describe('planDuplicate: inserting the copies', () => {
  it('goes into the view as valid content, on top of the z-order, in one undo step', () => {
    const { h, A, B, C } = scene();
    const plan = planDuplicate(h.view(), [node(A.id), node(B.id), node(C.id)]);
    h.run('Duplicate', (d) => addMany(d, h.rootId, plan.nodes, plan.edges));
    expect(validateProject(h.project)).toEqual([]);
    expect(Object.keys(h.view().nodes)).toHaveLength(6);
    expect(Object.keys(h.view().edges)).toHaveLength(8);
    expect(h.view().zOrder.slice(-7)).toEqual([...plan.nodes, ...plan.edges].map((o) => o.id)); // on top, nodes before edges
    h.undo();
    expect(Object.keys(h.view().nodes)).toHaveLength(3);
    expect(Object.keys(h.view().edges)).toHaveLength(4);
  });

  it('copies can be duplicated again, and the originals stay as they were', () => {
    const { h, A, B } = scene();
    const first = planDuplicate(h.view(), [node(A.id), node(B.id)]);
    h.run('Duplicate', (d) => addMany(d, h.rootId, first.nodes, first.edges));
    const second = planDuplicate(h.view(), first.nodes.map((n) => node(n.id)));
    h.run('Duplicate again', (d) => addMany(d, h.rootId, second.nodes, second.edges));
    expect(second.nodes.map((n) => n.position)).toEqual([{ x: 48, y: 48 }, { x: 148, y: 24 + 24 }]);
    expect(h.view().nodes[A.id].position).toEqual({ x: 0, y: 0 });
    expect(validateProject(h.project)).toEqual([]);
  });

  it('every kind of copy passes the shared preset checks', () => {
    const { h, A, B, C } = scene();
    const plan = planDuplicate(h.view(), [node(A.id), node(B.id), node(C.id)]);
    expectInsertable({ nodes: plan.nodes, edges: plan.edges });
  });

  it('createEdgeBetween edges (the editor default) copy cleanly', () => {
    const h = createHarness();
    const A = h.node('A', 0, 0);
    const B = h.node('B', 10, 0);
    h.run('Edge', (d) => addEdge(d, h.rootId, createEdgeBetween(A, B, { name: 'e' })));
    const plan = planDuplicate(h.view(), [node(A.id), node(B.id)]);
    expect(plan.edges[0].position).toEqual({ x: 29, y: 24 });
  });
});
