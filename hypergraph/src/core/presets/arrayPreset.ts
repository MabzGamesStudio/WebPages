import type { GraphEdge, GraphNode, PresetDefinition, PresetFieldSchema, PresetResult, Vec2 } from '../../types';
import { booleanField, centeredPositions, defaultsOf, numberField, presetEdge, presetNode, resolveFields, stringField } from './presetHelpers';

const FIELDS: PresetFieldSchema[] = [
  { key: 'length', label: 'Length', type: 'number', default: 5, min: 1, max: 500, step: 1 },
  { key: 'cellSize', label: 'Cell size', type: 'number', default: 64, min: 8, max: 400 },
  { key: 'spacing', label: 'Spacing', type: 'number', default: 0, min: 0, max: 200 },
  {
    key: 'direction',
    label: 'Direction',
    type: 'select',
    default: 'horizontal',
    options: [
      { value: 'horizontal', label: 'Horizontal' },
      { value: 'vertical', label: 'Vertical' },
    ],
  },
  { key: 'showIndices', label: 'Show indices', type: 'boolean', default: true },
  { key: 'linkCells', label: 'Link each cell to the next with an edge', type: 'boolean', default: false },
];

/**
 * A row (or column) of square cells named "[0]", "[1]"... (tag `array-cell`). With `linkCells`,
 * each cell gets an edge to the next one (tag `array-link`). `showIndices: false` only hides the
 * label; the names stay.
 */
export const arrayPreset: PresetDefinition = {
  id: 'array',
  name: 'Array',
  description: 'A line of indexed cells.',
  fields: FIELDS,
  defaultConfig: defaultsOf(FIELDS),
  generate(config, origin): PresetResult {
    const settings = resolveFields(FIELDS, config);
    const length = numberField(settings, 'length');
    const cellSize = numberField(settings, 'cellSize');
    const pitch = cellSize + numberField(settings, 'spacing');
    const horizontal = stringField(settings, 'direction') === 'horizontal';
    const showIndices = booleanField(settings, 'showIndices');

    const points: Vec2[] = Array.from({ length }, (_, index) => (horizontal ? { x: index * pitch, y: 0 } : { x: 0, y: index * pitch }));
    const nodes: GraphNode[] = centeredPositions(points, origin).map((position, index) =>
      presetNode(position, `[${index}]`, {
        tags: ['array-cell'],
        appearance: { shape: 'rect', size: { w: cellSize, h: cellSize }, label: { visible: showIndices } },
      }),
    );

    const edges: GraphEdge[] = [];
    if (booleanField(settings, 'linkCells')) {
      for (let index = 0; index + 1 < nodes.length; index += 1) {
        edges.push(presetEdge(nodes[index], nodes[index + 1], { tags: ['array-link'] }));
      }
    }
    return { nodes, edges };
  },
};
