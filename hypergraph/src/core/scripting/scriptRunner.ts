import type { JsonValue, Project, ScriptDataEntry, ScriptParam, TriggerEvent } from '../../types';
import { getObject, getView } from '../model/queries';
import type { ResolvedBinding } from '../triggers/triggerResolver';
import { createScriptApi, type ScriptApiDeps } from './scriptApi';
import { compileScript, ScriptError } from './scriptSandbox';

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function isThenable(value: unknown): value is PromiseLike<unknown> {
  return typeof value === 'object' && value !== null && typeof (value as { then?: unknown }).then === 'function';
}

/**
 * Executes a resolved `runScript` binding:
 *   1. skip quietly when scripting is switched off in the project settings
 *   2. locate the ScriptDataEntry on the owner
 *   3. merge default params with binding args
 *   4. compile (cached by source) and call with a fresh ScriptApi
 * Any failure is thrown as a ScriptError that names the script and its owner; the TriggerEngine
 * catches it and records it in the trigger log instead of crashing the editor.
 * A script that returns a Promise is not awaited; if it rejects, the reason goes to `api.log`.
 */
export function runScriptBinding(project: Project, binding: ResolvedBinding, event: TriggerEvent, deps: ScriptApiDeps): void {
  const { action, owner } = binding;
  if (action.kind !== 'runScript') throw new ScriptError(`Not a runScript binding: ${action.kind}`);
  if (!project.settings.scriptingEnabled) return;

  const view = getView(project, event.viewId);
  const object = view ? getObject(view, owner) : undefined;
  if (!object) throw new ScriptError(`The ${owner.kind} that owns this script no longer exists (${owner.id})`);

  const entry = object.data.find((e): e is ScriptDataEntry => e.kind === 'script' && e.id === action.scriptEntryId);
  if (!entry) throw new ScriptError(`Script entry ${action.scriptEntryId} not found on "${object.name}"`);

  const where = `Script "${entry.name}" on "${object.name}"`;
  try {
    const args = resolveScriptArgs(entry.params, action.args);
    const result = compileScript(entry.source)(createScriptApi(deps, owner, event, args), args);
    if (isThenable(result)) {
      result.then(undefined, (reason: unknown) => deps.log(`${where} failed: ${messageOf(reason)}`));
    }
  } catch (error) {
    throw new ScriptError(`${where}: ${messageOf(error)}`, { cause: error });
  }
}

function setOwn(target: Record<string, JsonValue>, key: string, value: JsonValue): void {
  // defineProperty so a key like "__proto__" (it can come from an imported file) stays plain data.
  Object.defineProperty(target, key, { value, enumerable: true, writable: true, configurable: true });
}

/** Coerces `value` to the declared type, or returns undefined when it cannot be made to fit. */
function coerce(type: ScriptParam['type'], value: JsonValue): JsonValue | undefined {
  switch (type) {
    case 'json':
      return value;
    case 'string':
      if (typeof value === 'string') return value;
      if (value === null) return undefined;
      return typeof value === 'object' ? JSON.stringify(value) : String(value);
    case 'number': {
      if (typeof value === 'number') return Number.isFinite(value) ? value : undefined;
      if (typeof value === 'boolean') return value ? 1 : 0;
      if (typeof value === 'string' && value.trim() !== '') {
        const n = Number(value);
        return Number.isFinite(n) ? n : undefined;
      }
      return undefined;
    }
    case 'boolean': {
      if (typeof value === 'boolean') return value;
      if (typeof value === 'number') return value !== 0;
      if (typeof value === 'string') {
        const text = value.trim().toLowerCase();
        if (text === 'true') return true;
        if (text === 'false') return false;
      }
      return undefined;
    }
    default:
      return value;
  }
}

/**
 * Evaluates a script's declared params against supplied args. For every declared param the
 * supplied value wins, coerced to the declared type (numeric strings become numbers, "true"
 * becomes true, ...); when it is missing or cannot be coerced the default is used, and when
 * there is no usable default the value is null. Supplied args that are not declared pass
 * through unchanged so ad-hoc args keep working.
 */
export function resolveScriptArgs(
  params: Array<{ name: string; type?: ScriptParam['type']; default?: JsonValue }>,
  supplied: Record<string, JsonValue> | undefined,
): Record<string, JsonValue> {
  const result: Record<string, JsonValue> = {};
  const declared = new Set(params.map((p) => p.name));

  if (supplied) {
    for (const key of Object.keys(supplied)) {
      if (!declared.has(key) && supplied[key] !== undefined) setOwn(result, key, supplied[key]);
    }
  }

  for (const param of params) {
    const type = param.type ?? 'json';
    const given = supplied && Object.hasOwn(supplied, param.name) ? supplied[param.name] : undefined;
    let value: JsonValue | undefined = given === undefined ? undefined : coerce(type, given);
    if (value === undefined && param.default !== undefined) value = coerce(type, param.default) ?? param.default;
    setOwn(result, param.name, value ?? null);
  }
  return result;
}
