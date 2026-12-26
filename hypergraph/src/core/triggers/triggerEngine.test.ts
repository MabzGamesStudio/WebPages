import { describe, expect, it, vi } from 'vitest';
import type { ObjectRef, Project, TriggerAction, TriggerEvent } from '../../types';
import { createTriggerHarness } from '../testing/triggerHarness';
import { MAX_EVENTS_PER_CASCADE, TriggerEngine, type TriggerEngineDeps, type TriggerLogEntry } from './triggerEngine';
import { createSystemEvent } from './triggerEvents';
import type { ResolvedBinding } from './triggerResolver';

const emitAction = (event: string): TriggerAction => ({ kind: 'emit', event, scope: 'global' });

/** A scene with one node and a hand-driven `execute`, to watch exactly what the engine does. */
function setup(options: { maxDepth?: number } = {}) {
  const t = createTriggerHarness();
  const { h } = t;
  const A = h.node('A');
  const a: ObjectRef = { kind: 'node', id: A.id };
  if (options.maxDepth !== undefined) {
    h.project = { ...h.project, settings: { ...h.project.settings, maxTriggerDepth: options.maxDepth } };
  }

  const executed: Array<{ binding: ResolvedBinding; event: TriggerEvent }> = [];
  const transactions: string[] = [];
  const log: TriggerLogEntry[] = [];
  let behaviour: (binding: ResolvedBinding, event: TriggerEvent) => void = () => {};

  const deps: TriggerEngineDeps = {
    getProject: (): Project => h.project,
    execute: (binding, event) => {
      executed.push({ binding, event });
      behaviour(binding, event);
    },
    runInTransaction: (label, fn) => {
      transactions.push(label);
      return fn();
    },
    now: () => 42,
  };
  const engine = new TriggerEngine(deps);
  engine.log.subscribe((entry) => log.push(entry));

  const names = () => executed.map((e) => e.event.name);
  return { ...t, A, a, engine, executed, transactions, log, names, onExecute: (fn: typeof behaviour) => (behaviour = fn) };
}

describe('TriggerEngine.dispatch', () => {
  it('runs every matching binding in order and logs what fired', () => {
    const { h, a, engine, executed, log, addTrigger } = setup();
    const first = addTrigger(a, { kind: 'global', event: 'go' }, emitAction('one'));
    const second = addTrigger(a, { kind: 'global', event: 'go' }, emitAction('two'));
    engine.dispatch(createSystemEvent('go', h.rootId));
    expect(executed.map((e) => e.binding.entryId)).toEqual([first, second]);
    expect(log).toHaveLength(1);
    expect(log[0]).toMatchObject({ timestamp: 42, event: { name: 'go' } });
    expect(log[0].fired.map((b) => b.entryId)).toEqual([first, second]);
    expect(log[0].error).toBeUndefined();
  });

  it('logs events that nothing listens to', () => {
    const { h, engine, executed, log } = setup();
    engine.dispatch(createSystemEvent('lonely', h.rootId));
    expect(executed).toEqual([]);
    expect(log).toHaveLength(1);
    expect(log[0].fired).toEqual([]);
  });

  it('wraps the whole cascade in ONE transaction named after the first event', () => {
    const { h, a, engine, transactions, onExecute, addTrigger, names } = setup();
    addTrigger(a, { kind: 'global', event: 'a' }, emitAction('b'));
    addTrigger(a, { kind: 'global', event: 'b' }, emitAction('c'));
    onExecute((binding, event) => {
      if (binding.action.kind === 'emit') engine.emitFrom(event, binding.action.event, 'global', binding.owner);
    });
    engine.dispatch(createSystemEvent('a', h.rootId));
    expect(names()).toEqual(['a', 'b']);
    expect(transactions).toEqual(['Trigger: a']);
  });

  it('handles raised events breadth-first, after the rest of the current event', () => {
    const { h, a, engine, addTrigger, executed, onExecute } = setup();
    addTrigger(a, { kind: 'global', event: 'x' }, emitAction('y')); // raises y
    addTrigger(a, { kind: 'global', event: 'x' }, emitAction('z')); // raises z
    addTrigger(a, { kind: 'global', event: 'y' }, emitAction('after-y'));
    addTrigger(a, { kind: 'global', event: 'z' }, emitAction('after-z'));
    onExecute((binding, event) => {
      if (binding.action.kind === 'emit' && event.name === 'x') engine.emitFrom(event, binding.action.event, 'global', binding.owner);
    });
    engine.dispatch(createSystemEvent('x', h.rootId));
    expect(executed.map((e) => `${e.event.name}:${e.binding.action.kind === 'emit' ? e.binding.action.event : ''}`)).toEqual(['x:y', 'x:z', 'y:after-y', 'z:after-z']);
  });

  it('gives raised events the emitter as origin, one more depth and the requested scope and payload', () => {
    const { h, a, engine, addTrigger, executed, onExecute } = setup();
    addTrigger(a, { kind: 'global', event: 'x' }, emitAction('y'));
    addTrigger(a, { kind: 'global', event: 'y' }, emitAction('end'));
    onExecute((_binding, event) => {
      if (event.name === 'x') engine.emitFrom(event, 'y', 'self', a, { n: 1 });
    });
    engine.dispatch(createSystemEvent('x', h.rootId));
    const raised = executed[1].event;
    expect(raised).toMatchObject({ name: 'y', depth: 1, viewId: h.rootId, scope: 'self', payload: { n: 1 }, origin: { kind: 'script', objectKind: 'node', objectId: a.id } });
  });

  it('records a failing binding and carries on with the others and with later events', () => {
    const { h, a, engine, addTrigger, executed, log, onExecute } = setup();
    addTrigger(a, { kind: 'global', event: 'x' }, emitAction('boom'));
    addTrigger(a, { kind: 'global', event: 'x' }, emitAction('fine'));
    addTrigger(a, { kind: 'global', event: 'later' }, emitAction('later'));
    onExecute((binding, event) => {
      if (binding.action.kind === 'emit' && binding.action.event === 'boom') throw new Error('kaboom');
      if (binding.action.kind === 'emit' && binding.action.event === 'fine') engine.emitFrom(event, 'later', 'global', binding.owner);
    });
    engine.dispatch(createSystemEvent('x', h.rootId));
    expect(executed).toHaveLength(3);
    expect(log[0].error).toBe('kaboom');
    expect(log[0].fired).toHaveLength(2); // the failed one counts as fired
    expect(log[1].event.name).toBe('later');
    expect(log[1].error).toBeUndefined();
  });

  it('joins the messages when several bindings fail', () => {
    const { h, a, engine, addTrigger, log, onExecute } = setup();
    addTrigger(a, { kind: 'global', event: 'x' }, emitAction('1'));
    addTrigger(a, { kind: 'global', event: 'x' }, emitAction('2'));
    let n = 0;
    onExecute(() => {
      n += 1;
      throw new Error(`fail ${n}`);
    });
    engine.dispatch(createSystemEvent('x', h.rootId));
    expect(log[0].error).toBe('fail 1; fail 2');
  });

  it('survives a log listener that throws', () => {
    const { h, a, engine, addTrigger, executed } = setup();
    addTrigger(a, { kind: 'global', event: 'x' }, emitAction('1'));
    engine.log.subscribe(() => {
      throw new Error('bad listener');
    });
    expect(() => engine.dispatch(createSystemEvent('x', h.rootId))).not.toThrow();
    expect(executed).toHaveLength(1);
  });

  it('can be used again after the transaction wrapper threw', () => {
    const { h, a, addTrigger, executed } = setup();
    addTrigger(a, { kind: 'global', event: 'x' }, emitAction('1'));
    let fail = true;
    const engine = new TriggerEngine({
      getProject: () => h.project,
      execute: (binding, event) => void executed.push({ binding, event }),
      runInTransaction: (_label, fn) => {
        if (fail) throw new Error('no transaction');
        return fn();
      },
    });
    expect(() => engine.dispatch(createSystemEvent('x', h.rootId))).toThrow('no transaction');
    fail = false;
    engine.dispatch(createSystemEvent('x', h.rootId));
    expect(executed).toHaveLength(1);
  });
});

describe('TriggerEngine: runaway cascades', () => {
  /** Every handling of "loop" raises "loop" again. */
  function loopingScene(maxDepth: number) {
    const s = setup({ maxDepth });
    s.addTrigger(s.a, { kind: 'global', event: 'loop' }, emitAction('loop'));
    s.onExecute((binding, event) => s.engine.emitFrom(event, 'loop', 'global', binding.owner));
    return s;
  }

  it('stops delivering once an event is more than maxTriggerDepth hops from the first', () => {
    const { h, engine, executed, log } = loopingScene(3);
    engine.dispatch(createSystemEvent('loop', h.rootId));
    expect(executed.map((e) => e.event.depth)).toEqual([0, 1, 2, 3]);
    const last = log[log.length - 1];
    expect(last.event.depth).toBe(4);
    expect(last.error).toBe('Trigger depth limit (3) reached; "loop" was not delivered');
    expect(last.fired).toEqual([]);
  });

  it('maxTriggerDepth 0 runs only the first event', () => {
    const { h, engine, executed } = loopingScene(0);
    engine.dispatch(createSystemEvent('loop', h.rootId));
    expect(executed).toHaveLength(1);
  });

  it('falls back to a sane limit when the setting is not a number', () => {
    const { h, engine, executed } = loopingScene(Number.NaN);
    engine.dispatch(createSystemEvent('loop', h.rootId));
    expect(executed).toHaveLength(33); // depths 0..32
  });

  it('does not let a dispatch from inside a handler restart the chain at depth 0', () => {
    const { h, a, engine, addTrigger, executed, onExecute } = setup({ maxDepth: 5 });
    addTrigger(a, { kind: 'global', event: 'again' }, emitAction('again'));
    onExecute(() => engine.dispatch(createSystemEvent('again', h.rootId))); // e.g. viewEnter -> enter -> viewEnter
    engine.dispatch(createSystemEvent('again', h.rootId));
    expect(executed.map((e) => e.event.depth)).toEqual([0, 1, 2, 3, 4, 5]);
  });

  it('caps the number of events in one cascade even when depth is huge', () => {
    const { h, a, engine, addTrigger, executed, log, onExecute } = setup({ maxDepth: 1000 });
    addTrigger(a, { kind: 'global', event: 'fan' }, emitAction('fan'));
    onExecute((binding, event) => {
      engine.emitFrom(event, 'fan', 'global', binding.owner);
      engine.emitFrom(event, 'fan', 'global', binding.owner);
    });
    engine.dispatch(createSystemEvent('fan', h.rootId));
    expect(executed.length).toBe(MAX_EVENTS_PER_CASCADE);
    expect(log[log.length - 1].error).toMatch(/Too many events/);
  });

  it('starts counting afresh for the next cascade', () => {
    const { h, engine, executed } = loopingScene(2);
    engine.dispatch(createSystemEvent('loop', h.rootId));
    engine.dispatch(createSystemEvent('loop', h.rootId));
    expect(executed).toHaveLength(6);
  });
});

describe('TriggerEngine: setDeps', () => {
  it('uses the new dependencies for later dispatches', () => {
    const { h, a, addTrigger, engine } = setup();
    addTrigger(a, { kind: 'global', event: 'x' }, emitAction('1'));
    const execute = vi.fn();
    engine.setDeps({ getProject: () => h.project, execute, runInTransaction: (_l, fn) => fn() });
    engine.dispatch(createSystemEvent('x', h.rootId));
    expect(execute).toHaveBeenCalledTimes(1);
  });
});

describe('TriggerEngine: onEvent', () => {
  function withOnEvent(onEvent: NonNullable<TriggerEngineDeps['onEvent']>) {
    const t = setup();
    const executed: string[] = [];
    const engine = new TriggerEngine({
      getProject: () => t.h.project,
      execute: (binding) => void executed.push(binding.entryId),
      runInTransaction: (_label, fn) => fn(),
      onEvent,
    });
    const log: TriggerLogEntry[] = [];
    engine.log.subscribe((entry) => log.push(entry));
    return { ...t, engine, executed, log };
  }

  it('is told about every delivered event, in order, before its bindings run', () => {
    const t = setup();
    t.addTrigger(t.a, { kind: 'global', event: 'go' }, emitAction('next'));
    const order: string[] = [];
    const engine: TriggerEngine = new TriggerEngine({
      getProject: () => t.h.project,
      execute: (_binding, event) => {
        order.push(`run:${event.name}`);
        engine.dispatch({ ...createSystemEvent('next', t.h.rootId), depth: event.depth + 1 }); // queued: handled after this event
      },
      runInTransaction: (_label, fn) => fn(),
      onEvent: (event) => void order.push(`event:${event.name}`),
    });
    engine.dispatch(createSystemEvent('go', t.h.rootId));
    expect(order).toEqual(['event:go', 'run:go', 'event:next']);
  });

  it('receives the event and the project the bindings are resolved against', () => {
    const seen: Array<[string, Project]> = [];
    const t = withOnEvent((event, project) => void seen.push([event.name, project]));
    t.engine.dispatch(createSystemEvent('hello', t.h.rootId));
    expect(seen).toEqual([['hello', t.h.project]]);
  });

  it('is not told about an event dropped by the depth limit', () => {
    const names: string[] = [];
    const t = withOnEvent((event) => void names.push(event.name));
    t.h.project = { ...t.h.project, settings: { ...t.h.project.settings, maxTriggerDepth: 0 } };
    t.engine.dispatch(createSystemEvent('first', t.h.rootId));
    t.engine.dispatch({ ...createSystemEvent('deep', t.h.rootId), depth: 1 });
    expect(names).toEqual(['first']);
  });

  it('a throw is logged, and the bindings still run', () => {
    const t = withOnEvent(() => {
      throw new Error('animation start failed');
    });
    const entry = t.addTrigger(t.a, { kind: 'global', event: 'go' }, emitAction('x'));
    t.engine.dispatch(createSystemEvent('go', t.h.rootId));
    expect(t.executed).toEqual([entry]);
    expect(t.log).toHaveLength(1);
    expect(t.log[0].error).toBe('animation start failed');
    expect(t.log[0].fired).toHaveLength(1);
  });

  it('is optional', () => {
    const t = setup();
    t.addTrigger(t.a, { kind: 'global', event: 'go' }, emitAction('x'));
    t.engine.dispatch(createSystemEvent('go', t.h.rootId));
    expect(t.executed).toHaveLength(1);
  });
});
