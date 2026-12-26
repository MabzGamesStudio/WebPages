import type { GraphEdge, GraphNode, PresetDefinition, PresetFieldSchema, PresetResult, Vec2 } from '../../types';
import { newId } from '../../utils/id';
import { PresetConfigError } from './errors';
import { booleanField, centeredPositions, defaultsOf, numberField, presetEdge, presetNode, resolveFields, stringField } from './presetHelpers';

const FIELDS: PresetFieldSchema[] = [
  { key: 'layers', label: 'Layer sizes (comma separated)', type: 'string', default: '3,4,4,2' },
  { key: 'layerSpacing', label: 'Layer spacing', type: 'number', default: 180, min: 40, max: 800 },
  { key: 'nodeSpacing', label: 'Node spacing', type: 'number', default: 80, min: 20, max: 400 },
  { key: 'showWeights', label: 'Show weight label on edges', type: 'boolean', default: false },
];

/** Limits that keep a typo ("500,500") from freezing the editor. */
export const MAX_NETWORK_LAYERS = 12;
export const MAX_LAYER_NEURONS = 64;
export const MAX_NETWORK_EDGES = 5000;

/**
 * "3, 4;4 2" -> [3, 4, 4, 2]. Layer sizes are separated by commas, semicolons or whitespace; each
 * must be a whole number of 1 or more. Throws PresetConfigError with a message for the person typing.
 */
export function parseLayerSizes(text: string): number[] {
  const tokens = text.split(/[\s,;]+/).filter((token) => token !== '');
  if (tokens.length === 0) throw new PresetConfigError('Enter at least one layer size, for example 3,4,2.');
  if (tokens.length > MAX_NETWORK_LAYERS) {
    throw new PresetConfigError(`A network can have at most ${MAX_NETWORK_LAYERS} layers (you entered ${tokens.length}).`);
  }
  const sizes = tokens.map((token) => {
    if (!/^\d+$/.test(token) || Number(token) < 1) {
      throw new PresetConfigError(`Layer sizes must be whole numbers of 1 or more, but "${token}" is not.`);
    }
    return Number(token);
  });
  const tooBig = sizes.find((size) => size > MAX_LAYER_NEURONS);
  if (tooBig !== undefined) throw new PresetConfigError(`A layer can have at most ${MAX_LAYER_NEURONS} neurons (you entered ${tooBig}).`);
  const connections = sizes.slice(1).reduce((sum, size, index) => sum + size * sizes[index], 0);
  if (connections > MAX_NETWORK_EDGES) {
    throw new PresetConfigError(`That network would have ${connections} connections; the limit is ${MAX_NETWORK_EDGES}. Use fewer or smaller layers.`);
  }
  return sizes;
}

function neuronName(layer: number, layerCount: number, index: number): string {
  if (layer === 0) return `x${index + 1}`;
  if (layer === layerCount - 1) return `y${index + 1}`;
  return `h${layer}_${index + 1}`;
}

function layerTag(layer: number, layerCount: number): string {
  if (layer === 0) return 'input-layer';
  if (layer === layerCount - 1) return 'output-layer';
  return 'hidden-layer';
}

/**
 * Fully connected feed-forward network. `layers` lists the layer sizes ("3,4,4,2"); layer
 * 0 is the input ("x1", "x2"...), the last the output ("y1"...), the ones between are hidden
 * ("h1_1", "h2_3"...). Neurons are tagged `neuron` and `input-layer` / `hidden-layer` /
 * `output-layer`; they are created layer by layer, top to bottom. Every neuron gets one edge (tag
 * `synapse`) to every neuron of the next layer, in the same order. With `showWeights` each edge
 * carries a number entry `weight` (0) and shows it in its badge.
 *
 * Throws PresetConfigError for an unusable `layers` text (see parseLayerSizes).
 */
export const neuralNetworkPreset: PresetDefinition = {
  id: 'neuralNetwork',
  name: 'Neural network',
  description: 'Layers of neurons fully connected layer to layer.',
  fields: FIELDS,
  defaultConfig: defaultsOf(FIELDS),
  generate(config, origin): PresetResult {
    const settings = resolveFields(FIELDS, config);
    const sizes = parseLayerSizes(stringField(settings, 'layers'));
    const layerSpacing = numberField(settings, 'layerSpacing');
    const nodeSpacing = numberField(settings, 'nodeSpacing');
    const showWeights = booleanField(settings, 'showWeights');
    const diameter = Math.min(64, Math.max(16, nodeSpacing * 0.6));

    // each layer is centered on y = 0 (up to a constant that centeredPositions removes)
    const points: Vec2[] = sizes.flatMap((size, layer) =>
      Array.from({ length: size }, (_, index) => ({ x: layer * layerSpacing, y: (index - size / 2) * nodeSpacing })),
    );
    const placed = centeredPositions(points, origin);

    const layers: GraphNode[][] = [];
    let next = 0;
    sizes.forEach((size, layer) => {
      const neurons: GraphNode[] = [];
      for (let index = 0; index < size; index += 1) {
        neurons.push(
          presetNode(placed[next], neuronName(layer, sizes.length, index), {
            tags: ['neuron', layerTag(layer, sizes.length)],
            appearance: { size: { w: diameter, h: diameter } },
          }),
        );
        next += 1;
      }
      layers.push(neurons);
    });

    const edges: GraphEdge[] = [];
    for (let layer = 0; layer + 1 < layers.length; layer += 1) {
      for (const from of layers[layer]) {
        for (const to of layers[layer + 1]) {
          edges.push(
            presetEdge(from, to, {
              tags: ['synapse'],
              appearance: showWeights
                ? { line: { width: 1.5 }, headHead: { size: 8 }, badge: { shape: 'roundRect', size: { w: 34, h: 16 }, label: { visible: true, template: '{{data.weight}}', style: { fontSize: 10 } } } }
                : { line: { width: 1.5 }, headHead: { size: 8 } },
              data: showWeights ? [{ id: newId('data_'), name: 'weight', kind: 'raw', valueType: 'number', value: 0 }] : [],
            }),
          );
        }
      }
    }
    return { nodes: layers.flat(), edges };
  },
};
