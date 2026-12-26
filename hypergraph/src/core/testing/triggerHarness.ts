/**
 * Test helper: a project harness plus a TriggerEngine wired exactly like store/engines.ts wires it
 * (executeBinding + ScriptApiDeps + one history transaction per cascade), with every outside
 * effect (animations, navigation, logging) recorded in `calls` instead of performed.
 */
import type { DataEntry, JsonValue, MutationMeta, ObjectRef, ScriptParam, TriggerAction, TriggerSource } from '../../types';
import { newId } from '../../utils/id';
import { updateEdge, updateNode } from '../model/mutations';
import { findObjectById } from '../model/queries';
import type { ScriptApiDeps } from '../scripting/scriptApi';
import { executeBinding } from '../triggers/executeBinding';
import { TriggerEngine, type TriggerLogEntry } from '../triggers/triggerEngine';
import { createHarness } from './harness';

export function createTriggerHarness() {
  const h = createHarness();

  const calls = {
    metas: [] as MutationMeta[],
    animations: [] as Array<[string, string]>,
    stops: [] as Array<[string, string | undefined]>,
    animated: [] as Array<[string, string, unknown]>,
    entered: [] as ObjectRef[],
    exited: 0,
    logs: [] as unknown[][],
  };

  const deps: ScriptApiDeps = {
    getProject: () => h.project,
    mutate: (label, recipe, meta) => {
      calls.metas.push(meta);
      h.run(label, recipe, meta);
    },
    playAnimation: (objectId, animationId) => void calls.animations.push([objectId, animationId]),
    stopAnimation: (objectId, animationId) => void calls.stops.push([objectId, animationId]),
    setAnimatedProperty: (objectId, property, value) => void calls.animated.push([objectId, property, value]),
    emit: (parent, name, scope, self, payload) => engine.emitFrom(parent, name, scope, self, payload),
    enterSubgraph: (ref) => void calls.entered.push(ref),
    exitSubgraph: () => void (calls.exited += 1),
    log: (...args) => void calls.logs.push(args),
  };

  const engine: TriggerEngine = new TriggerEngine({
    getProject: () => h.project,
    execute: (binding, event) => executeBinding(binding, event, deps),
    runInTransaction: (label, fn) => {
      h.history.beginTransaction(label, { source: 'trigger' });
      try {
        return fn();
      } finally {
        h.history.endTransaction();
      }
    },
    now: () => 0,
  });

  const log: TriggerLogEntry[] = [];
  engine.log.subscribe((entry) => log.push(entry));

  /** Appends a data entry to a node or edge; returns the entry id. */
  function addEntry(ref: ObjectRef, entry: DataEntry): string {
    const found = findObjectById(h.project, ref.id);
    if (!found) throw new Error(`No object ${ref.id}`);
    const data = [...found.object.data, entry];
    h.run('Add data', (d) =>
      ref.kind === 'node' ? updateNode(d, found.viewId, ref.id, { data }) : updateEdge(d, found.viewId, ref.id, { data }),
    );
    return entry.id;
  }

  function addScript(ref: ObjectRef, name: string, source: string, params: ScriptParam[] = []): string {
    return addEntry(ref, { id: newId('data_'), kind: 'script', name, language: 'javascript', source, params });
  }

  function addTrigger(ref: ObjectRef, source: TriggerSource, action: TriggerAction, enabled = true, name = 'trigger'): string {
    return addEntry(ref, { id: newId('data_'), kind: 'trigger', name, binding: { source, action, enabled } });
  }

  /** Trigger that runs `scriptName` (added earlier) when `source` matches; returns the script entry id. */
  function addScriptTrigger(ref: ObjectRef, source: TriggerSource, source_js: string, args?: Record<string, JsonValue>, params: ScriptParam[] = []): string {
    const scriptEntryId = addScript(ref, 'script', source_js, params);
    addTrigger(ref, source, { kind: 'runScript', scriptEntryId, args });
    return scriptEntryId;
  }

  return { h, deps, engine, calls, log, addEntry, addScript, addTrigger, addScriptTrigger };
}
