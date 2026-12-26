import { describe, expect, it } from 'vitest';
import type { PresetFieldSchema } from '../../types';
import { ModelError } from '../model/errors';
import { createHarness } from '../testing/harness';
import { expectInsertable } from '../testing/presetChecks';
import { PRESETS, PresetConfigError, generatePreset, getPreset, planPresetInsertion } from './index';
import { defaultsOf } from './presetHelpers';

const at = { x: 0, y: 0 };

describe('the preset list', () => {
  it('offers the built-in presets, in order', () => {
    expect(PRESETS.map((p) => p.id)).toEqual(['array', 'matrix', 'list', 'binaryTree', 'neuralNetwork', 'architecture', 'codebase', 'wfc']);
    expect(PRESETS.map((p) => p.name)).toEqual(['Array', 'Matrix', 'List', 'Binary tree', 'Neural network', 'Codebase architecture', 'JavaScript codebase', 'Wave Function Collapse']);
  });

  it('finds a preset by id', () => {
    expect(getPreset('list')).toBe(PRESETS[2]);
    expect(getPreset('neuralNetwork')?.name).toBe('Neural network');
    expect(getPreset('nope')).toBeUndefined();
    expect(getPreset('')).toBeUndefined();
  });

  describe.each(PRESETS.map((preset) => [preset.id, preset] as const))('%s', (_id, preset) => {
    it('describes itself', () => {
      expect(preset.description.length).toBeGreaterThan(5);
      expect(preset.fields.length).toBeGreaterThan(0);
    });

    it('has fields with unique keys and labels, and sensible limits', () => {
      const keys = preset.fields.map((f) => f.key);
      expect(new Set(keys).size).toBe(keys.length);
      for (const field of preset.fields) {
        expect(field.label.length, field.key).toBeGreaterThan(0);
        if (field.type === 'number') {
          if (field.min !== undefined) expect(field.default, field.key).toBeGreaterThanOrEqual(field.min);
          if (field.max !== undefined) expect(field.default, field.key).toBeLessThanOrEqual(field.max);
          if (field.min !== undefined && field.max !== undefined) expect(field.min, field.key).toBeLessThan(field.max);
          if (field.step !== undefined) expect(field.step, field.key).toBeGreaterThan(0);
        }
        if (field.type === 'select') {
          expect(field.options.map((o) => o.value), field.key).toContain(field.default);
          expect(new Set(field.options.map((o) => o.value)).size, field.key).toBe(field.options.length);
        }
      }
    });

    it('has a default config that is exactly the defaults of its fields', () => {
      expect(preset.defaultConfig).toEqual(defaultsOf(preset.fields));
      expect(Object.keys(preset.defaultConfig)).toEqual(preset.fields.map((f) => f.key));
    });

    it('builds something from its default config', () => {
      const result = preset.generate(preset.defaultConfig, at);
      expect(result.nodes.length).toBeGreaterThan(0);
      expectInsertable(result);
    });

    it('builds the same layout from an empty config, and does not care about unknown keys', () => {
      const positions = (config: Record<string, never>) => preset.generate(config, at).nodes.map((n) => n.position);
      expect(positions({})).toEqual(preset.generate(preset.defaultConfig, at).nodes.map((n) => n.position));
      expect(positions({ unknownKey: 1 } as unknown as Record<string, never>)).toEqual(positions({}));
    });

    it('centers its result on the origin it is given', () => {
      const nodes = preset.generate(preset.defaultConfig, { x: 321, y: -123 }).nodes;
      const xs = nodes.map((n) => n.position.x);
      const ys = nodes.map((n) => n.position.y);
      expect((Math.min(...xs) + Math.max(...xs)) / 2).toBeCloseTo(321, 9);
      expect((Math.min(...ys) + Math.max(...ys)) / 2).toBeCloseTo(-123, 9);
    });

    it('survives the extremes of every setting', () => {
      const on = (field: PresetFieldSchema) => (field.type === 'boolean' ? true : field.default);
      const base = Object.fromEntries(preset.fields.map((f) => [f.key, on(f)]));
      for (const field of preset.fields) {
        const variants: Array<string | number | boolean> = [];
        if (field.type === 'number') {
          for (const value of [field.min, field.max, (field.min ?? 0) - 1000, (field.max ?? 0) + 1000, Number.NaN]) if (value !== undefined) variants.push(value);
        } else if (field.type === 'select') {
          variants.push(...field.options.map((o) => o.value), 'not-an-option');
        } else if (field.type === 'boolean') {
          variants.push(true, false);
        }
        for (const value of variants) {
          // a text field (neural network layers) has its own tests: here it keeps its default
          expectInsertable(preset.generate({ ...base, [field.key]: value }, at));
        }
      }
    });
  });
});

/** The settings each preset offers, with their defaults and limits. These are user-facing limits: a change should be deliberate. */
const EXPECTED_FIELDS: Record<string, unknown[]> = {
  array: [
    { key: 'length', type: 'number', default: 5, min: 1, max: 500, step: 1 },
    { key: 'cellSize', type: 'number', default: 64, min: 8, max: 400 },
    { key: 'spacing', type: 'number', default: 0, min: 0, max: 200 },
    { key: 'direction', type: 'select', default: 'horizontal', options: ['horizontal', 'vertical'] },
    { key: 'showIndices', type: 'boolean', default: true },
    { key: 'linkCells', type: 'boolean', default: false },
  ],
  matrix: [
    { key: 'rows', type: 'number', default: 3, min: 1, max: 100, step: 1 },
    { key: 'cols', type: 'number', default: 3, min: 1, max: 100, step: 1 },
    { key: 'cellSize', type: 'number', default: 56, min: 8, max: 400 },
    { key: 'spacing', type: 'number', default: 0, min: 0, max: 200 },
    { key: 'rowEdges', type: 'boolean', default: false },
    { key: 'colEdges', type: 'boolean', default: false },
  ],
  list: [
    { key: 'length', type: 'number', default: 5, min: 1, max: 200, step: 1 },
    { key: 'spacing', type: 'number', default: 120, min: 20, max: 600 },
    { key: 'doublyLinked', type: 'boolean', default: false },
    { key: 'circular', type: 'boolean', default: false },
  ],
  binaryTree: [
    { key: 'depth', type: 'number', default: 3, min: 1, max: 10, step: 1 },
    { key: 'siblingSpacing', type: 'number', default: 80, min: 20, max: 400 },
    { key: 'levelSpacing', type: 'number', default: 110, min: 20, max: 400 },
    { key: 'direction', type: 'select', default: 'down', options: ['down', 'right'] },
  ],
  neuralNetwork: [
    { key: 'layers', type: 'string', default: '3,4,4,2' },
    { key: 'layerSpacing', type: 'number', default: 180, min: 40, max: 800 },
    { key: 'nodeSpacing', type: 'number', default: 80, min: 20, max: 400 },
    { key: 'showWeights', type: 'boolean', default: false },
  ],
  architecture: [
    { key: 'apiServers', type: 'number', default: 3, min: 1, max: 6, step: 1 },
    { key: 'shards', type: 'number', default: 3, min: 1, max: 6, step: 1 },
    { key: 'replicas', type: 'number', default: 2, min: 0, max: 4, step: 1 },
    { key: 'asyncJobs', type: 'boolean', default: true },
    { key: 'edgeLabels', type: 'boolean', default: true },
  ],
  codebase: [
    { key: 'folder', type: 'file', default: '' },
    { key: 'variables', type: 'boolean', default: true },
    { key: 'nested', type: 'boolean', default: true },
    { key: 'packages', type: 'boolean', default: false },
    { key: 'external', type: 'boolean', default: true },
    { key: 'overviews', type: 'boolean', default: true },
  ],
  wfc: [
    { key: 'mode', type: 'select', default: 'pixels', options: ['pixels', 'tileset', 'tilemap'] },
    { key: 'image', type: 'file', default: '' },
    { key: 'width', type: 'number', default: 16, min: 3, max: 40, step: 1 },
    { key: 'height', type: 'number', default: 16, min: 3, max: 40, step: 1 },
    { key: 'cellSize', type: 'number', default: 40, min: 8, max: 128 },
    { key: 'patternSize', type: 'select', default: '3', options: ['2', '3'] },
    { key: 'symmetry', type: 'boolean', default: false },
    { key: 'periodic', type: 'boolean', default: true },
    { key: 'tileSize', type: 'number', default: 16, min: 2, max: 256, step: 1 },
    { key: 'rotations', type: 'boolean', default: false },
    { key: 'tolerance', type: 'number', default: 10, min: 0, max: 128 },
  ],
};

describe('the settings each preset offers', () => {
  it.each(PRESETS.map((preset) => [preset.id, preset] as const))('%s keeps its documented keys, defaults and limits', (id, preset) => {
    const actual = preset.fields.map((f) => ({
      key: f.key,
      type: f.type,
      default: f.default,
      ...(f.type === 'number' ? { min: f.min, max: f.max, step: f.step } : {}),
      ...(f.type === 'select' ? { options: f.options.map((o) => o.value) } : {}),
    }));
    expect(actual).toEqual(EXPECTED_FIELDS[id]);
  });
});

describe('generatePreset', () => {
  it('generates by id', () => {
    expect(generatePreset('array', { length: 3 }, at).nodes).toHaveLength(3);
    expect(generatePreset('binaryTree', { depth: 2 }, at).edges).toHaveLength(2);
  });

  it('rejects an unknown preset with a readable error', () => {
    expect(() => generatePreset('hexagon', {}, at)).toThrow(PresetConfigError);
    expect(() => generatePreset('hexagon', {}, at)).toThrow('There is no preset called "hexagon".');
  });

  it('passes a preset\'s own error through', () => {
    expect(() => generatePreset('neuralNetwork', { layers: 'x' }, at)).toThrow('Layer sizes must be whole numbers of 1 or more, but "x" is not.');
  });
});

describe('planPresetInsertion', () => {
  it('labels the undo step with the preset name and marks it as a preset change', () => {
    const plan = planPresetInsertion('binaryTree', { depth: 2 }, 'view', at);
    expect(plan.label).toBe('Add Binary tree preset');
    expect(plan.meta).toEqual({ source: 'preset' });
    expect(planPresetInsertion('neuralNetwork', {}, 'view', at).label).toBe('Add Neural network preset');
  });

  it('reports the ids it will create, nodes and edges apart, in creation order', () => {
    const plan = planPresetInsertion('array', { length: 3, linkCells: true }, 'view', at);
    expect(plan.nodeIds).toHaveLength(3);
    expect(plan.edgeIds).toHaveLength(2);
    expect(new Set([...plan.nodeIds, ...plan.edgeIds]).size).toBe(5);
  });

  it('adds exactly those objects to the view as ONE undo step', () => {
    const h = createHarness();
    const existing = h.node('Existing', 0, 0);
    const plan = planPresetInsertion('array', { length: 3, linkCells: true }, h.rootId, { x: 100, y: 100 });
    h.run(plan.label, plan.recipe, plan.meta);

    expect(Object.keys(h.view().nodes)).toEqual([existing.id, ...plan.nodeIds]);
    expect(Object.keys(h.view().edges)).toEqual(plan.edgeIds);
    expect(h.view().zOrder).toEqual([existing.id, ...plan.nodeIds, ...plan.edgeIds]);
    expect(h.history.snapshot().undoLabel).toBe('Add Array preset');

    h.undo();
    expect(Object.keys(h.view().nodes)).toEqual([existing.id]);
    expect(Object.keys(h.view().edges)).toEqual([]);
    h.redo();
    expect(Object.keys(h.view().nodes)).toEqual([existing.id, ...plan.nodeIds]);
  });

  it('adds to the view it was planned for, not the root', () => {
    const h = createHarness();
    let other = '';
    h.run('View', (draft) => {
      other = 'view_other';
      draft.views[other] = { id: other, name: 'Other', nodes: {}, edges: {}, zOrder: [], initialViewport: { x: 0, y: 0, zoom: 1 } };
    });
    const plan = planPresetInsertion('list', { length: 2 }, other, at);
    h.run(plan.label, plan.recipe, plan.meta);
    expect(Object.keys(h.view(other).nodes)).toEqual(plan.nodeIds);
    expect(Object.keys(h.view().nodes)).toEqual([]);
  });

  it('can insert several presets into the same view without id clashes', () => {
    const h = createHarness();
    for (const id of ['array', 'matrix', 'list', 'binaryTree', 'neuralNetwork']) {
      const plan = planPresetInsertion(id, {}, h.rootId, at);
      h.run(plan.label, plan.recipe, plan.meta);
    }
    const total = Object.keys(h.view().nodes).length;
    expect(total).toBe(5 + 9 + 5 + 7 + 13);
  });

  it('is single-use: running the same plan twice is refused', () => {
    const h = createHarness();
    const plan = planPresetInsertion('array', {}, h.rootId, at);
    h.run(plan.label, plan.recipe, plan.meta);
    expect(() => h.run(plan.label, plan.recipe, plan.meta)).toThrow(ModelError);
    expect(Object.keys(h.view().nodes)).toHaveLength(5);
  });

  it('refuses a view that does not exist when the recipe runs, and leaves the project alone', () => {
    const h = createHarness();
    const before = h.project;
    const plan = planPresetInsertion('array', {}, 'view_nope', at);
    expect(() => h.run(plan.label, plan.recipe, plan.meta)).toThrow(ModelError);
    expect(h.project).toBe(before);
  });

  it('refuses an unknown preset or an unusable config up front', () => {
    expect(() => planPresetInsertion('nope', {}, 'view', at)).toThrow('There is no preset called "nope".');
    expect(() => planPresetInsertion('neuralNetwork', { layers: '0' }, 'view', at)).toThrow(PresetConfigError);
  });
});
