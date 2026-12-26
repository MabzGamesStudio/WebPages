/** Test helper: what every generated preset must satisfy, checked through the real mutation + history + schema pipeline. */
import { expect } from 'vitest';
import type { PresetResult, Project } from '../../types';
import { explainShapeProblems } from '../io/schema';
import { addMany, addSubgraphs } from '../model/mutations';
import { validateProject } from '../model/validation';
import { createHarness } from './harness';

/** Structural checks on a result alone (unique ids, edges between result nodes, finite positions). */
export function expectWellFormed({ nodes, edges }: PresetResult): void {
  const ids = [...nodes.map((n) => n.id), ...edges.map((e) => e.id)];
  expect(new Set(ids).size, 'ids are unique').toBe(ids.length);
  const nodeIds = new Set(nodes.map((n) => n.id));
  for (const node of nodes) {
    expect(node.kind).toBe('node');
    expect(Number.isFinite(node.position.x) && Number.isFinite(node.position.y), `position of ${node.name}`).toBe(true);
    expect(node.subgraph).toBeNull();
    expect(node.portal).toBeNull();
  }
  for (const edge of edges) {
    expect(edge.kind).toBe('edge');
    expect(nodeIds.has(edge.tail), `tail of ${edge.name}`).toBe(true);
    expect(nodeIds.has(edge.head), `head of ${edge.name}`).toBe(true);
    expect(Number.isFinite(edge.position.x) && Number.isFinite(edge.position.y), `badge position of ${edge.name}`).toBe(true);
  }
}

/**
 * Adds the result to an empty project the way the app does (addMany in one history step) and checks
 * the project is valid, passes the file-shape check and that one undo removes everything.
 * Returns the project after the insertion.
 */
export function expectInsertable(result: PresetResult): Project {
  expectWellFormed(result);
  const h = createHarness();
  h.run('Add preset', (draft) => {
    addMany(draft, h.rootId, result.nodes, result.edges);
    addSubgraphs(draft, h.rootId, result.subgraphs ?? []);
  });
  const inserted = h.project;
  expect(validateProject(inserted)).toEqual([]);
  expect(explainShapeProblems(inserted)).toEqual([]);
  expect(Object.keys(inserted.views[h.rootId].nodes)).toEqual(result.nodes.map((n) => n.id));
  expect(Object.keys(inserted.views[h.rootId].edges)).toEqual(result.edges.map((e) => e.id));
  h.undo();
  expect(Object.keys(h.view().nodes)).toEqual([]);
  expect(Object.keys(h.view().edges)).toEqual([]);
  return inserted;
}
