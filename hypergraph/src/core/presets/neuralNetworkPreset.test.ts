import { describe, expect, it } from 'vitest';
import { expectInsertable } from '../testing/presetChecks';
import { PresetConfigError } from './errors';
import {
  MAX_LAYER_NEURONS,
  MAX_NETWORK_EDGES,
  MAX_NETWORK_LAYERS,
  neuralNetworkPreset,
  parseLayerSizes,
} from './neuralNetworkPreset';

const at = { x: 0, y: 0 };

function failureOf(run: () => unknown): PresetConfigError {
  try {
    run();
  } catch (error) {
    expect(error).toBeInstanceOf(PresetConfigError);
    return error as PresetConfigError;
  }
  throw new Error('expected a PresetConfigError');
}

describe('limits', () => {
  it('are 12 layers, 64 neurons per layer and 5000 connections', () => {
    expect(MAX_NETWORK_LAYERS).toBe(12);
    expect(MAX_LAYER_NEURONS).toBe(64);
    expect(MAX_NETWORK_EDGES).toBe(5000);
  });
});

describe('parseLayerSizes', () => {
  it('reads sizes separated by commas, semicolons and spaces, in any mix', () => {
    expect(parseLayerSizes('3,4,4,2')).toEqual([3, 4, 4, 2]);
    expect(parseLayerSizes(' 3 , 4 ;4   2 ')).toEqual([3, 4, 4, 2]);
    expect(parseLayerSizes('3\t4\n5')).toEqual([3, 4, 5]);
    expect(parseLayerSizes('7')).toEqual([7]);
    expect(parseLayerSizes('3,,4,')).toEqual([3, 4]);
    expect(parseLayerSizes('03,004')).toEqual([3, 4]);
  });

  it('needs at least one size', () => {
    for (const text of ['', '   ', ',', ' , ; ']) {
      expect(failureOf(() => parseLayerSizes(text)).message, JSON.stringify(text)).toBe('Enter at least one layer size, for example 3,4,2.');
    }
  });

  it('names the token that is not a whole number of 1 or more', () => {
    for (const token of ['x', '0', '00', '-2', '2.5', '1e2', '+3', '3a', '٣']) {
      expect(failureOf(() => parseLayerSizes(`3,${token},2`)).message, token).toBe(`Layer sizes must be whole numbers of 1 or more, but "${token}" is not.`);
    }
  });

  it('allows MAX_NETWORK_LAYERS layers and one more is an error', () => {
    expect(parseLayerSizes(Array(MAX_NETWORK_LAYERS).fill('1').join(','))).toHaveLength(MAX_NETWORK_LAYERS);
    expect(failureOf(() => parseLayerSizes(Array(MAX_NETWORK_LAYERS + 1).fill('1').join(','))).message).toBe(
      `A network can have at most ${MAX_NETWORK_LAYERS} layers (you entered ${MAX_NETWORK_LAYERS + 1}).`,
    );
  });

  it('allows MAX_LAYER_NEURONS neurons in a layer and one more is an error', () => {
    expect(parseLayerSizes(`1,${MAX_LAYER_NEURONS}`)).toEqual([1, MAX_LAYER_NEURONS]);
    expect(failureOf(() => parseLayerSizes(`1,${MAX_LAYER_NEURONS + 1}`)).message).toBe(
      `A layer can have at most ${MAX_LAYER_NEURONS} neurons (you entered ${MAX_LAYER_NEURONS + 1}).`,
    );
    expect(failureOf(() => parseLayerSizes('99999999999999999999')).message).toBe(`A layer can have at most ${MAX_LAYER_NEURONS} neurons (you entered 100000000000000000000).`);
  });

  it('limits the number of connections: exactly the limit is fine, one more is not', () => {
    expect(parseLayerSizes('50,50,50')).toEqual([50, 50, 50]); // 2500 + 2500 = 5000
    expect(failureOf(() => parseLayerSizes('50,50,51')).message).toBe(
      `That network would have 5050 connections; the limit is ${MAX_NETWORK_EDGES}. Use fewer or smaller layers.`,
    );
    expect(failureOf(() => parseLayerSizes('64,64,64')).message).toMatch(/would have 8192 connections/);
    expect(parseLayerSizes('64,64')).toEqual([64, 64]); // 4096
    expect(parseLayerSizes('64')).toEqual([64]); // no connections at all
  });

  it('reports the first problem it meets: too many layers before a bad token, a bad token before a size', () => {
    expect(failureOf(() => parseLayerSizes(`x,${Array(MAX_NETWORK_LAYERS).fill('1').join(',')}`)).message).toMatch(/at most 12 layers/);
    expect(failureOf(() => parseLayerSizes('999,x')).message).toMatch(/but "x" is not/);
  });
});

describe('neuralNetworkPreset', () => {
  it('builds the default 3-4-4-2 network, layer by layer, input to output', () => {
    const { nodes, edges } = neuralNetworkPreset.generate(neuralNetworkPreset.defaultConfig, at);
    expect(nodes.map((n) => n.name)).toEqual(['x1', 'x2', 'x3', 'h1_1', 'h1_2', 'h1_3', 'h1_4', 'h2_1', 'h2_2', 'h2_3', 'h2_4', 'y1', 'y2']);
    expect(edges).toHaveLength(3 * 4 + 4 * 4 + 4 * 2);
  });

  it('lays the layers out left to right, each centered vertically on the same line', () => {
    const { nodes } = neuralNetworkPreset.generate(neuralNetworkPreset.defaultConfig, at);
    const byName = Object.fromEntries(nodes.map((n) => [n.name, n.position]));
    expect(byName.x1).toEqual({ x: -270, y: -80 });
    expect(byName.x2).toEqual({ x: -270, y: 0 });
    expect(byName.x3).toEqual({ x: -270, y: 80 });
    expect(byName.h1_1).toEqual({ x: -90, y: -120 });
    expect(byName.h1_4).toEqual({ x: -90, y: 120 });
    expect(byName.h2_2).toEqual({ x: 90, y: -40 });
    expect(byName.y1).toEqual({ x: 270, y: -40 });
    expect(byName.y2).toEqual({ x: 270, y: 40 });
  });

  it('honours the spacings and the origin', () => {
    const { nodes } = neuralNetworkPreset.generate({ layers: '2,2', layerSpacing: 100, nodeSpacing: 50 }, { x: 1000, y: 500 });
    expect(nodes.map((n) => n.position)).toEqual([
      { x: 950, y: 475 },
      { x: 950, y: 525 },
      { x: 1050, y: 475 },
      { x: 1050, y: 525 },
    ]);
  });

  it('tags every neuron with its layer', () => {
    const { nodes } = neuralNetworkPreset.generate({ layers: '1,1,1,1' }, at);
    expect(nodes.map((n) => n.tags)).toEqual([
      ['neuron', 'input-layer'],
      ['neuron', 'hidden-layer'],
      ['neuron', 'hidden-layer'],
      ['neuron', 'output-layer'],
    ]);
  });

  it('names and tags a lone layer as an input layer, and a pair as input and output', () => {
    const single = neuralNetworkPreset.generate({ layers: '3' }, at);
    expect(single.nodes.map((n) => n.name)).toEqual(['x1', 'x2', 'x3']);
    expect(single.nodes.every((n) => n.tags[1] === 'input-layer')).toBe(true);
    expect(single.edges).toEqual([]);
    const pair = neuralNetworkPreset.generate({ layers: '2,1' }, at);
    expect(pair.nodes.map((n) => n.name)).toEqual(['x1', 'x2', 'y1']);
    expect(pair.edges).toHaveLength(2);
  });

  it('connects every neuron to every neuron of the next layer only, in layer order', () => {
    const { nodes, edges } = neuralNetworkPreset.generate({ layers: '2,3,1' }, at);
    expect(edges.map((e) => `${nodes.find((n) => n.id === e.tail)?.name}>${nodes.find((n) => n.id === e.head)?.name}`)).toEqual([
      'x1>h1_1', 'x1>h1_2', 'x1>h1_3', 'x2>h1_1', 'x2>h1_2', 'x2>h1_3',
      'h1_1>y1', 'h1_2>y1', 'h1_3>y1',
    ]);
    expect(edges[0].name).toBe('x1 → h1_1');
    expect(edges.every((e) => e.tags.length === 1 && e.tags[0] === 'synapse')).toBe(true);
  });

  it('sizes neurons from the node spacing, between 16 and 64', () => {
    const size = (nodeSpacing: number) => neuralNetworkPreset.generate({ layers: '1', nodeSpacing }, at).nodes[0].appearance.size;
    expect(size(80)).toEqual({ w: 48, h: 48 });
    expect(size(50)).toEqual({ w: 30, h: 30 });
    expect(size(20)).toEqual({ w: 16, h: 16 });
    expect(size(400)).toEqual({ w: 64, h: 64 });
    expect(size(100)).toEqual({ w: 60, h: 60 });
    expect(size(110)).toEqual({ w: 64, h: 64 });
  });

  it('draws thin edges with small arrowheads', () => {
    const { edges } = neuralNetworkPreset.generate({ layers: '1,1' }, at);
    expect(edges[0].appearance).toEqual({ line: { width: 1.5 }, headHead: { size: 8 } });
    expect(edges[0].data).toEqual([]);
  });

  it('with showWeights, gives every edge a number entry "weight" and a badge that shows it', () => {
    const { edges } = neuralNetworkPreset.generate({ layers: '2,2', showWeights: true }, at);
    expect(edges).toHaveLength(4);
    for (const edge of edges) {
      expect(edge.data).toEqual([{ id: expect.stringMatching(/^data_/), name: 'weight', kind: 'raw', valueType: 'number', value: 0 }]);
      expect(edge.appearance).toEqual({
        line: { width: 1.5 },
        headHead: { size: 8 },
        badge: { shape: 'roundRect', size: { w: 34, h: 16 }, label: { visible: true, template: '{{data.weight}}', style: { fontSize: 10 } } },
      });
    }
    expect(new Set(edges.map((e) => e.data[0].id)).size).toBe(4);
  });

  it('turns an unusable layer list into a PresetConfigError and builds nothing', () => {
    expect(failureOf(() => neuralNetworkPreset.generate({ layers: '3,x' }, at)).message).toBe('Layer sizes must be whole numbers of 1 or more, but "x" is not.');
    expect(failureOf(() => neuralNetworkPreset.generate({ layers: '' }, at)).message).toBe('Enter at least one layer size, for example 3,4,2.');
  });

  it('uses the default layers when the setting is not text', () => {
    expect(neuralNetworkPreset.generate({ layers: 5 as unknown as string }, at).nodes).toHaveLength(13);
    expect(neuralNetworkPreset.generate({}, at).nodes).toHaveLength(13);
  });

  it('forces the spacings into their ranges', () => {
    expect(neuralNetworkPreset.generate({ layers: '1,1', layerSpacing: 1 }, at).nodes.map((n) => n.position.x)).toEqual([-20, 20]);
    expect(neuralNetworkPreset.generate({ layers: '2', nodeSpacing: 1 }, at).nodes.map((n) => n.position.y)).toEqual([-10, 10]);
    expect(neuralNetworkPreset.generate({ layers: '1,1', layerSpacing: 99999 }, at).nodes.map((n) => n.position.x)).toEqual([-400, 400]);
  });

  it('gives every neuron and edge its own objects', () => {
    const { nodes, edges } = neuralNetworkPreset.generate({ layers: '2,2', showWeights: true }, at);
    expect(nodes[0].tags).not.toBe(nodes[1].tags);
    expect(nodes[0].appearance.size).not.toBe(nodes[1].appearance.size);
    expect(edges[0].appearance).not.toBe(edges[1].appearance);
    expect(edges[0].appearance.line).not.toBe(edges[1].appearance.line);
    expect(edges[0].data).not.toBe(edges[1].data);
    expect(edges[0].data[0]).not.toBe(edges[1].data[0]);
  });

  it('inserts networks of several shapes as valid, shape-checked, undoable content', () => {
    expectInsertable(neuralNetworkPreset.generate(neuralNetworkPreset.defaultConfig, { x: 50, y: 50 }));
    expectInsertable(neuralNetworkPreset.generate({ layers: '2,3,2', showWeights: true }, at));
    expectInsertable(neuralNetworkPreset.generate({ layers: '1' }, at));
    expectInsertable(neuralNetworkPreset.generate({ layers: '50,50,50' }, at));
  });
});
