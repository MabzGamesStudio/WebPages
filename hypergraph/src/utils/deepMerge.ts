import type { DeepPartial } from '../types';

const FORBIDDEN_KEYS = new Set(['__proto__', 'constructor', 'prototype']);

export function isPlainObject(value: unknown): value is Record<string, unknown> {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return false;
  const proto = Object.getPrototypeOf(value);
  return proto === Object.prototype || proto === null;
}

/** Structured deep clone of JSON-compatible data (used for sandbox copies and presets). */
export function deepClone<T>(value: T): T {
  return structuredClone(value);
}

/**
 * Recursive clone of plain data (objects, arrays, primitives). Unlike `structuredClone` it also
 * works on Immer draft proxies, so values read from a draft can be safely written back elsewhere.
 * Use it for every value that crosses into a mutation recipe from a caller.
 */
export function cloneData<T>(value: T): T {
  if (Array.isArray(value)) return value.map((v) => cloneData(v)) as T;
  if (isPlainObject(value)) {
    const out: Record<string, unknown> = {};
    for (const key of Object.keys(value)) {
      if (FORBIDDEN_KEYS.has(key)) continue;
      out[key] = cloneData(value[key]);
    }
    return out as T;
  }
  return value;
}

/** Structural equality for plain JSON-like data (key order independent for objects). */
export function deepEqual(a: unknown, b: unknown): boolean {
  if (Object.is(a, b)) return true;
  if (Array.isArray(a)) {
    return Array.isArray(b) && a.length === b.length && a.every((v, i) => deepEqual(v, b[i]));
  }
  if (isPlainObject(a) && isPlainObject(b)) {
    const keysA = Object.keys(a);
    if (keysA.length !== Object.keys(b).length) return false;
    return keysA.every((k) => Object.prototype.hasOwnProperty.call(b, k) && deepEqual(a[k], b[k]));
  }
  return false;
}

/**
 * True when `patch` is a different variant of a discriminated union than `base`
 * (`{kind:'solid',...}` vs `{kind:'gradient',...}`). Such values are replaced, not merged, so no
 * stale fields of the old variant survive.
 */
function replacesVariant(base: Record<string, unknown>, patch: Record<string, unknown>): boolean {
  return patch.kind !== undefined && base.kind !== patch.kind;
}

/**
 * Returns `base` overlaid with `patch`. Plain objects merge recursively; arrays and primitives
 * in `patch` replace the base value; a different union variant (`kind`) replaces the whole
 * object; `undefined` in a patch is skipped. Never mutates its inputs and returns `base` itself
 * (same reference) when nothing changes.
 * Used by appearance resolution (defaults <- tag styles <- object <- animation overrides).
 */
export function deepMerge<T>(base: T, patch: DeepPartial<T> | undefined): T {
  if (patch === undefined) return base;
  if (!isPlainObject(base) || !isPlainObject(patch)) return cloneData(patch) as T;
  if (replacesVariant(base, patch)) return cloneData(patch) as T;

  let result: Record<string, unknown> | null = null;
  for (const key of Object.keys(patch)) {
    if (FORBIDDEN_KEYS.has(key)) continue;
    const patchValue = (patch as Record<string, unknown>)[key];
    if (patchValue === undefined) continue;
    const baseValue = base[key];
    const merged = isPlainObject(baseValue) && isPlainObject(patchValue)
      ? deepMerge(baseValue, patchValue as DeepPartial<typeof baseValue>)
      : cloneData(patchValue);
    if (deepEqual(baseValue, merged)) continue;
    result ??= { ...base };
    result[key] = merged;
  }
  return (result ?? base) as T;
}

/**
 * Merges `patch` INTO `target` in place (for Immer drafts). Same rules as deepMerge: plain
 * objects recurse, everything else is replaced by a clone. Keys listed in `skip` (top level only)
 * are ignored, which is how identity fields (id, kind, ...) are protected.
 */
export function mergeInto(
  target: Record<string, unknown>,
  patch: Record<string, unknown>,
  skip: ReadonlySet<string> = new Set(),
): void {
  for (const key of Object.keys(patch)) {
    if (FORBIDDEN_KEYS.has(key) || skip.has(key)) continue;
    const value = patch[key];
    if (value === undefined) continue;
    const existing = target[key];
    if (isPlainObject(existing) && isPlainObject(value) && !replacesVariant(existing, value)) mergeInto(existing, value);
    else target[key] = cloneData(value);
  }
}

/**
 * Removes the value at a dotted path and prunes parents that become empty, so a sparse object
 * (an appearance that only stores explicit overrides) stays sparse. Missing paths are a no-op.
 * Returns true when something was removed.
 */
export function deleteByPath(target: Record<string, unknown>, path: string): boolean {
  const keys = path.split('.');
  if (keys.some((k) => k === '' || FORBIDDEN_KEYS.has(k))) {
    throw new Error(`Invalid property path: "${path}"`);
  }
  const trail: Array<Record<string, unknown>> = [target];
  for (let i = 0; i < keys.length - 1; i += 1) {
    const next = trail[i][keys[i]];
    if (!isPlainObject(next)) return false;
    trail.push(next);
  }
  const last = keys[keys.length - 1];
  if (!Object.hasOwn(trail[trail.length - 1], last)) return false;
  delete trail[trail.length - 1][last];
  for (let i = trail.length - 1; i > 0; i -= 1) {
    if (Object.keys(trail[i]).length > 0) break;
    delete trail[i - 1][keys[i - 1]];
  }
  return true;
}

/** Sets `value` at a dotted path ("label.style.color") on `target`, creating objects as needed. */
export function setByPath(target: Record<string, unknown>, path: string, value: unknown): void {
  const keys = path.split('.');
  if (keys.some((k) => k === '' || FORBIDDEN_KEYS.has(k))) {
    throw new Error(`Invalid property path: "${path}"`);
  }
  let cursor = target;
  for (let i = 0; i < keys.length - 1; i += 1) {
    const next = cursor[keys[i]];
    if (isPlainObject(next)) {
      cursor = next;
    } else {
      const created: Record<string, unknown> = {};
      cursor[keys[i]] = created;
      cursor = created;
    }
  }
  cursor[keys[keys.length - 1]] = value;
}

export function getByPath(source: unknown, path: string): unknown {
  let cursor: unknown = source;
  for (const key of path.split('.')) {
    if (typeof cursor !== 'object' || cursor === null || FORBIDDEN_KEYS.has(key)) return undefined;
    cursor = (cursor as Record<string, unknown>)[key];
  }
  return cursor;
}
