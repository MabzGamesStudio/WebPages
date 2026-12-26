import { describe, expect, it } from 'vitest';
import { formatLogArgs, MAX_LOG_LENGTH } from './formatLog';

describe('formatLogArgs', () => {
  it('joins the arguments with one space; strings are printed as they are', () => {
    expect(formatLogArgs(['hello', 'world'])).toBe('hello world');
    expect(formatLogArgs(['a', 1, true])).toBe('a 1 true');
    expect(formatLogArgs([])).toBe('');
    expect(formatLogArgs([''])).toBe('');
    expect(formatLogArgs(['', 'x'])).toBe(' x');
  });

  it('prints objects and arrays as JSON', () => {
    expect(formatLogArgs([{ a: 1, b: [2, 3] }])).toBe('{"a":1,"b":[2,3]}');
    expect(formatLogArgs([[1, 'two']])).toBe('[1,"two"]');
    expect(formatLogArgs([null])).toBe('null');
  });

  it('prints the values JSON cannot hold', () => {
    expect(formatLogArgs([undefined])).toBe('undefined');
    expect(formatLogArgs([Number.NaN, Number.POSITIVE_INFINITY, -0])).toBe('NaN Infinity 0');
    expect(formatLogArgs([10n])).toBe('10n');
    expect(formatLogArgs([Symbol('s')])).toBe('Symbol(s)');
    expect(formatLogArgs([function named() {}])).toBe('[function named]');
    expect(formatLogArgs([() => 1])).toBe('[function]');
  });

  it('prints an error as name and message', () => {
    expect(formatLogArgs([new TypeError('bad value')])).toBe('TypeError: bad value');
    expect(formatLogArgs([new Error('')])).toBe('Error');
  });

  it('survives circular objects and objects whose toJSON throws', () => {
    const loop: Record<string, unknown> = {};
    loop.self = loop;
    expect(formatLogArgs([loop])).toBe('[unprintable object]');
    expect(formatLogArgs([{ toJSON: () => { throw new Error('no'); } }])).toBe('[unprintable object]');
  });

  it('falls back to String() for an object JSON turns into nothing', () => {
    expect(formatLogArgs([{ toJSON: () => undefined }])).toBe('[object Object]');
  });

  it('cuts a very long line and says how much was dropped', () => {
    const text = formatLogArgs(['x'.repeat(MAX_LOG_LENGTH + 30)]);
    expect(text).toBe(`${'x'.repeat(MAX_LOG_LENGTH)}… (30 more characters)`);
    expect(formatLogArgs(['x'.repeat(MAX_LOG_LENGTH)])).toBe('x'.repeat(MAX_LOG_LENGTH));
    expect(MAX_LOG_LENGTH).toBe(2000);
  });
});
