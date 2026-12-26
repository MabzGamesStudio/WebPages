import type { GraphEdge, GraphNode, PresetDefinition, PresetFieldSchema, PresetResult, Vec2 } from '../../types';
import { booleanField, centeredPositions, defaultsOf, numberField, presetEdge, presetNode, resolveFields } from './presetHelpers';

const FIELDS: PresetFieldSchema[] = [
  { key: 'rows', label: 'Rows', type: 'number', default: 3, min: 1, max: 100, step: 1 },
  { key: 'cols', label: 'Columns', type: 'number', default: 3, min: 1, max: 100, step: 1 },
  { key: 'cellSize', label: 'Cell size', type: 'number', default: 56, min: 8, max: 400 },
  { key: 'spacing', label: 'Spacing', type: 'number', default: 0, min: 0, max: 200 },
  { key: 'rowEdges', label: 'Link cells along each row', type: 'boolean', default: false },
  { key: 'colEdges', label: 'Link cells along each column', type: 'boolean', default: false },
];

/**
 * rows x cols grid of square cells named "[row,col]" (0-based, tag `matrix-cell`), created row by
 * row. Optional edges link each cell to its right neighbour (`row-link`, all rows first) and to the
 * neighbour below it (`column-link`).
 */
export const matrixPreset: PresetDefinition = {
  id: 'matrix',
  name: 'Matrix',
  description: 'A rows x columns grid of cells.',
  fields: FIELDS,
  defaultConfig: defaultsOf(FIELDS),
  generate(config, origin): PresetResult {
    const settings = resolveFields(FIELDS, config);
    const rows = numberField(settings, 'rows');
    const cols = numberField(settings, 'cols');
    const cellSize = numberField(settings, 'cellSize');
    const pitch = cellSize + numberField(settings, 'spacing');

    const points: Vec2[] = [];
    for (let row = 0; row < rows; row += 1) {
      for (let col = 0; col < cols; col += 1) points.push({ x: col * pitch, y: row * pitch });
    }
    const placed = centeredPositions(points, origin);
    const nodes: GraphNode[] = placed.map((position, index) =>
      presetNode(position, `[${Math.floor(index / cols)},${index % cols}]`, {
        tags: ['matrix-cell'],
        appearance: { shape: 'rect', size: { w: cellSize, h: cellSize } },
      }),
    );
    const cell = (row: number, col: number): GraphNode => nodes[row * cols + col];

    const edges: GraphEdge[] = [];
    if (booleanField(settings, 'rowEdges')) {
      for (let row = 0; row < rows; row += 1) {
        for (let col = 0; col + 1 < cols; col += 1) edges.push(presetEdge(cell(row, col), cell(row, col + 1), { tags: ['row-link'] }));
      }
    }
    if (booleanField(settings, 'colEdges')) {
      for (let row = 0; row + 1 < rows; row += 1) {
        for (let col = 0; col < cols; col += 1) edges.push(presetEdge(cell(row, col), cell(row + 1, col), { tags: ['column-link'] }));
      }
    }
    return { nodes, edges };
  },
};
