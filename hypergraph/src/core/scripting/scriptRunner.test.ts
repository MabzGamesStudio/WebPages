import { describe, expect, it } from 'vitest';
import type { GraphNode, JsonValue, ObjectRef, ScriptParam } from '../../types';
import { updateNode } from '../model/mutations';
import { createTriggerHarness } from '../testing/triggerHarness';
import { createSystemEvent } from '../triggers/triggerEvents';
import type { ResolvedBinding } from '../triggers/triggerResolver';
import { resolveScriptArgs, runScriptBinding } from './scriptRunner';
import { ScriptError } from './scriptSandbox';

describe('resolveScriptArgs', () => {
  const param = (name: string, type: ScriptParam['type'], def?: JsonValue): ScriptParam => ({ name, type, default: def });

  it('uses defaults when nothing is supplied, and null when there is no default either', () => {
    expect(resolveScriptArgs([param('n', 'number', 5), param('s', 'string'), param('b', 'boolean', false)], undefined)).toEqual({ n: 5, s: null, b: false });
  });

  it('supplied values win over defaults', () => {
    expect(resolveScriptArgs([param('n', 'number', 5)], { n: 9 })).toEqual({ n: 9 });
    expect(resolveScriptArgs([param('j', 'json', { a: 1 })], { j: [1, 2] })).toEqual({ j: [1, 2] });
  });

  it('coerces to the declared type', () => {
    const params = [param('n', 'number'), param('s', 'string'), param('b', 'boolean')];
    expect(resolveScriptArgs(params, { n: ' 12.5 ', s: 7, b: 'TRUE' })).toEqual({ n: 12.5, s: '7', b: true });
    expect(resolveScriptArgs(params, { n: true, s: { a: 1 }, b: 0 })).toEqual({ n: 1, s: '{"a":1}', b: false });
    expect(resolveScriptArgs(params, { n: 3, s: true, b: 'false' })).toEqual({ n: 3, s: 'true', b: false });
  });

  it('falls back to the default (or null) when a supplied value cannot be coerced', () => {
    const params = [param('n', 'number', 4), param('m', 'number'), param('b', 'boolean', true), param('s', 'string', 'dflt')];
    expect(resolveScriptArgs(params, { n: 'abc', m: '', b: 'maybe', s: null })).toEqual({ n: 4, m: null, b: true, s: 'dflt' });
    expect(resolveScriptArgs([param('n', 'number')], { n: Number.POSITIVE_INFINITY as unknown as number })).toEqual({ n: null });
  });

  it('coerces the default too, and ignores explicit undefined', () => {
    expect(resolveScriptArgs([param('n', 'number', '7')], undefined)).toEqual({ n: 7 });
    expect(resolveScriptArgs([param('n', 'number', 1)], { n: undefined as unknown as JsonValue })).toEqual({ n: 1 });
  });

  it('passes undeclared args through unchanged', () => {
    expect(resolveScriptArgs([param('n', 'number', 1)], { extra: 'x', n: 2 })).toEqual({ extra: 'x', n: 2 });
  });

  it('keeps hostile keys as plain data', () => {
    const supplied = JSON.parse('{"__proto__": {"polluted": true}, "n": 1}') as Record<string, JsonValue>;
    const result = resolveScriptArgs([param('n', 'number')], supplied);
    expect(({} as Record<string, unknown>).polluted).toBeUndefined();
    expect(Object.getPrototypeOf(result)).toBe(Object.prototype);
    expect(Object.keys(result).sort()).toEqual(['__proto__', 'n']);
  });

  it('accepts params without a declared type as json', () => {
    expect(resolveScriptArgs([{ name: 'x', default: [1] }], { x: { a: 1 } })).toEqual({ x: { a: 1 } });
  });
});

describe('runScriptBinding', () => {
  function scene(source: string, params: ScriptParam[] = []) {
    const t = createTriggerHarness();
    const A = t.h.node('A');
    const ref: ObjectRef = { kind: 'node', id: A.id };
    const scriptEntryId = t.addScript(ref, 'my script', source, params);
    const binding = (args?: Record<string, JsonValue>): ResolvedBinding => ({ owner: ref, entryId: 'x', action: { kind: 'runScript', scriptEntryId, args } });
    const event = createSystemEvent('go', t.h.rootId);
    const run = (args?: Record<string, JsonValue>) => runScriptBinding(t.h.project, binding(args), event, t.deps);
    return { ...t, A, ref, scriptEntryId, binding, event, run };
  }

  it('runs the script with an api for its owner and the resolved args', () => {
    const { run, calls } = scene('api.log(api.self.kind, api.event.name, args.n, api.args.n)', [{ name: 'n', type: 'number', default: 1 }]);
    run({ n: '8' });
    expect(calls.logs).toEqual([['node', 'go', 8, 8]]);
  });

  it('does nothing when scripting is switched off in the project settings', () => {
    const { h, run, calls } = scene('api.log("ran")');
    h.project = { ...h.project, settings: { ...h.project.settings, scriptingEnabled: false } };
    run();
    expect(calls.logs).toEqual([]);
  });

  it('names the script and its owner when the script throws', () => {
    const { run } = scene('throw new Error("nope")');
    expect(() => run()).toThrow(ScriptError);
    expect(() => run()).toThrow('Script "my script" on "A": nope');
  });

  it('reports syntax errors the same way', () => {
    const { run } = scene('return (');
    expect(() => run()).toThrow(/Script "my script" on "A": Syntax error/);
  });

  it('fails clearly when the owner or the script entry is gone', () => {
    const { h, A, binding, event, deps, scriptEntryId } = scene('api.log(1)');
    const ghost: ResolvedBinding = { ...binding(), owner: { kind: 'node', id: 'ghost' } };
    expect(() => runScriptBinding(h.project, ghost, event, deps)).toThrow(/no longer exists/);

    h.run('Drop data', (d) => updateNode(d, h.rootId, A.id, { data: [] as GraphNode['data'] }));
    expect(() => runScriptBinding(h.project, binding(), event, deps)).toThrow(new RegExp(`${scriptEntryId} not found`));
  });

  it('rejects other kinds of action', () => {
    const { h, ref, event, deps } = scene('api.log(1)');
    const wrong: ResolvedBinding = { owner: ref, entryId: 'x', action: { kind: 'enterSubgraph' } };
    expect(() => runScriptBinding(h.project, wrong, event, deps)).toThrow(/Not a runScript binding/);
  });

  it('does not await a returned promise, and logs its rejection', async () => {
    const { run, calls } = scene('return Promise.reject(new Error("late"))');
    expect(() => run()).not.toThrow();
    await Promise.resolve();
    await Promise.resolve();
    expect(calls.logs).toEqual([['Script "my script" on "A" failed: late']]);
  });

  it('a script can only change the project through the api', () => {
    const { h, A, run } = scene('api.updateNode(api.self.id, { name: "renamed" })');
    run();
    expect(h.view().nodes[A.id].name).toBe('renamed');
  });
});
