import { describe, expect, it } from 'vitest';
import { formatColor, lerpColor, normalizeColor, parseColor } from './color';
import { cloneData, deepEqual, deepMerge, deleteByPath, getByPath, mergeInto, setByPath } from './deepMerge';
import { distanceToSegment, expandRect, segmentIntersectsRect } from './math';

describe('color', () => {
  it('parses and normalizes equivalent spellings', () => {
    expect(normalizeColor('#FFF')).toBe('#ffffff');
    expect(normalizeColor('white')).toBe('#ffffff');
    expect(normalizeColor('rgb(255, 0, 0)')).toBe('#ff0000');
    expect(normalizeColor('hsl(120 100% 50%)')).toBe('#00ff00');
    expect(normalizeColor('rgba(0,0,0,0.5)')).toBe('#00000080');
    expect(normalizeColor('  NotAColor ')).toBe('notacolor');
    expect(parseColor('nope')).toBeNull();
  });

  it('interpolates in RGBA', () => {
    expect(lerpColor('#000000', '#ffffff', 0.5)).toBe('#808080');
    expect(formatColor({ r: 255, g: 0, b: 0, a: 1 })).toBe('#ff0000');
  });
});

describe('deepMerge', () => {
  const base = { a: 1, nested: { x: 1, y: 2 }, list: [1, 2] };

  it('merges plain objects recursively and replaces arrays', () => {
    expect(deepMerge(base, { nested: { y: 9 }, list: [3] })).toEqual({ a: 1, nested: { x: 1, y: 9 }, list: [3] });
  });

  it('never mutates inputs and preserves identity when nothing changes', () => {
    const snapshot = structuredClone(base);
    const merged = deepMerge(base, { nested: { x: 5 } });
    expect(base).toEqual(snapshot);
    expect(merged).not.toBe(base);
    expect(deepMerge(base, { nested: { x: 1 } })).toBe(base);
    expect(deepMerge(base, undefined)).toBe(base);
  });

  it('replaces a whole value when the union variant (kind) changes, but merges the same variant', () => {
    const solid = { fill: { kind: 'solid', color: '#111' }, other: 1 };
    const gradient = { kind: 'gradient', gradient: { kind: 'linear', angleDeg: 0 } };
    expect(deepMerge(solid, { fill: gradient } as never)).toEqual({ fill: gradient, other: 1 });
    expect(deepMerge(solid, { fill: { kind: 'solid', color: '#222' } })).toEqual({ fill: { kind: 'solid', color: '#222' }, other: 1 });
    expect(deepMerge(solid, { fill: { color: '#333' } })).toEqual({ fill: { kind: 'solid', color: '#333' }, other: 1 });

    const target: Record<string, unknown> = { fill: { kind: 'gradient', gradient: { angleDeg: 1 } } };
    mergeInto(target, { fill: { kind: 'solid', color: '#444' } });
    expect(target).toEqual({ fill: { kind: 'solid', color: '#444' } }); // no leftover "gradient" key
  });

  it('ignores prototype-polluting keys', () => {
    const evil = JSON.parse('{"__proto__": {"polluted": true}}');
    deepMerge(base, evil);
    cloneData(evil);
    expect(({} as Record<string, unknown>).polluted).toBeUndefined();
    expect(() => setByPath({}, '__proto__.x', 1)).toThrow();
  });
});

describe('paths and equality', () => {
  it('sets and gets dotted paths', () => {
    const target: Record<string, unknown> = {};
    setByPath(target, 'label.style.color', 'red');
    expect(target).toEqual({ label: { style: { color: 'red' } } });
    expect(getByPath(target, 'label.style.color')).toBe('red');
    expect(getByPath(target, 'label.missing.deep')).toBeUndefined();
  });

  it('deletes dotted paths and prunes parents that become empty', () => {
    const target: Record<string, unknown> = { a: { b: { c: 1, d: 2 } }, keep: 1 };
    expect(deleteByPath(target, 'a.b.c')).toBe(true);
    expect(target).toEqual({ a: { b: { d: 2 } }, keep: 1 });
    expect(deleteByPath(target, 'a.b.d')).toBe(true);
    expect(target).toEqual({ keep: 1 }); // a.b and a were pruned
    expect(deleteByPath(target, 'a.b.d')).toBe(false); // already gone
    expect(deleteByPath(target, 'keep.deeper')).toBe(false);
    expect(() => deleteByPath(target, 'constructor.prototype')).toThrow();
  });

  it('compares structurally', () => {
    expect(deepEqual({ a: [1, { b: 2 }] }, { a: [1, { b: 2 }] })).toBe(true);
    expect(deepEqual({ a: 1 }, { a: 1, b: undefined })).toBe(false);
  });
});

describe('geometry math', () => {
  it('measures distance to a segment, clamped at the ends', () => {
    expect(distanceToSegment({ x: 5, y: 3 }, { x: 0, y: 0 }, { x: 10, y: 0 })).toBe(3);
    expect(distanceToSegment({ x: -4, y: 3 }, { x: 0, y: 0 }, { x: 10, y: 0 })).toBe(5);
    expect(distanceToSegment({ x: 3, y: 4 }, { x: 0, y: 0 }, { x: 0, y: 0 })).toBe(5);
  });

  it('grows a rectangle evenly on every side', () => {
    expect(expandRect({ x: 10, y: 20, w: 30, h: 40 }, 5)).toEqual({ x: 5, y: 15, w: 40, h: 50 });
    expect(expandRect({ x: 0, y: 0, w: 10, h: 10 }, 0)).toEqual({ x: 0, y: 0, w: 10, h: 10 });
  });

  describe('segmentIntersectsRect', () => {
    const box = { x: 0, y: 0, w: 10, h: 10 };
    const hits = (ax: number, ay: number, bx: number, by: number) => segmentIntersectsRect({ x: ax, y: ay }, { x: bx, y: by }, box);

    it('is true when an endpoint is inside, or the segment lies entirely inside', () => {
      expect(hits(5, 5, 50, 50)).toBe(true);
      expect(hits(-50, -50, 5, 5)).toBe(true);
      expect(hits(2, 2, 8, 8)).toBe(true);
    });

    it('is true when the segment passes through with both endpoints outside', () => {
      expect(hits(-5, 5, 15, 5)).toBe(true); // horizontal through the middle
      expect(hits(5, -5, 5, 15)).toBe(true); // vertical through the middle
      expect(hits(-5, 5, 5, 15)).toBe(true); // diagonal clipping the lower-left corner region
      expect(hits(-5, -5, 15, 15)).toBe(true); // through opposite corners
      expect(hits(-5, 5, 5, -5)).toBe(true); // x + y = 0 just touches the top-left corner
    });

    it('is false when the segment stops short, runs alongside, or misses a corner', () => {
      expect(hits(-5, 5, -1, 5)).toBe(false); // ends before the box
      expect(hits(11, 5, 20, 5)).toBe(false); // starts after the box
      expect(hits(-5, -1, 15, -1)).toBe(false); // parallel, just above
      expect(hits(-5, 11, 15, 11)).toBe(false); // parallel, just below
      expect(hits(-1, -5, -1, 15)).toBe(false); // vertical, just left
      expect(hits(-5, 4, 4, -5)).toBe(false); // diagonal x + y = -1 passes just outside the top-left corner
    });

    it('treats a touch on the border as an intersection and handles a zero-length segment', () => {
      expect(hits(-5, 0, 15, 0)).toBe(true); // runs along the top border
      expect(hits(10, -5, 10, 15)).toBe(true); // runs along the right border
      expect(hits(5, 5, 5, 5)).toBe(true);
      expect(hits(20, 20, 20, 20)).toBe(false);
    });
  });
});
