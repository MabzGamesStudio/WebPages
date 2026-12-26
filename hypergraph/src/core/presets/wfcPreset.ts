import type { ButtonConfig, DataEntry, GraphNode, PresetConfig, PresetDefinition, PresetFieldSchema, PresetResult, Vec2 } from '../../types';
import { newId } from '../../utils/id';
import { pngDataUri } from '../../utils/png';
import { DEFAULT_TEXT_STYLE } from '../appearance/defaults';
import { BOARD_ENTRY, CELL_ENTRY, cellAppearance, packBits, type BoardState, type Look, type WfcAction } from '../wfc/board';
import { edgeMatchedTiles, overlappingPatterns, tilesFromExample, WfcInputError, type Block, type PatternSet } from '../wfc/patterns';
import { SAMPLE_TILE, sampleMap, samplePixels, sampleTileset } from '../wfc/samples';
import { initialWave, optionsAt } from '../wfc/wfc';
import { PresetConfigError } from './errors';
import { decodeImageValue, type PixelImage } from './fileValues';
import { booleanField, centeredPositions, defaultsOf, numberField, presetNode, resolveFields, stringField } from './presetHelpers';

const FIELDS: PresetFieldSchema[] = [
  {
    key: 'mode',
    label: 'Input type',
    type: 'select',
    default: 'pixels',
    options: [
      { value: 'pixels', label: 'Pixel image (patterns)' },
      { value: 'tileset', label: 'Tileset (match edges)' },
      { value: 'tilemap', label: 'Example map of tiles' },
    ],
  },
  { key: 'image', label: 'Image', type: 'file', source: 'image', default: '' },
  { key: 'width', label: 'Output width (cells)', type: 'number', default: 16, min: 3, max: 40, step: 1 },
  { key: 'height', label: 'Output height (cells)', type: 'number', default: 16, min: 3, max: 40, step: 1 },
  { key: 'cellSize', label: 'Cell size', type: 'number', default: 40, min: 8, max: 128 },
  {
    key: 'patternSize',
    label: 'Pattern size (pixels)',
    type: 'select',
    default: '3',
    options: [
      { value: '2', label: '2 × 2' },
      { value: '3', label: '3 × 3' },
    ],
  },
  { key: 'symmetry', label: 'Rotate / mirror patterns', type: 'boolean', default: false },
  { key: 'periodic', label: 'Input wraps around', type: 'boolean', default: true },
  { key: 'tileSize', label: 'Tile size (tiles)', type: 'number', default: 16, min: 2, max: 256, step: 1 },
  { key: 'rotations', label: 'Rotate tiles (tileset)', type: 'boolean', default: false },
  { key: 'tolerance', label: 'Edge tolerance (tileset)', type: 'number', default: 10, min: 0, max: 128 },
];

function inputOf(values: PresetConfig): { image: PixelImage; tileSize: number } {
  const value = stringField(values, 'image');
  if (value !== '') return { image: decodeImageValue(value), tileSize: numberField(values, 'tileSize') };
  const mode = stringField(values, 'mode');
  const image = mode === 'tileset' ? sampleTileset() : mode === 'tilemap' ? sampleMap() : samplePixels();
  return { image, tileSize: SAMPLE_TILE };
}

function patternsOf(values: PresetConfig): { patterns: PatternSet; image: PixelImage } {
  const { image, tileSize } = inputOf(values);
  const mode = stringField(values, 'mode');
  try {
    const patterns =
      mode === 'tileset'
        ? edgeMatchedTiles(image, tileSize, booleanField(values, 'rotations'), numberField(values, 'tolerance'))
        : mode === 'tilemap'
          ? tilesFromExample(image, tileSize, booleanField(values, 'periodic'))
          : overlappingPatterns(image, Number(stringField(values, 'patternSize')), booleanField(values, 'periodic'), booleanField(values, 'symmetry'));
    return { patterns, image };
  } catch (error) {
    if (error instanceof WfcInputError) throw new PresetConfigError(error.message);
    throw error;
  }
}

const channels = (p: number): [number, number, number] => [(p >>> 24) & 0xff, (p >>> 16) & 0xff, (p >>> 8) & 0xff];

function lookOf(block: Block): Look {
  const sum = [0, 0, 0];
  for (const pixel of block.pixels) channels(pixel).forEach((v, i) => (sum[i] += v));
  const color = `#${sum.map((v) => Math.round(v / block.pixels.length).toString(16).padStart(2, '0')).join('')}`;
  if (block.size === 1) return { color, image: null };
  // big tiles are sampled down, small ones enlarged without blurring
  const side = Math.min(64, block.size);
  const pixels = Array.from({ length: side * side }, (_, i) => {
    const x = Math.floor(((i % side) * block.size) / side);
    const y = Math.floor((Math.floor(i / side) * block.size) / side);
    return block.pixels[y * block.size + x];
  });
  return { color, image: pngDataUri(side, side, pixels, Math.max(1, Math.floor(64 / side))) };
}

/** The script and the trigger that run `api.wfc(action)`. */
function wfcHandler(action: WfcAction, source: { kind: 'click' } | { kind: 'button'; buttonId: string }): DataEntry[] {
  const scriptId = newId('data_');
  return [
    { id: scriptId, name: `${action}Script`, kind: 'script', language: 'javascript', source: `api.wfc('${action}');`, params: [] },
    { id: newId('data_'), name: `on ${action}`, kind: 'trigger', binding: { source, action: { kind: 'runScript', scriptEntryId: scriptId }, enabled: true } },
  ];
}

function boardButton(label: string, offsetX: number): ButtonConfig {
  return {
    id: newId('button_'),
    label,
    shape: 'roundRect',
    size: { w: 74, h: 28 },
    offset: { x: offsetX, y: 48 },
    fill: { kind: 'solid', color: '#334155' },
    textStyle: { ...DEFAULT_TEXT_STYLE, offset: { ...DEFAULT_TEXT_STYLE.offset }, fontSize: 13 },
    visibleIn: 'view',
  };
}

function generate(config: PresetConfig, origin: Vec2): PresetResult {
  const values = resolveFields(FIELDS, config);
  const { patterns, image } = patternsOf(values);
  const width = numberField(values, 'width');
  const height = numberField(values, 'height');
  const cellSize = numberField(values, 'cellSize');
  const { rules } = patterns;
  const wave = initialWave(rules, { width, height });
  if (!wave) {
    throw new PresetConfigError('These patterns cannot fill that area without a contradiction. Try "Input wraps around", rotations, a different pattern or tile size, or a higher tolerance.');
  }
  const looks = patterns.blocks.map(lookOf);
  const token = newId('wfc_');

  const gridWidth = width * cellSize;
  const top = -130;
  const points: Vec2[] = [
    { x: gridWidth / 2, y: top },
    { x: gridWidth / 2 - 240, y: top },
  ];
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) points.push({ x: (x + 0.5) * cellSize, y: (y + 0.5) * cellSize });
  }
  const [boardAt, previewAt, ...cellAt] = centeredPositions(points, origin);

  const buttons = [boardButton('Step', -82), boardButton('Run all', 0), boardButton('Reset', 82)];
  const actions: WfcAction[] = ['step', 'run', 'reset'];
  const state: BoardState = {
    token,
    width,
    height,
    cellSize,
    weights: [...rules.weights],
    looks,
    adjacency: rules.adjacency.map(packBits),
    wave: packBits(wave),
  };
  const board = presetNode(boardAt, 'WFC board', {
    tags: ['wfc', 'wfc-board'],
    data: [
      { id: newId('data_'), name: BOARD_ENTRY, kind: 'keyValue', pairs: state as unknown as Record<string, never> },
      ...actions.flatMap((action, i) => wfcHandler(action, { kind: 'button', buttonId: buttons[i].id })),
    ],
    buttons,
    info: { fields: ['name'], dataEntryIds: [] },
    appearance: {
      shape: 'roundRect',
      size: { w: 250, h: 44 },
      fill: { kind: 'solid', color: '#1e293b' },
      label: { template: 'View mode: click a cell to collapse it', style: { fontSize: 12 } },
    },
  });

  const scale = 120 / Math.max(image.width, image.height);
  const preview = presetNode(previewAt, `Input: ${image.name}`, {
    tags: ['wfc', 'wfc-input'],
    appearance: {
      shape: 'rect',
      size: { w: Math.max(24, image.width * scale), h: Math.max(24, image.height * scale) },
      fill: { kind: 'solid', color: '#0f172a' },
      image: { src: previewUri(image), fit: 'stretch', opacity: 1 },
      label: { visible: false },
    },
  });

  const cells: GraphNode[] = cellAt.map((position, i) => {
    const x = i % width;
    const y = Math.floor(i / width);
    return presetNode(position, `Cell ${x},${y}`, {
      tags: ['wfc', 'wfc-cell'],
      data: [{ id: newId('data_'), name: CELL_ENTRY, kind: 'keyValue', pairs: { token, x, y } }, ...wfcHandler('collapse', { kind: 'click' })],
      info: { fields: ['name'], dataEntryIds: [] },
      appearance: cellAppearance(looks, optionsAt(wave, i, rules.weights.length), cellSize),
    });
  });
  return { nodes: [board, preview, ...cells], edges: [] };
}

/** The input picture at about 128 px, sharp. */
function previewUri(image: PixelImage): string {
  const step = Math.max(1, Math.ceil(Math.max(image.width, image.height) / 128));
  const w = Math.floor(image.width / step) || 1;
  const h = Math.floor(image.height / step) || 1;
  const pixels = Array.from({ length: w * h }, (_, i) => image.pixels[Math.floor(i / w) * step * image.width + (i % w) * step]);
  return pngDataUri(w, h, pixels, Math.max(1, Math.floor(128 / Math.max(w, h))));
}

export const wfcPreset: PresetDefinition = {
  id: 'wfc',
  name: 'Wave Function Collapse',
  description: 'Generate a picture from a pixel sample or a tileset. Click cells (in view mode) to collapse them.',
  fields: FIELDS,
  defaultConfig: defaultsOf(FIELDS),
  opensInViewMode: true,
  generate,
};
