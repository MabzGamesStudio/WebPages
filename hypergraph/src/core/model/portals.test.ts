import { describe, expect, it } from 'vitest';
import { createHarness, portalsOf } from '../testing/harness';
import { createEdgeBetween, createNode } from './factories';
import {
  addEdge,
  addNode,
  createSubgraph,
  moveObjects,
  removeNode,
  removeObjects,
  removeView,
  setSubgraph,
  updateEdge,
  updateNode,
} from './mutations';
import { planPortalSync } from './portals';
import { repairProject, validateProject } from './validation';

/** A→B (e1), A→C (e2), C→A (e3), and a PARALLEL second A→B (e4). */
function scenario() {
  const h = createHarness();
  const A = h.node('A', 0, 0);
  const B = h.node('B', 200, 0);
  const C = h.node('C', 100, 150);
  const e1 = h.edge(A, B, 'e1');
  const e2 = h.edge(A, C, 'e2');
  const e3 = h.edge(C, A, 'e3');
  const e4 = h.edge(A, B, 'e4');
  return { h, A, B, C, e1, e2, e3, e4 };
}

describe('node subgraphs', () => {
  it('get one portal per connected edge, parallel edges included', () => {
    const { h, A, e1, e2, e3, e4 } = scenario();
    let subId = '';
    h.run('Create subgraph', (d) => {
      subId = createSubgraph(d, h.rootId, { kind: 'node', id: A.id });
    });

    const portals = portalsOf(h.project, subId);
    const outgoing = portals.filter((p) => p.portal!.role === 'outgoing').map((p) => p.portal!.represents).sort();
    const incoming = portals.filter((p) => p.portal!.role === 'incoming').map((p) => p.portal!.represents);

    expect(outgoing).toEqual([e1.id, e2.id, e4.id].sort()); // 3 outgoing edges -> 3 portals
    expect(incoming).toEqual([e3.id]);
    expect(portals).toHaveLength(4);
    expect(h.view(subId).zOrder).toHaveLength(4);
  });

  it('give a self-loop both an outgoing and an incoming portal', () => {
    const h = createHarness();
    const A = h.node('A');
    const loop = h.edge(A, A, 'loop');
    let subId = '';
    h.run('Create subgraph', (d) => {
      subId = createSubgraph(d, h.rootId, { kind: 'node', id: A.id });
    });
    const roles = portalsOf(h.project, subId).map((p) => `${p.portal!.role}:${p.portal!.represents}`).sort();
    expect(roles).toEqual([`incoming:${loop.id}`, `outgoing:${loop.id}`]);
  });

  it('gain a portal when an edge is added and lose it (plus attached inner edges) when it is deleted', () => {
    const { h, A, C, e2 } = scenario();
    let subId = '';
    h.run('Create subgraph', (d) => {
      subId = createSubgraph(d, h.rootId, { kind: 'node', id: A.id });
    });
    const before = portalsOf(h.project, subId).length;

    const e5 = h.edge(A, C, 'e5');
    expect(portalsOf(h.project, subId)).toHaveLength(before + 1);

    // Wire the e2 portal to a regular node inside the subgraph.
    const portalForE2 = portalsOf(h.project, subId).find((p) => p.portal!.represents === e2.id)!;
    const inner = createNode({ x: 0, y: 0 }, { name: 'inner' });
    h.run('Add inner', (d) => addNode(d, subId, inner));
    const innerEdge = createEdgeBetween(portalForE2, inner, { name: 'inside' });
    h.run('Add inner edge', (d) => addEdge(d, subId, innerEdge));
    expect(Object.keys(h.view(subId).edges)).toEqual([innerEdge.id]);

    h.run('Delete e2', (d) => removeObjects(d, h.rootId, [{ kind: 'edge', id: e2.id }]));
    expect(portalsOf(h.project, subId).map((p) => p.portal!.represents)).not.toContain(e2.id);
    expect(h.view(subId).edges).toEqual({}); // edge to the vanished portal is gone
    expect(h.view(subId).nodes[inner.id]).toBeDefined(); // regular nodes are untouched
    expect(portalsOf(h.project, subId).map((p) => p.portal!.represents)).toContain(e5.id);
  });

  it('refresh the derived portal name when the edge is renamed', () => {
    const { h, A, e1 } = scenario();
    let subId = '';
    h.run('Create subgraph', (d) => {
      subId = createSubgraph(d, h.rootId, { kind: 'node', id: A.id });
    });
    h.run('Rename', (d) => updateEdge(d, h.rootId, e1.id, { name: 'renamed' }));
    const portal = portalsOf(h.project, subId).find((p) => p.portal!.represents === e1.id)!;
    expect(portal.name).toContain('renamed');
  });

  it('lose their portals when unlinked from the owner', () => {
    const { h, A } = scenario();
    let subId = '';
    h.run('Create subgraph', (d) => {
      subId = createSubgraph(d, h.rootId, { kind: 'node', id: A.id });
    });
    h.run('Unlink', (d) => {
      setSubgraph(d, h.rootId, { kind: 'node', id: A.id }, null);
    });
    expect(portalsOf(h.project, subId)).toHaveLength(0);
    expect(h.project.views[subId]).toBeDefined(); // the view itself is kept
  });
});

describe('edge subgraphs', () => {
  it('get a tail portal and a head portal for the edge endpoints', () => {
    const { h, A, B, e1 } = scenario();
    let subId = '';
    h.run('Create subgraph', (d) => {
      subId = createSubgraph(d, h.rootId, { kind: 'edge', id: e1.id });
    });
    const portals = portalsOf(h.project, subId);
    expect(portals).toHaveLength(2);
    expect(portals.find((p) => p.portal!.role === 'edgeTail')!.portal!.represents).toBe(A.id);
    expect(portals.find((p) => p.portal!.role === 'edgeHead')!.portal!.represents).toBe(B.id);
  });

  it('re-point the SAME portal nodes when the edge is retargeted (attached edges survive)', () => {
    const { h, C, e1 } = scenario();
    let subId = '';
    h.run('Create subgraph', (d) => {
      subId = createSubgraph(d, h.rootId, { kind: 'edge', id: e1.id });
    });
    const headPortal = portalsOf(h.project, subId).find((p) => p.portal!.role === 'edgeHead')!;
    const inner = createNode({ x: 0, y: 0 }, { name: 'inner' });
    h.run('Add inner', (d) => addNode(d, subId, inner));
    const innerEdge = createEdgeBetween(inner, headPortal, { name: 'to head' });
    h.run('Add inner edge', (d) => addEdge(d, subId, innerEdge));

    h.run('Retarget', (d) => updateEdge(d, h.rootId, e1.id, { head: C.id }));

    const after = portalsOf(h.project, subId).find((p) => p.portal!.role === 'edgeHead')!;
    expect(after.id).toBe(headPortal.id);
    expect(after.portal!.represents).toBe(C.id);
    expect(h.view(subId).edges[innerEdge.id]).toBeDefined();
  });
});

describe('portal protection', () => {
  it('cannot be deleted, moved-around settings aside', () => {
    const { h, A } = scenario();
    let subId = '';
    h.run('Create subgraph', (d) => {
      subId = createSubgraph(d, h.rootId, { kind: 'node', id: A.id });
    });
    const portal = portalsOf(h.project, subId)[0];
    const count = portalsOf(h.project, subId).length;

    let single = true;
    let batch: ReturnType<typeof removeObjects> | undefined;
    h.run('Try delete', (d) => {
      single = removeNode(d, subId, portal.id);
      batch = removeObjects(d, subId, [{ kind: 'node', id: portal.id }]);
    });

    expect(single).toBe(false);
    expect(batch!.skipped).toEqual([{ kind: 'node', id: portal.id }]);
    expect(batch!.removed).toEqual([]);
    expect(portalsOf(h.project, subId)).toHaveLength(count);
  });

  it('cannot be re-pointed or have derived fields overwritten through updateNode', () => {
    const { h, A } = scenario();
    let subId = '';
    h.run('Create subgraph', (d) => {
      subId = createSubgraph(d, h.rootId, { kind: 'node', id: A.id });
    });
    const portal = portalsOf(h.project, subId)[0];
    h.run('Tamper', (d) => updateNode(d, subId, portal.id, { name: 'hacked', portal: null as never, subgraph: 'x', position: { x: 7, y: 8 } }));
    const after = h.view(subId).nodes[portal.id];
    expect(after.portal).toEqual(portal.portal);
    expect(after.name).toBe(portal.name);
    expect(after.subgraph).toBeNull();
    expect(after.position).toEqual({ x: 7, y: 8 }); // ordinary fields (position) are still editable
  });
});

describe('undo / redo', () => {
  it('treats creating a subgraph and its portals as ONE step', () => {
    const { h, A } = scenario();
    const viewsBefore = Object.keys(h.project.views).length;
    let subId = '';
    h.run('Create subgraph', (d) => {
      subId = createSubgraph(d, h.rootId, { kind: 'node', id: A.id });
    });
    const portalIds = portalsOf(h.project, subId).map((p) => p.id).sort();
    expect(portalIds.length).toBeGreaterThan(0);

    h.undo();
    expect(Object.keys(h.project.views)).toHaveLength(viewsBefore);
    expect(h.project.views[h.rootId].nodes[A.id].subgraph).toBeNull();

    h.redo();
    expect(portalsOf(h.project, subId).map((p) => p.id).sort()).toEqual(portalIds); // same ids come back
  });

  it('undoes an edge deletion together with the portal cleanup it caused', () => {
    const { h, A, e2 } = scenario();
    let subId = '';
    h.run('Create subgraph', (d) => {
      subId = createSubgraph(d, h.rootId, { kind: 'node', id: A.id });
    });
    const count = portalsOf(h.project, subId).length;
    h.run('Delete e2', (d) => removeObjects(d, h.rootId, [{ kind: 'edge', id: e2.id }]));
    expect(portalsOf(h.project, subId)).toHaveLength(count - 1);
    h.undo();
    expect(portalsOf(h.project, subId)).toHaveLength(count);
  });
});

describe('deleting owners', () => {
  it('removes the whole subgraph tree with the node', () => {
    const { h, A, B } = scenario();
    let s1 = '';
    let s2 = '';
    h.run('Create subgraph', (d) => {
      s1 = createSubgraph(d, h.rootId, { kind: 'node', id: A.id });
    });
    const inner = createNode({ x: 0, y: 0 }, { name: 'inner' });
    h.run('Add inner', (d) => addNode(d, s1, inner));
    h.run('Nested subgraph', (d) => {
      s2 = createSubgraph(d, s1, { kind: 'node', id: inner.id });
    });
    expect(h.project.views[s2]).toBeDefined();

    h.run('Delete A', (d) => removeObjects(d, h.rootId, [{ kind: 'node', id: A.id }]));
    expect(h.project.views[s1]).toBeUndefined();
    expect(h.project.views[s2]).toBeUndefined();
    expect(h.project.views[h.rootId].nodes[B.id]).toBeDefined();
    expect(Object.keys(h.view().edges)).toEqual([]); // every edge touched A
    expect(validateProject(h.project)).toEqual([]);
  });

  it('cascades portal fixes into nested subgraphs (fixed point)', () => {
    const { h, A, e2 } = scenario();
    let s1 = '';
    let s2 = '';
    h.run('Create subgraph', (d) => {
      s1 = createSubgraph(d, h.rootId, { kind: 'node', id: A.id });
    });
    const inner = createNode({ x: 0, y: 0 }, { name: 'inner' });
    h.run('Add inner', (d) => addNode(d, s1, inner));
    const portalE2 = portalsOf(h.project, s1).find((p) => p.portal!.represents === e2.id)!;
    h.run('Wire portal to inner', (d) => addEdge(d, s1, createEdgeBetween(portalE2, inner, { name: 'w' })));
    h.run('Nested subgraph', (d) => {
      s2 = createSubgraph(d, s1, { kind: 'node', id: inner.id });
    });
    expect(portalsOf(h.project, s2)).toHaveLength(1); // 'inner' has one incoming edge

    h.run('Delete e2', (d) => removeObjects(d, h.rootId, [{ kind: 'edge', id: e2.id }]));
    expect(portalsOf(h.project, s2)).toHaveLength(0); // inner lost its edge -> its portal is gone too
  });

  it('removes the subgraph with an edge and with removeView', () => {
    const { h, e1, A } = scenario();
    let sEdge = '';
    let sNode = '';
    h.run('Edge subgraph', (d) => {
      sEdge = createSubgraph(d, h.rootId, { kind: 'edge', id: e1.id });
      sNode = createSubgraph(d, h.rootId, { kind: 'node', id: A.id });
    });
    h.run('Delete e1', (d) => removeObjects(d, h.rootId, [{ kind: 'edge', id: e1.id }]));
    expect(h.project.views[sEdge]).toBeUndefined();

    h.run('Remove view', (d) => removeView(d, sNode));
    expect(h.project.views[sNode]).toBeUndefined();
    expect(h.view().nodes[A.id].subgraph).toBeNull();
  });
});

describe('subgraph linking rules', () => {
  it('rejects the root, views owned elsewhere, and cycles', () => {
    const { h, A, B } = scenario();
    let sA = '';
    let sB = '';
    h.run('Subgraphs', (d) => {
      sA = createSubgraph(d, h.rootId, { kind: 'node', id: A.id });
      sB = createSubgraph(d, h.rootId, { kind: 'node', id: B.id });
    });
    const results: Array<{ ok: boolean; reason?: string }> = [];
    h.run('Bad links', (d) => {
      results.push(setSubgraph(d, h.rootId, { kind: 'node', id: B.id }, h.rootId)); // root
      results.push(setSubgraph(d, h.rootId, { kind: 'node', id: B.id }, sA)); // owned by A
    });
    expect(results.map((r) => r.ok)).toEqual([false, false]);

    // cycle: put a node inside sA, then try to make sA its subgraph
    const inner = createNode({ x: 0, y: 0 }, { name: 'inner' });
    h.run('Inner', (d) => addNode(d, sA, inner));
    let cycle: { ok: boolean } | undefined;
    h.run('Cycle', (d) => {
      cycle = setSubgraph(d, sA, { kind: 'node', id: inner.id }, sA);
    });
    expect(cycle!.ok).toBe(false);
    expect(sB).not.toBe(sA);
  });
});

describe('moving', () => {
  it('moves curve control points with an edge only when the edge or both endpoints move', () => {
    const { h, A, B, C, e1 } = scenario();
    h.run('Curve', (d) => updateEdge(d, h.rootId, e1.id, { geometry: { kind: 'bezier', c1: { x: 10, y: 10 }, c2: { x: 20, y: 20 } } }));

    h.run('Move A only', (d) => moveObjects(d, h.rootId, [{ kind: 'node', id: A.id }], { x: 5, y: 0 }));
    expect(h.view().edges[e1.id].geometry).toEqual({ kind: 'bezier', c1: { x: 10, y: 10 }, c2: { x: 20, y: 20 } });

    h.run('Move A and B', (d) =>
      moveObjects(d, h.rootId, [{ kind: 'node', id: A.id }, { kind: 'node', id: B.id }], { x: 5, y: 0 }),
    );
    expect(h.view().edges[e1.id].geometry).toEqual({ kind: 'bezier', c1: { x: 15, y: 10 }, c2: { x: 25, y: 20 } });
    expect(h.view().nodes[C.id].position).toEqual({ x: 100, y: 150 });
  });
});

describe('validation and repair', () => {
  it('reports a clean project as valid after any sequence of edits', () => {
    const { h, A, e1 } = scenario();
    h.run('Subgraphs', (d) => {
      createSubgraph(d, h.rootId, { kind: 'node', id: A.id });
      createSubgraph(d, h.rootId, { kind: 'edge', id: e1.id });
    });
    expect(validateProject(h.project)).toEqual([]);
    expect(planPortalSync(h.project)).toEqual([]);
  });

  it('detects and repairs dangling endpoints, bad subgraph links and missing portals', () => {
    const { h, A, e1 } = scenario();
    let sA = '';
    h.run('Subgraph', (d) => {
      sA = createSubgraph(d, h.rootId, { kind: 'node', id: A.id });
    });

    const broken = structuredClone(h.project);
    broken.views[h.rootId].nodes[A.id].subgraph = 'nope';
    broken.views[h.rootId].edges[e1.id].head = 'ghost';
    broken.views[sA].zOrder.push('ghost');

    const codes = validateProject(broken).map((i) => i.code);
    expect(codes).toContain('dangling-subgraph');
    expect(codes).toContain('dangling-edge-endpoint');
    expect(codes).toContain('invalid-zorder');

    const { project: fixed } = repairProject(broken);
    expect(validateProject(fixed).filter((i) => i.severity === 'error')).toEqual([]);
    expect(fixed.views[h.rootId].edges[e1.id]).toBeUndefined();
    expect(portalsOf(fixed, sA)).toHaveLength(0); // A is no longer linked, so its old portals are gone
  });

  it('flags and fixes duplicate ids across views', () => {
    const { h, A } = scenario();
    const second = structuredClone(h.project);
    const extraView = { ...structuredClone(second.views[h.rootId]), id: 'view_extra', name: 'Extra' };
    second.views.view_extra = extraView; // same node/edge ids as root -> duplicates
    expect(validateProject(second).some((i) => i.code === 'duplicate-id')).toBe(true);
    const { project: fixed } = repairProject(second);
    expect(validateProject(fixed).filter((i) => i.severity === 'error')).toEqual([]);
    expect(A.id in fixed.views[h.rootId].nodes).toBe(true);
  });
});
