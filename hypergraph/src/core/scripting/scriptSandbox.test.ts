import { beforeEach, describe, expect, it } from 'vitest';
import type { ScriptApi } from '../../types';
import { checkSyntax, clearScriptCache, compileScript, ScriptError, scriptCacheSize } from './scriptSandbox';

const api = {} as ScriptApi;

beforeEach(() => clearScriptCache());

describe('compileScript', () => {
  it('compiles a function body that sees api and args and can return a value', () => {
    expect(compileScript('return args.a + args.b')(api, { a: 2, b: 3 })).toBe(5);
    const marker = { tag: 'api' } as unknown as ScriptApi;
    expect(compileScript('return api')(marker, {})).toBe(marker);
  });

  it('runs in strict mode (no accidental globals, `this` is undefined)', () => {
    expect(() => compileScript('leaked = 1')(api, {})).toThrow(ReferenceError);
    expect(compileScript('return this')(api, {})).toBeUndefined();
  });

  it('turns syntax errors into a ScriptError', () => {
    expect(() => compileScript('let = = 1')).toThrow(ScriptError);
    expect(() => compileScript('return (')).toThrow(/Syntax error/);
  });

  it('does not cache sources that failed to compile', () => {
    expect(() => compileScript('return (')).toThrow();
    expect(scriptCacheSize()).toBe(0);
  });

  it('returns the same compiled function for the same source', () => {
    expect(compileScript('return 1')).toBe(compileScript('return 1'));
    expect(compileScript('return 1')).not.toBe(compileScript('return 2'));
  });

  it('keeps the cache bounded and forgets the least recently used source first', () => {
    const first = compileScript('return "first"');
    for (let i = 0; i < 255; i += 1) compileScript(`return ${i}`);
    expect(scriptCacheSize()).toBe(256);
    expect(compileScript('return "first"')).toBe(first); // refreshes its recency
    compileScript('return "newest"'); // evicts the oldest entry, which is now `return 0`
    expect(scriptCacheSize()).toBe(256);
    expect(compileScript('return "first"')).toBe(first);
    const evicted = compileScript('return 0');
    expect(scriptCacheSize()).toBe(256);
    expect(evicted(api, {})).toBe(0);
  });
});

describe('checkSyntax', () => {
  it('accepts valid code without running it', () => {
    const ran: string[] = [];
    (globalThis as { __ran?: string[] }).__ran = ran;
    expect(checkSyntax('globalThis.__ran.push("ran")')).toEqual({ ok: true });
    expect(ran).toEqual([]);
    delete (globalThis as { __ran?: string[] }).__ran;
  });

  it('reports the problem for invalid code', () => {
    const result = checkSyntax('function (');
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.message).toMatch(/Syntax error/);
  });

  it('accepts an empty script', () => {
    expect(checkSyntax('')).toEqual({ ok: true });
  });
});
