import { describe, expect, it } from 'vitest';
import { expectInsertable } from '../testing/presetChecks';
import { arrayPreset } from './arrayPreset';

const at = { x: 0, y: 0 };
const xs = (nodes: Array<{ position: { x: number } }>) => nodes.map((n) => n.position.x);
const ys = (nodes: Array<{ position: { y: number } }>) => nodes.map((n) => n.position.y);

describe('arrayPreset', () => {
  it('builds five 64px cells in a centered row by default', () => {
    const { nodes, edges } = arrayPreset.generate(arrayPreset.defaultConfig, at);
    expect(nodes.map((n) => n.name)).toEqual(['[0]', '[1]', '[2]', '[3]', '[4]']);
    expect(xs(nodes)).toEqual([-128, -64, 0, 64, 128]);
    expect(ys(nodes)).toEqual([0, 0, 0, 0, 0]);
    expect(edges).toEqual([]);
    for (const node of nodes) {
      expect(node.tags).toEqual(['array-cell']);
      expect(node.appearance).toEqual({ shape: 'rect', size: { w: 64, h: 64 }, label: { visible: true } });
    }
  });

  it('centers the row on the origin it is given', () => {
    const { nodes } = arrayPreset.generate(arrayPreset.defaultConfig, { x: 100, y: -40 });
    expect(xs(nodes)).toEqual([-28, 36, 100, 164, 228]);
    expect(ys(nodes)).toEqual([-40, -40, -40, -40, -40]);
  });

  it('centers an even number of cells between the two middle ones', () => {
    expect(xs(arrayPreset.generate({ length: 4 }, at).nodes)).toEqual([-96, -32, 32, 96]);
  });

  it('spaces cells by cell size plus spacing', () => {
    const { nodes } = arrayPreset.generate({ length: 3, cellSize: 20, spacing: 10 }, at);
    expect(xs(nodes)).toEqual([-30, 0, 30]);
    expect(nodes[0].appearance.size).toEqual({ w: 20, h: 20 });
  });

  it('can run vertically', () => {
    const { nodes } = arrayPreset.generate({ length: 3, direction: 'vertical' }, { x: 7, y: 0 });
    expect(xs(nodes)).toEqual([7, 7, 7]);
    expect(ys(nodes)).toEqual([-64, 0, 64]);
  });

  it('builds a single cell on the origin', () => {
    const { nodes, edges } = arrayPreset.generate({ length: 1, linkCells: true }, { x: 5, y: 6 });
    expect(nodes).toHaveLength(1);
    expect(nodes[0].position).toEqual({ x: 5, y: 6 });
    expect(edges).toEqual([]);
  });

  it('hides the index labels but keeps the names', () => {
    const { nodes } = arrayPreset.generate({ showIndices: false }, at);
    expect(nodes[2].name).toBe('[2]');
    expect(nodes[2].appearance.label).toEqual({ visible: false });
  });

  it('links each cell to the next one when asked', () => {
    const { nodes, edges } = arrayPreset.generate({ length: 4, linkCells: true }, at);
    expect(edges).toHaveLength(3);
    edges.forEach((edge, index) => {
      expect(edge.tail).toBe(nodes[index].id);
      expect(edge.head).toBe(nodes[index + 1].id);
      expect(edge.name).toBe(`[${index}] → [${index + 1}]`);
      expect(edge.tags).toEqual(['array-link']);
      expect(edge.geometry).toEqual({ kind: 'straight' });
      expect(edge.position).toEqual({
        x: (nodes[index].position.x + nodes[index + 1].position.x) / 2,
        y: 0,
      });
    });
  });

  it('forces every setting into its allowed range', () => {
    expect(arrayPreset.generate({ length: 0 }, at).nodes).toHaveLength(1);
    expect(arrayPreset.generate({ length: -4 }, at).nodes).toHaveLength(1);
    expect(arrayPreset.generate({ length: 9999 }, at).nodes).toHaveLength(500);
    expect(arrayPreset.generate({ length: 2.6 }, at).nodes).toHaveLength(3);
    expect(arrayPreset.generate({ length: Number.NaN }, at).nodes).toHaveLength(5);
    expect(arrayPreset.generate({ cellSize: 1 }, at).nodes[0].appearance.size).toEqual({ w: 8, h: 8 });
    expect(arrayPreset.generate({ cellSize: 9999 }, at).nodes[0].appearance.size).toEqual({ w: 400, h: 400 });
    expect(xs(arrayPreset.generate({ length: 2, cellSize: 10, spacing: -5 }, at).nodes)).toEqual([-5, 5]);
    expect(ys(arrayPreset.generate({ length: 2, direction: 'diagonal' }, at).nodes)).toEqual([0, 0]);
    expect(arrayPreset.generate({ showIndices: 'yes' as unknown as boolean }, at).nodes[0].appearance.label).toEqual({ visible: true });
  });

  it('uses defaults for a config with nothing in it, and ignores unknown keys', () => {
    expect(arrayPreset.generate({}, at).nodes).toHaveLength(5);
    expect(arrayPreset.generate({ colour: 'red' }, at).nodes).toHaveLength(5);
  });

  it('does not change the config it is given', () => {
    const config = { length: 99999, cellSize: 1 };
    arrayPreset.generate(config, at);
    expect(config).toEqual({ length: 99999, cellSize: 1 });
  });

  it('gives every node its own tags and appearance objects', () => {
    const { nodes } = arrayPreset.generate({ length: 2 }, at);
    expect(nodes[0].tags).not.toBe(nodes[1].tags);
    expect(nodes[0].appearance).not.toBe(nodes[1].appearance);
    expect(nodes[0].appearance.size).not.toBe(nodes[1].appearance.size);
    expect(nodes[0].appearance.label).not.toBe(nodes[1].appearance.label);
    nodes[0].tags.push('x');
    expect(nodes[1].tags).toEqual(['array-cell']);
  });

  it('creates new ids on every call but the same layout', () => {
    const first = arrayPreset.generate({ linkCells: true }, at);
    const second = arrayPreset.generate({ linkCells: true }, at);
    expect(first.nodes.map((n) => n.id)).not.toEqual(second.nodes.map((n) => n.id));
    expect(first.nodes.map((n) => n.position)).toEqual(second.nodes.map((n) => n.position));
  });

  it('inserts into a project as valid, shape-checked, undoable content', () => {
    expectInsertable(arrayPreset.generate({ length: 6, linkCells: true, direction: 'vertical', spacing: 8 }, { x: 40, y: 40 }));
    expectInsertable(arrayPreset.generate({ showIndices: false }, at));
  });
});
