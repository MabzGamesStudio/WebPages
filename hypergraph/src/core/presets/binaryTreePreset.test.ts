import { describe, expect, it } from 'vitest';
import { expectInsertable } from '../testing/presetChecks';
import { binaryTreePreset } from './binaryTreePreset';

const at = { x: 0, y: 0 };

describe('binaryTreePreset', () => {
  it('builds a 3-level tree with the root at the top, parents centered over their children', () => {
    const { nodes } = binaryTreePreset.generate(binaryTreePreset.defaultConfig, at);
    expect(nodes.map((n) => n.name)).toEqual(['1', '2', '3', '4', '5', '6', '7']);
    expect(nodes.map((n) => n.position)).toEqual([
      { x: 0, y: -110 },
      { x: -80, y: 0 },
      { x: 80, y: 0 },
      { x: -120, y: 110 },
      { x: -40, y: 110 },
      { x: 40, y: 110 },
      { x: 120, y: 110 },
    ]);
  });

  it('connects each parent to its left child, then its right child', () => {
    const { nodes, edges } = binaryTreePreset.generate(binaryTreePreset.defaultConfig, at);
    expect(edges.map((e) => [nodes.find((n) => n.id === e.tail)?.name, nodes.find((n) => n.id === e.head)?.name])).toEqual([
      ['1', '2'], ['1', '3'], ['2', '4'], ['2', '5'], ['3', '6'], ['3', '7'],
    ]);
    expect(edges.map((e) => e.name)).toEqual(['1 → 2', '1 → 3', '2 → 4', '2 → 5', '3 → 6', '3 → 7']);
    expect(edges.every((e) => e.tags.length === 1 && e.tags[0] === 'tree-edge' && e.geometry.kind === 'straight')).toBe(true);
  });

  it('tags the root, the leaves and every node', () => {
    const { nodes } = binaryTreePreset.generate(binaryTreePreset.defaultConfig, at);
    expect(nodes.map((n) => n.tags)).toEqual([
      ['tree-node', 'tree-root'],
      ['tree-node'],
      ['tree-node'],
      ['tree-node', 'tree-leaf'],
      ['tree-node', 'tree-leaf'],
      ['tree-node', 'tree-leaf'],
      ['tree-node', 'tree-leaf'],
    ]);
  });

  it('puts the root at the left, with the levels running rightwards', () => {
    const { nodes } = binaryTreePreset.generate({ direction: 'right' }, at);
    expect(nodes.map((n) => n.position)).toEqual([
      { x: -110, y: 0 },
      { x: 0, y: -80 },
      { x: 0, y: 80 },
      { x: 110, y: -120 },
      { x: 110, y: -40 },
      { x: 110, y: 40 },
      { x: 110, y: 120 },
    ]);
  });

  it('honours both spacings and the origin', () => {
    const { nodes } = binaryTreePreset.generate({ depth: 2, siblingSpacing: 100, levelSpacing: 60 }, { x: 10, y: 20 });
    expect(nodes.map((n) => n.position)).toEqual([{ x: 10, y: -10 }, { x: -40, y: 50 }, { x: 60, y: 50 }]);
  });

  it('a one-level tree is a single node that is both root and leaf', () => {
    const { nodes, edges } = binaryTreePreset.generate({ depth: 1 }, { x: 4, y: 5 });
    expect(nodes).toHaveLength(1);
    expect(nodes[0].position).toEqual({ x: 4, y: 5 });
    expect(nodes[0].tags).toEqual(['tree-node', 'tree-root', 'tree-leaf']);
    expect(edges).toEqual([]);
  });

  it('a two-level tree is a root with two leaves', () => {
    const { nodes, edges } = binaryTreePreset.generate({ depth: 2 }, at);
    expect(nodes.map((n) => n.position)).toEqual([{ x: 0, y: -55 }, { x: -40, y: 55 }, { x: 40, y: 55 }]);
    expect(edges).toHaveLength(2);
  });

  it('has 2^depth - 1 nodes and one edge for every node but the root, at every depth', () => {
    for (let depth = 1; depth <= 10; depth += 1) {
      const { nodes, edges } = binaryTreePreset.generate({ depth }, at);
      expect(nodes, `depth ${depth}`).toHaveLength(2 ** depth - 1);
      expect(edges, `depth ${depth}`).toHaveLength(2 ** depth - 2);
      expect(nodes.filter((n) => n.tags.includes('tree-leaf')), `leaves at depth ${depth}`).toHaveLength(2 ** (depth - 1));
    }
  });

  it('keeps every parent centered between its children and above them', () => {
    const { nodes } = binaryTreePreset.generate({ depth: 5, siblingSpacing: 30, levelSpacing: 70 }, { x: 11, y: -3 });
    for (let parent = 1; 2 * parent + 1 <= nodes.length; parent += 1) {
      const p = nodes[parent - 1].position;
      const left = nodes[2 * parent - 1].position;
      const right = nodes[2 * parent].position;
      expect(p.x, `parent ${parent}`).toBeCloseTo((left.x + right.x) / 2, 9);
      expect(left.y).toBe(right.y);
      expect(left.y - p.y).toBe(70);
      expect(right.x - left.x).toBeGreaterThan(0);
    }
  });

  it('keeps the leaves one spacing apart and the whole tree centered on the origin', () => {
    const { nodes } = binaryTreePreset.generate({ depth: 4, siblingSpacing: 50, levelSpacing: 90 }, { x: 200, y: 300 });
    const leaves = nodes.slice(7);
    leaves.slice(1).forEach((leaf, index) => expect(leaf.position.x - leaves[index].position.x).toBe(50));
    const xs = nodes.map((n) => n.position.x);
    const ys = nodes.map((n) => n.position.y);
    expect((Math.min(...xs) + Math.max(...xs)) / 2).toBe(200);
    expect((Math.min(...ys) + Math.max(...ys)) / 2).toBe(300);
  });

  it('forces every setting into its allowed range', () => {
    expect(binaryTreePreset.generate({ depth: 0 }, at).nodes).toHaveLength(1);
    expect(binaryTreePreset.generate({ depth: 99 }, at).nodes).toHaveLength(1023);
    expect(binaryTreePreset.generate({ depth: 2.6 }, at).nodes).toHaveLength(7);
    expect(binaryTreePreset.generate({ depth: 2, siblingSpacing: 1 }, at).nodes[2].position.x).toBe(10);
    expect(binaryTreePreset.generate({ depth: 2, levelSpacing: 1 }, at).nodes[1].position.y).toBe(10);
    expect(binaryTreePreset.generate({ depth: 2, direction: 'sideways' }, at).nodes[0].position.x).toBe(0);
  });

  it('gives every node its own tags', () => {
    const { nodes } = binaryTreePreset.generate({ depth: 2 }, at);
    expect(nodes[1].tags).not.toBe(nodes[2].tags);
    nodes[1].tags.push('x');
    expect(nodes[2].tags).toEqual(['tree-node', 'tree-leaf']);
  });

  it('inserts trees of several shapes as valid, shape-checked, undoable content', () => {
    expectInsertable(binaryTreePreset.generate({ depth: 5 }, { x: 20, y: 20 }));
    expectInsertable(binaryTreePreset.generate({ depth: 4, direction: 'right' }, at));
    expectInsertable(binaryTreePreset.generate({ depth: 1 }, at));
  });
});
