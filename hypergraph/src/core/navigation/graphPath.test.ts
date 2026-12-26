import { describe, expect, it } from 'vitest';
import { createHarness } from '../testing/harness';
import { addNode, createSubgraph, removeObjects } from '../model/mutations';
import { createNode } from '../model/factories';
import { createRootPath, enterSubgraph, exitSubgraph, findPathToView, jumpTo, pathLabels, sanitizePath } from './graphPath';

function nested() {
  const h = createHarness();
  const A = h.node('A');
  const B = h.node('B');
  const e = h.edge(A, B, 'link');
  let sA = '';
  let sE = '';
  h.run('Subgraph of A', (d) => {
    sA = createSubgraph(d, h.rootId, { kind: 'node', id: A.id });
  });
  const inner = createNode({ x: 0, y: 0 }, { name: 'inner' });
  h.run('Inner', (d) => addNode(d, sA, inner));
  h.run('Subgraph of inner', (d) => {
    sE = createSubgraph(d, sA, { kind: 'node', id: inner.id });
  });
  return { h, A, B, e, inner, sA, sE };
}

describe('graph path', () => {
  it('enters through nodes and edges, exits, and jumps back via breadcrumbs', () => {
    const { h, A, inner, sA, sE } = nested();
    let path = createRootPath(h.rootId);
    path = enterSubgraph(h.project, path, { kind: 'node', id: A.id });
    path = enterSubgraph(h.project, path, { kind: 'node', id: inner.id });
    expect(path.map((s) => s.viewId)).toEqual([h.rootId, sA, sE]);
    expect(pathLabels(h.project, path)).toEqual(['Root', 'A', 'inner']);

    expect(exitSubgraph(path).map((s) => s.viewId)).toEqual([h.rootId, sA]);
    expect(jumpTo(path, 0)).toHaveLength(1);
    expect(exitSubgraph(createRootPath(h.rootId))).toHaveLength(1); // never pops the root
  });

  it('stays put when the object has no subgraph', () => {
    const { h, B } = nested();
    const path = createRootPath(h.rootId);
    expect(enterSubgraph(h.project, path, { kind: 'node', id: B.id })).toBe(path);
  });

  it('finds the unique route to a nested view, and null for unowned views', () => {
    const { h, sA, sE } = nested();
    expect(findPathToView(h.project, sE)!.map((s) => s.viewId)).toEqual([h.rootId, sA, sE]);
    expect(findPathToView(h.project, h.rootId)).toHaveLength(1);
    expect(findPathToView(h.project, 'missing')).toBeNull();
  });

  it('sanitizes a stale path after the owner was deleted, and after undo it is valid again', () => {
    const { h, A, inner, sA } = nested();
    let path = createRootPath(h.rootId);
    path = enterSubgraph(h.project, path, { kind: 'node', id: A.id });
    path = enterSubgraph(h.project, path, { kind: 'node', id: inner.id });

    h.run('Delete A', (d) => removeObjects(d, h.rootId, [{ kind: 'node', id: A.id }]));
    expect(sanitizePath(h.project, path)).toEqual(createRootPath(h.rootId));

    h.undo();
    expect(sanitizePath(h.project, path).map((s) => s.viewId)).toEqual(path.map((s) => s.viewId));
    expect(h.project.views[sA]).toBeDefined();
  });
});
