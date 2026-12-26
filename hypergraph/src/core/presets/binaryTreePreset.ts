import type { GraphEdge, GraphNode, PresetDefinition, PresetFieldSchema, PresetResult, Vec2 } from '../../types';
import { centeredPositions, defaultsOf, numberField, presetEdge, presetNode, resolveFields, stringField } from './presetHelpers';

const FIELDS: PresetFieldSchema[] = [
  { key: 'depth', label: 'Depth (levels)', type: 'number', default: 3, min: 1, max: 10, step: 1 },
  { key: 'siblingSpacing', label: 'Spacing between neighbours in a level', type: 'number', default: 80, min: 20, max: 400 },
  { key: 'levelSpacing', label: 'Spacing between levels', type: 'number', default: 110, min: 20, max: 400 },
  {
    key: 'direction',
    label: 'Direction',
    type: 'select',
    default: 'down',
    options: [
      { value: 'down', label: 'Root at top' },
      { value: 'right', label: 'Root at left' },
    ],
  },
];

/**
 * Complete binary tree with `depth` levels (2^depth - 1 nodes). Nodes are named by their heap index
 * ("1" is the root, the children of "k" are "2k" and "2k+1") and created in that order, so the
 * node of heap index k is nodes[k - 1]. Tags: `tree-node` on all, plus `tree-root` / `tree-leaf`.
 * Edges run parent -> child (tag `tree-edge`), the left child first.
 *
 * Layout: the leaves are `siblingSpacing` apart and every parent is centered over its children;
 * levels are `levelSpacing` apart (downwards, or rightwards for "Root at left").
 */
export const binaryTreePreset: PresetDefinition = {
  id: 'binaryTree',
  name: 'Binary tree',
  description: 'A complete binary tree.',
  fields: FIELDS,
  defaultConfig: defaultsOf(FIELDS),
  generate(config, origin): PresetResult {
    const settings = resolveFields(FIELDS, config);
    const depth = numberField(settings, 'depth');
    const siblingSpacing = numberField(settings, 'siblingSpacing');
    const levelSpacing = numberField(settings, 'levelSpacing');
    const down = stringField(settings, 'direction') === 'down';

    const points: Vec2[] = [];
    for (let level = 0; level < depth; level += 1) {
      const span = 2 ** (depth - 1 - level); // leaves under one node of this level
      for (let index = 0; index < 2 ** level; index += 1) {
        const across = (index * span + span / 2) * siblingSpacing; // the middle of its span (a constant shift is removed by centering)
        const along = level * levelSpacing;
        points.push(down ? { x: across, y: along } : { x: along, y: across });
      }
    }

    const firstLeaf = 2 ** (depth - 1); // heap index of the first leaf
    const nodes: GraphNode[] = centeredPositions(points, origin).map((position, index) => {
      const heapIndex = index + 1;
      const tags = ['tree-node'];
      if (heapIndex === 1) tags.push('tree-root');
      if (heapIndex >= firstLeaf) tags.push('tree-leaf');
      return presetNode(position, String(heapIndex), { tags });
    });

    const edges: GraphEdge[] = [];
    for (let parent = 1; parent < firstLeaf; parent += 1) {
      for (const child of [2 * parent, 2 * parent + 1]) {
        edges.push(presetEdge(nodes[parent - 1], nodes[child - 1], { tags: ['tree-edge'] }));
      }
    }
    return { nodes, edges };
  },
};
