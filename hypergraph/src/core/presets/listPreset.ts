import type { GraphEdge, GraphNode, PresetDefinition, PresetFieldSchema, PresetResult, Vec2 } from '../../types';
import { bezierVia, booleanField, centeredPositions, defaultsOf, numberField, presetEdge, presetNode, resolveFields } from './presetHelpers';

const FIELDS: PresetFieldSchema[] = [
  { key: 'length', label: 'Length', type: 'number', default: 5, min: 1, max: 200, step: 1 },
  { key: 'spacing', label: 'Spacing', type: 'number', default: 120, min: 20, max: 600 },
  { key: 'doublyLinked', label: 'Doubly linked', type: 'boolean', default: false },
  { key: 'circular', label: 'Circular', type: 'boolean', default: false },
];

/** How far (world units) the control points of a doubly linked pair are pushed apart. */
export const LIST_BEND = 16;
/** How far the control points of the circular wrap-around arc sit above / below the chain. */
export const LIST_WRAP_DEPTH = 90;

/** Teardrop below a node: the mirror image of the automatic self-loop, which goes above. */
function loopBelow(at: Vec2): GraphEdge['geometry'] {
  return { kind: 'bezier', c1: { x: at.x + 38, y: at.y + 61 }, c2: { x: at.x - 38, y: at.y + 61 } };
}

/**
 * Linked list on a horizontal line: nodes "Node 1".."Node n" (tag `list-node`) joined by edges
 * tagged `next` (and `prev` when doubly linked). Edges are created link by link (next, then prev),
 * then the wrap-around edges.
 *
 * Doubly linked: the two edges of a pair bow apart (next above, prev below) so both stay visible.
 * Circular: the last node links back to the first by an arc (below the chain; above it, with the
 * prev arc below, when doubly linked). A one-node circular list gets self-loops.
 */
export const listPreset: PresetDefinition = {
  id: 'list',
  name: 'List',
  description: 'A linked list of nodes.',
  fields: FIELDS,
  defaultConfig: defaultsOf(FIELDS),
  generate(config, origin): PresetResult {
    const settings = resolveFields(FIELDS, config);
    const length = numberField(settings, 'length');
    const spacing = numberField(settings, 'spacing');
    const doubly = booleanField(settings, 'doublyLinked');
    const circular = booleanField(settings, 'circular');

    const points: Vec2[] = Array.from({ length }, (_, index) => ({ x: index * spacing, y: 0 }));
    const nodes: GraphNode[] = centeredPositions(points, origin).map((position, index) =>
      presetNode(position, `Node ${index + 1}`, { tags: ['list-node'] }),
    );

    const edges: GraphEdge[] = [];
    for (let index = 0; index + 1 < length; index += 1) {
      const from = nodes[index];
      const to = nodes[index + 1];
      if (!doubly) {
        edges.push(presetEdge(from, to, { tags: ['next'] }));
        continue;
      }
      edges.push(presetEdge(from, to, { tags: ['next'], geometry: bezierVia(from.position, to.position, { x: 0, y: -LIST_BEND }, 1 / 3, 2 / 3) }));
      edges.push(presetEdge(to, from, { tags: ['prev'], geometry: bezierVia(to.position, from.position, { x: 0, y: LIST_BEND }, 1 / 3, 2 / 3) }));
    }

    if (circular) {
      const first = nodes[0];
      const last = nodes[length - 1];
      if (length === 1) {
        edges.push(presetEdge(last, first, { tags: ['next'] })); // straight geometry on a self-edge = automatic loop above
        if (doubly) edges.push(presetEdge(first, last, { tags: ['prev'], geometry: loopBelow(first.position) }));
      } else {
        const wrapOffset = { x: 0, y: doubly ? -LIST_WRAP_DEPTH : LIST_WRAP_DEPTH };
        edges.push(presetEdge(last, first, { tags: ['next'], geometry: bezierVia(last.position, first.position, wrapOffset) }));
        if (doubly) {
          edges.push(presetEdge(first, last, { tags: ['prev'], geometry: bezierVia(first.position, last.position, { x: 0, y: LIST_WRAP_DEPTH }) }));
        }
      }
    }
    return { nodes, edges };
  },
};
