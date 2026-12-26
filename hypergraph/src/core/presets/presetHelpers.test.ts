import { describe, expect, it } from 'vitest';
import type { PresetFieldSchema } from '../../types';
import { createNode } from '../model/factories';
import {
  bezierVia,
  booleanField,
  centeredPositions,
  defaultsOf,
  numberField,
  presetEdge,
  presetNode,
  resolveFields,
  stringField,
} from './presetHelpers';

describe('presetNode', () => {
  it('is a plain default node at the position, with the name', () => {
    const node = presetNode({ x: 3, y: -4 }, 'Cell');
    expect(node).toMatchObject({ kind: 'node', name: 'Cell', position: { x: 3, y: -4 }, tags: [], appearance: {}, data: [], buttons: [], subgraph: null, portal: null });
  });

  it('gets a fresh id every time', () => {
    const ids = new Set(Array.from({ length: 50 }, () => presetNode({ x: 0, y: 0 }, 'n').id));
    expect(ids.size).toBe(50);
    expect([...ids][0]).toMatch(/^node_/);
  });

  it('copies the position instead of sharing it', () => {
    const point = { x: 1, y: 2 };
    const node = presetNode(point, 'n');
    point.x = 99;
    expect(node.position).toEqual({ x: 1, y: 2 });
    expect(node.position).not.toBe(point);
  });

  it('lets init override any field, the name included', () => {
    const node = presetNode({ x: 0, y: 0 }, 'n', { tags: ['a'], appearance: { shape: 'rect' }, locked: true, name: 'Other' });
    expect(node).toMatchObject({ tags: ['a'], appearance: { shape: 'rect' }, locked: true, name: 'Other' });
  });
});

describe('presetEdge', () => {
  const a = createNode({ x: 0, y: 0 }, { name: 'A' });
  const b = createNode({ x: 100, y: 40 }, { name: 'B' });

  it('runs tail -> head, is named after both ends and has its badge at the midpoint', () => {
    const edge = presetEdge(a, b);
    expect(edge).toMatchObject({ kind: 'edge', tail: a.id, head: b.id, name: 'A → B', position: { x: 50, y: 20 }, geometry: { kind: 'straight' }, tags: [], appearance: {} });
    expect(edge.id).toMatch(/^edge_/);
  });

  it('lets init override the name, tags, geometry and the rest', () => {
    const edge = presetEdge(a, b, { name: 'next', tags: ['t'], geometry: { kind: 'bezier', c1: { x: 1, y: 1 }, c2: { x: 2, y: 2 } }, data: [] });
    expect(edge).toMatchObject({ name: 'next', tags: ['t'], geometry: { kind: 'bezier', c1: { x: 1, y: 1 }, c2: { x: 2, y: 2 } } });
  });

  it('allows a self-edge', () => {
    expect(presetEdge(a, a)).toMatchObject({ tail: a.id, head: a.id, name: 'A → A', position: { x: 0, y: 0 } });
  });
});

describe('centeredPositions', () => {
  it('puts the middle of the bounding box on the origin', () => {
    expect(centeredPositions([{ x: 0, y: 0 }, { x: 10, y: 4 }, { x: 4, y: 2 }], { x: 0, y: 0 })).toEqual([
      { x: -5, y: -2 },
      { x: 5, y: 2 },
      { x: -1, y: 0 },
    ]);
    expect(centeredPositions([{ x: 0, y: 0 }, { x: 10, y: 4 }], { x: 100, y: -50 })).toEqual([
      { x: 95, y: -52 },
      { x: 105, y: -48 },
    ]);
  });

  it('uses the box, not the average (an off-center point does not pull the layout)', () => {
    const out = centeredPositions([{ x: 0, y: 0 }, { x: 1, y: 0 }, { x: 2, y: 0 }, { x: 100, y: 0 }], { x: 0, y: 0 });
    expect(out[0].x).toBe(-50);
    expect(out[3].x).toBe(50);
  });

  it('handles negative coordinates, a single point and no points', () => {
    expect(centeredPositions([{ x: -10, y: -20 }, { x: -2, y: -4 }], { x: 0, y: 0 })).toEqual([
      { x: -4, y: -8 },
      { x: 4, y: 8 },
    ]);
    expect(centeredPositions([{ x: 7, y: 9 }], { x: 1, y: 2 })).toEqual([{ x: 1, y: 2 }]);
    expect(centeredPositions([], { x: 1, y: 2 })).toEqual([]);
  });

  it('treats x and y independently', () => {
    expect(centeredPositions([{ x: 0, y: 0 }, { x: 0, y: 10 }], { x: 5, y: 0 })).toEqual([
      { x: 5, y: -5 },
      { x: 5, y: 5 },
    ]);
    expect(centeredPositions([{ x: 0, y: 0 }, { x: 10, y: 0 }], { x: 0, y: 5 })).toEqual([
      { x: -5, y: 5 },
      { x: 5, y: 5 },
    ]);
  });

  it('returns new points and leaves the input alone', () => {
    const input = [{ x: 0, y: 0 }, { x: 2, y: 2 }];
    const out = centeredPositions(input, { x: 0, y: 0 });
    expect(input).toEqual([{ x: 0, y: 0 }, { x: 2, y: 2 }]);
    expect(out[0]).not.toBe(input[0]);
  });
});

describe('bezierVia', () => {
  it('defaults to a U: control points above the ends, pushed by the offset', () => {
    expect(bezierVia({ x: 0, y: 0 }, { x: 100, y: 0 }, { x: 0, y: 50 })).toEqual({ kind: 'bezier', c1: { x: 0, y: 50 }, c2: { x: 100, y: 50 } });
  });

  it('places the control points at the given fractions of the chord', () => {
    const { c1, c2 } = bezierVia({ x: 10, y: 20 }, { x: 70, y: 80 }, { x: 5, y: -7 }, 0.25, 0.5);
    expect(c1).toEqual({ x: 10 + 15 + 5, y: 20 + 15 - 7 });
    expect(c2).toEqual({ x: 10 + 30 + 5, y: 20 + 30 - 7 });
  });

  it('works along a chord that runs backwards', () => {
    const { c1, c2 } = bezierVia({ x: 100, y: 0 }, { x: 0, y: 0 }, { x: 0, y: -16 }, 1 / 3, 2 / 3);
    expect(c1.x).toBeCloseTo(66.667, 3);
    expect(c2.x).toBeCloseTo(33.333, 3);
    expect(c1.y).toBe(-16);
    expect(c2.y).toBe(-16);
  });
});

describe('defaultsOf', () => {
  it('lists the default of every field', () => {
    const fields: PresetFieldSchema[] = [
      { key: 'n', label: 'N', type: 'number', default: 4 },
      { key: 'b', label: 'B', type: 'boolean', default: true },
      { key: 's', label: 'S', type: 'string', default: 'x' },
      { key: 'o', label: 'O', type: 'select', default: 'two', options: [{ value: 'one', label: '1' }, { value: 'two', label: '2' }] },
    ];
    expect(defaultsOf(fields)).toEqual({ n: 4, b: true, s: 'x', o: 'two' });
    expect(defaultsOf([])).toEqual({});
  });
});

describe('resolveFields', () => {
  const number = (extra: Partial<Extract<PresetFieldSchema, { type: 'number' }>> = {}): PresetFieldSchema[] => [
    { key: 'n', label: 'N', type: 'number', default: 5, ...extra },
  ];
  const resolveN = (raw: unknown, extra: Partial<Extract<PresetFieldSchema, { type: 'number' }>> = {}): unknown =>
    resolveFields(number(extra), { n: raw as number }).n;

  it('returns exactly the fields, in field order, with defaults for what is missing', () => {
    const fields: PresetFieldSchema[] = [
      { key: 'b', label: 'B', type: 'boolean', default: true },
      { key: 'a', label: 'A', type: 'number', default: 2 },
    ];
    const out = resolveFields(fields, { a: 9, unknown: 'x' });
    expect(out).toEqual({ b: true, a: 9 });
    expect(Object.keys(out)).toEqual(['b', 'a']);
  });

  it('does not change the config it was given', () => {
    const config = { n: 99 };
    resolveFields(number({ max: 10 }), config);
    expect(config).toEqual({ n: 99 });
  });

  it('ignores inherited keys such as toString', () => {
    const fields: PresetFieldSchema[] = [{ key: 'toString', label: 'T', type: 'string', default: 'mine' }];
    expect(resolveFields(fields, {})).toEqual({ toString: 'mine' });
  });

  describe('numbers', () => {
    it('keeps a good value', () => {
      expect(resolveN(7)).toBe(7);
      expect(resolveN(0)).toBe(0);
      expect(resolveN(-3.5)).toBe(-3.5);
    });

    it('falls back to the default for anything that is not a finite number', () => {
      for (const raw of [Number.NaN, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY, '7', null, undefined, true, [], {}]) {
        expect(resolveN(raw), String(raw)).toBe(5);
      }
      expect(resolveFields(number(), {}).n).toBe(5);
    });

    it('clamps to min and max, inclusive', () => {
      expect(resolveN(1, { min: 3, max: 9 })).toBe(3);
      expect(resolveN(3, { min: 3, max: 9 })).toBe(3);
      expect(resolveN(9, { min: 3, max: 9 })).toBe(9);
      expect(resolveN(12, { min: 3, max: 9 })).toBe(9);
      expect(resolveN(-100, { max: 9 })).toBe(-100);
      expect(resolveN(100, { min: 3 })).toBe(100);
    });

    it('clamps even a default that lies outside the range', () => {
      expect(resolveN(undefined, { default: 50, max: 10 })).toBe(10);
      expect(resolveN(undefined, { default: -5, min: 0 })).toBe(0);
    });

    it('rounds to the step, counted from min (or from 0)', () => {
      expect(resolveN(2.4, { step: 1 })).toBe(2);
      expect(resolveN(2.6, { step: 1 })).toBe(3);
      expect(resolveN(7, { step: 5 })).toBe(5);
      expect(resolveN(8, { step: 5 })).toBe(10);
      expect(resolveN(7, { min: 1, step: 5 })).toBe(6); // 1, 6, 11, ...
      expect(resolveN(9, { min: 1, step: 5 })).toBe(11);
      expect(resolveN(0.34, { step: 0.1 })).toBe(0.3);
      expect(resolveN(0.26, { step: 0.1 })).toBe(0.3); // not 0.30000000000000004
    });

    it('ignores a step that is zero or negative', () => {
      expect(resolveN(2.4, { step: 0 })).toBe(2.4);
      expect(resolveN(2.4, { step: -1 })).toBe(2.4);
    });

    it('clamps after rounding, so rounding cannot leave the range', () => {
      expect(resolveN(9.6, { step: 1, max: 9.5 })).toBe(9.5);
      expect(resolveN(0.4, { step: 1, min: 0.5 })).toBe(0.5);
    });
  });

  describe('booleans, strings and selects', () => {
    const fields: PresetFieldSchema[] = [
      { key: 'b', label: 'B', type: 'boolean', default: true },
      { key: 's', label: 'S', type: 'string', default: 'dflt' },
      { key: 'o', label: 'O', type: 'select', default: 'one', options: [{ value: 'one', label: '1' }, { value: 'two', label: '2' }] },
    ];

    it('keeps good values, including false and the empty string', () => {
      expect(resolveFields(fields, { b: false, s: '', o: 'two' })).toEqual({ b: false, s: '', o: 'two' });
    });

    it('falls back to the default for values of the wrong type', () => {
      expect(resolveFields(fields, { b: 'false' as unknown as boolean, s: 5 as unknown as string, o: 2 as unknown as string })).toEqual({ b: true, s: 'dflt', o: 'one' });
      expect(resolveFields(fields, { b: 0 as unknown as boolean })).toMatchObject({ b: true });
    });

    it('falls back when a select holds something that is not one of its options', () => {
      expect(resolveFields(fields, { o: 'three' }).o).toBe('one');
      expect(resolveFields(fields, { o: 'One' }).o).toBe('one');
      expect(resolveFields(fields, { o: 'two' }).o).toBe('two');
    });
  });
});

describe('typed reads', () => {
  const config = { n: 3, b: false, s: 'text' };

  it('return the value when the type matches', () => {
    expect(numberField(config, 'n')).toBe(3);
    expect(booleanField(config, 'b')).toBe(false);
    expect(stringField(config, 's')).toBe('text');
  });

  it('fail loudly, naming the field, when it is missing or of another type', () => {
    expect(() => numberField(config, 's')).toThrow('Preset field "s" is not a number.');
    expect(() => numberField(config, 'missing')).toThrow('Preset field "missing" is not a number.');
    expect(() => booleanField(config, 'n')).toThrow('Preset field "n" is not a boolean.');
    expect(() => stringField(config, 'b')).toThrow('Preset field "b" is not a string.');
  });
});
