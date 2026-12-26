import { describe, expect, it } from 'vitest';
import { expectInsertable } from '../testing/presetChecks';
import { matrixPreset } from './matrixPreset';

const at = { x: 0, y: 0 };

describe('matrixPreset', () => {
  it('builds a centered 3 x 3 grid of 56px cells, row by row, by default', () => {
    const { nodes, edges } = matrixPreset.generate(matrixPreset.defaultConfig, at);
    expect(nodes.map((n) => n.name)).toEqual(['[0,0]', '[0,1]', '[0,2]', '[1,0]', '[1,1]', '[1,2]', '[2,0]', '[2,1]', '[2,2]']);
    expect(nodes.map((n) => n.position)).toEqual([
      { x: -56, y: -56 }, { x: 0, y: -56 }, { x: 56, y: -56 },
      { x: -56, y: 0 }, { x: 0, y: 0 }, { x: 56, y: 0 },
      { x: -56, y: 56 }, { x: 0, y: 56 }, { x: 56, y: 56 },
    ]);
    expect(edges).toEqual([]);
    for (const node of nodes) {
      expect(node.tags).toEqual(['matrix-cell']);
      expect(node.appearance).toEqual({ shape: 'rect', size: { w: 56, h: 56 } });
    }
  });

  it('handles a grid that is not square, with rows and columns the right way round', () => {
    const { nodes } = matrixPreset.generate({ rows: 2, cols: 4, cellSize: 10 }, at);
    expect(nodes.map((n) => n.name)).toEqual(['[0,0]', '[0,1]', '[0,2]', '[0,3]', '[1,0]', '[1,1]', '[1,2]', '[1,3]']);
    expect(nodes.map((n) => n.position.x)).toEqual([-15, -5, 5, 15, -15, -5, 5, 15]);
    expect(nodes.map((n) => n.position.y)).toEqual([-5, -5, -5, -5, 5, 5, 5, 5]);
  });

  it('adds the spacing to the cell size and moves with the origin', () => {
    const { nodes } = matrixPreset.generate({ rows: 1, cols: 3, cellSize: 20, spacing: 10 }, { x: 100, y: 200 });
    expect(nodes.map((n) => n.position)).toEqual([{ x: 70, y: 200 }, { x: 100, y: 200 }, { x: 130, y: 200 }]);
  });

  it('links neighbours along each row when asked', () => {
    const { nodes, edges } = matrixPreset.generate({ rows: 2, cols: 3, rowEdges: true }, at);
    expect(edges).toHaveLength(4);
    expect(edges.map((e) => [nodes.findIndex((n) => n.id === e.tail), nodes.findIndex((n) => n.id === e.head)])).toEqual([
      [0, 1], [1, 2], [3, 4], [4, 5],
    ]);
    expect(edges.map((e) => e.name)).toEqual(['[0,0] → [0,1]', '[0,1] → [0,2]', '[1,0] → [1,1]', '[1,1] → [1,2]']);
    expect(edges.every((e) => e.tags.length === 1 && e.tags[0] === 'row-link')).toBe(true);
  });

  it('links neighbours along each column when asked', () => {
    const { nodes, edges } = matrixPreset.generate({ rows: 3, cols: 2, colEdges: true }, at);
    expect(edges).toHaveLength(4);
    expect(edges.map((e) => [nodes.findIndex((n) => n.id === e.tail), nodes.findIndex((n) => n.id === e.head)])).toEqual([
      [0, 2], [1, 3], [2, 4], [3, 5],
    ]);
    expect(edges.map((e) => e.name)).toEqual(['[0,0] → [1,0]', '[0,1] → [1,1]', '[1,0] → [2,0]', '[1,1] → [2,1]']);
    expect(edges.every((e) => e.tags[0] === 'column-link')).toBe(true);
  });

  it('creates all row links before any column link when both are on', () => {
    const { edges } = matrixPreset.generate({ rows: 3, cols: 3, rowEdges: true, colEdges: true }, at);
    expect(edges).toHaveLength(12);
    expect(edges.slice(0, 6).every((e) => e.tags[0] === 'row-link')).toBe(true);
    expect(edges.slice(6).every((e) => e.tags[0] === 'column-link')).toBe(true);
  });

  it('has nothing to link in a single row, column or cell', () => {
    expect(matrixPreset.generate({ rows: 1, cols: 4, colEdges: true }, at).edges).toEqual([]);
    expect(matrixPreset.generate({ rows: 4, cols: 1, rowEdges: true }, at).edges).toEqual([]);
    const one = matrixPreset.generate({ rows: 1, cols: 1, rowEdges: true, colEdges: true }, { x: 3, y: 4 });
    expect(one.nodes.map((n) => n.position)).toEqual([{ x: 3, y: 4 }]);
    expect(one.edges).toEqual([]);
    expect(matrixPreset.generate({ rows: 1, cols: 4, rowEdges: true }, at).edges).toHaveLength(3);
    expect(matrixPreset.generate({ rows: 4, cols: 1, colEdges: true }, at).edges).toHaveLength(3);
  });

  it('forces every setting into its allowed range', () => {
    expect(matrixPreset.generate({ rows: 0, cols: 0 }, at).nodes).toHaveLength(1);
    expect(matrixPreset.generate({ rows: 500, cols: 1 }, at).nodes).toHaveLength(100);
    expect(matrixPreset.generate({ rows: 1, cols: 500 }, at).nodes).toHaveLength(100);
    expect(matrixPreset.generate({ rows: 2.4, cols: 2.6 }, at).nodes).toHaveLength(6);
    expect(matrixPreset.generate({ rows: Number.NaN }, at).nodes).toHaveLength(9);
    expect(matrixPreset.generate({ cellSize: 2 }, at).nodes[0].appearance.size).toEqual({ w: 8, h: 8 });
    expect(matrixPreset.generate({ rows: 1, cols: 2, cellSize: 10, spacing: -9 }, at).nodes.map((n) => n.position.x)).toEqual([-5, 5]);
  });

  it('gives every cell its own objects', () => {
    const { nodes } = matrixPreset.generate({ rows: 2, cols: 2 }, at);
    expect(nodes[0].tags).not.toBe(nodes[1].tags);
    expect(nodes[0].appearance).not.toBe(nodes[3].appearance);
    expect(nodes[0].appearance.size).not.toBe(nodes[3].appearance.size);
  });

  it('inserts into a project as valid, shape-checked, undoable content', () => {
    expectInsertable(matrixPreset.generate({ rows: 4, cols: 5, rowEdges: true, colEdges: true, spacing: 6 }, { x: 10, y: -10 }));
  });
});
