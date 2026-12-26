import type { ScriptApi } from '../../types';

export type CompiledScript = (api: ScriptApi, args: Record<string, unknown>) => unknown;

/** A script failed to compile or threw while running; `message` is safe to show to the person. */
export class ScriptError extends Error {
  constructor(message: string, options?: { cause?: unknown }) {
    super(message, options);
    this.name = 'ScriptError';
  }
}

/** Keeps compiled functions for recently used sources (a click handler is compiled once, not per click). */
const CACHE_LIMIT = 256;
const cache = new Map<string, CompiledScript>();

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/**
 * Compiles user JavaScript into a function of (api, args). The source is a function BODY: it may
 * `return` a value, runs in strict mode, and sees only `api` and `args` plus the usual globals.
 * Compiled functions are cached by source. Throws ScriptError for syntax errors.
 *
 * NOTE: `new Function` is NOT a security boundary, and it cannot interrupt an endless loop.
 * It is acceptable for a local, single-user tool where the person runs their own projects.
 * Before sharing/loading untrusted project files, run scripts in a sandboxed iframe or Worker and
 * proxy ScriptApi over postMessage. Keep this module as the single place that would change.
 */
export function compileScript(source: string): CompiledScript {
  const cached = cache.get(source);
  if (cached) {
    // Refresh recency (Map keeps insertion order).
    cache.delete(source);
    cache.set(source, cached);
    return cached;
  }

  let compiled: CompiledScript;
  try {
    compiled = new Function('api', 'args', `"use strict";\n${source}`) as CompiledScript;
  } catch (error) {
    throw new ScriptError(`Syntax error: ${messageOf(error)}`, { cause: error });
  }

  cache.set(source, compiled);
  if (cache.size > CACHE_LIMIT) cache.delete(cache.keys().next().value as string);
  return compiled;
}

/** Syntax-checks without running (for the editor's live error display). */
export function checkSyntax(source: string): { ok: true } | { ok: false; message: string } {
  try {
    compileScript(source);
    return { ok: true };
  } catch (error) {
    return { ok: false, message: messageOf(error) };
  }
}

/** Test hook: forget every compiled script. */
export function clearScriptCache(): void {
  cache.clear();
}

/** Test hook: how many sources are cached. */
export function scriptCacheSize(): number {
  return cache.size;
}
