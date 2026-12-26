import { describe, expect, it } from 'vitest';
import type { GraphEdge, GraphNode, ObjectRef } from '../../types';
import { createSubgraph } from '../model/mutations';
import { createTriggerHarness } from '../testing/triggerHarness';
import { buttonEventName, createSystemEvent, createUserEvent } from './triggerEvents';

/** A -e1-> B -e2-> C, D alone. Everything goes through the real resolver, engine, executor, scripts and history. */
function scene() {
  const t = createTriggerHarness();
  const { h } = t;
  const A = h.node('A', 0, 0);
  const B = h.node('B', 200, 0);
  const C = h.node('C', 400, 0);
  const D = h.node('D', 0, 300);
  const e1 = h.edge(A, B, 'e1');
  const e2 = h.edge(B, C, 'e2');
  const ref = (o: GraphNode | GraphEdge): ObjectRef => ({ kind: o.kind, id: o.id });
  const names = () => ({ A: h.view().nodes[A.id].name, B: h.view().nodes[B.id].name, C: h.view().nodes[C.id].name, D: h.view().nodes[D.id].name });
  return { ...t, A, B, C, D, e1, e2, ref, names };
}

describe('a click that cascades', () => {
  function wired() {
    const s = scene();
    s.addScriptTrigger(s.ref(s.A), { kind: 'click' }, 'api.updateNode(api.self.id, { name: "A clicked" }); api.emit("ping", { scope: "adjacent", payload: { from: api.self.id } });');
    s.addScriptTrigger(s.ref(s.B), { kind: 'adjacentNode', event: 'ping' }, 'api.updateNode(api.self.id, { name: "B heard " + api.event.payload.from.slice(0, 5) }); api.emit("pong");');
    s.addScriptTrigger(s.ref(s.C), { kind: 'global', event: 'pong' }, 'api.updateNode(api.self.id, { name: "C got pong" });');
    s.addScriptTrigger(s.ref(s.D), { kind: 'adjacentNode', event: 'ping' }, 'api.updateNode(api.self.id, { name: "D must not run" });');
    return s;
  }

  it('runs the whole chain: click -> adjacent ping -> global pong', () => {
    const { h, A, engine, names, log } = wired();
    engine.dispatch(createUserEvent('click', h.rootId, { kind: 'node', id: A.id }));
    expect(names()).toEqual({ A: 'A clicked', B: `B heard ${A.id.slice(0, 5)}`, C: 'C got pong', D: 'D' });
    expect(log.map((e) => [e.event.name, e.event.depth, e.fired.length, e.error])).toEqual([
      ['click', 0, 1, undefined],
      ['ping', 1, 1, undefined],
      ['pong', 2, 1, undefined],
    ]);
  });

  it('is one undo step, and redo brings it all back', () => {
    const { h, A, engine, names } = wired();
    const before = names();
    const undoable = h.history.snapshot().version;
    engine.dispatch(createUserEvent('click', h.rootId, { kind: 'node', id: A.id }));
    expect(h.history.snapshot().undoLabel).toBe('Trigger: click');
    const after = names();
    expect(after).not.toEqual(before);

    h.undo();
    expect(names()).toEqual(before);
    expect(h.history.snapshot().undoLabel).not.toBe('Trigger: click');
    h.redo();
    expect(names()).toEqual(after);
    expect(h.history.snapshot().version).toBeGreaterThan(undoable);
  });

  it('only the clicked object reacts to its own click', () => {
    const { h, B, engine, names } = wired();
    engine.dispatch(createUserEvent('click', h.rootId, { kind: 'node', id: B.id }));
    expect(names()).toEqual({ A: 'A', B: 'B', C: 'C', D: 'D' });
  });
});

describe('global buttons and viewEnter', () => {
  it('a global event reaches every listener in the view', () => {
    const s = scene();
    for (const o of [s.A, s.C, s.e1]) s.addScriptTrigger(s.ref(o), { kind: 'global', event: 'reset' }, 'api.setData("hits", (api.getData("hits") ?? 0) + 1)');
    s.engine.dispatch(createSystemEvent('reset', s.h.rootId));
    const hits = (o: GraphNode | GraphEdge) => {
      const view = s.h.view();
      const object = o.kind === 'node' ? view.nodes[o.id] : view.edges[o.id];
      return object.data.find((e) => e.name === 'hits' && e.kind === 'raw');
    };
    expect(hits(s.A)).toMatchObject({ value: 1 });
    expect(hits(s.C)).toMatchObject({ value: 1 });
    expect(hits(s.e1)).toMatchObject({ value: 1 });
    expect(hits(s.B)).toBeUndefined();
  });

  it('a button click is delivered to the object that owns the button', () => {
    const s = scene();
    s.addScriptTrigger(s.ref(s.A), { kind: 'button', buttonId: 'b1' }, 'api.updateNode(api.self.id, { name: "pressed " + args.times })', { times: 3 }, [{ name: 'times', type: 'number', default: 1 }]);
    s.engine.dispatch(createUserEvent(buttonEventName('b1'), s.h.rootId, s.ref(s.A)));
    expect(s.names().A).toBe('pressed 3');
  });

  it('viewEnter runs the handlers of that view', () => {
    const s = scene();
    s.addScriptTrigger(s.ref(s.D), { kind: 'viewEnter' }, 'api.updateNode(api.self.id, { name: "welcome" })');
    s.engine.dispatch(createSystemEvent('viewEnter', s.h.rootId));
    expect(s.names().D).toBe('welcome');
  });
});

describe('non-script actions', () => {
  it('emit, playAnimation and enterSubgraph actions are carried out', () => {
    const s = scene();
    s.h.run('Subgraph', (d) => createSubgraph(d, s.h.rootId, { kind: 'node', id: s.B.id }, 'Inside'));
    s.addTrigger(s.ref(s.A), { kind: 'click' }, { kind: 'emit', event: 'next', scope: 'global' });
    s.addTrigger(s.ref(s.B), { kind: 'global', event: 'next' }, { kind: 'playAnimation', animationId: 'glow' });
    s.addTrigger(s.ref(s.B), { kind: 'global', event: 'next' }, { kind: 'enterSubgraph' });
    s.engine.dispatch(createUserEvent('click', s.h.rootId, s.ref(s.A)));
    expect(s.calls.animations).toEqual([[s.B.id, 'glow']]);
    expect(s.calls.entered).toEqual([{ kind: 'node', id: s.B.id }]);
  });

  it('an emit with scope self only reaches its own object', () => {
    const s = scene();
    s.addTrigger(s.ref(s.A), { kind: 'click' }, { kind: 'emit', event: 'me', scope: 'self' });
    s.addTrigger(s.ref(s.A), { kind: 'global', event: 'me' }, { kind: 'playAnimation', animationId: 'a' });
    s.addTrigger(s.ref(s.B), { kind: 'global', event: 'me' }, { kind: 'playAnimation', animationId: 'b' });
    s.engine.dispatch(createUserEvent('click', s.h.rootId, s.ref(s.A)));
    expect(s.calls.animations).toEqual([[s.A.id, 'a']]);
  });

  it('with scripting switched off, scripts stay quiet but the other actions still work', () => {
    const s = scene();
    s.h.project = { ...s.h.project, settings: { ...s.h.project.settings, scriptingEnabled: false } };
    s.addScriptTrigger(s.ref(s.A), { kind: 'click' }, 'api.updateNode(api.self.id, { name: "ran" })');
    s.addTrigger(s.ref(s.A), { kind: 'click' }, { kind: 'playAnimation', animationId: 'x' });
    s.engine.dispatch(createUserEvent('click', s.h.rootId, s.ref(s.A)));
    expect(s.names().A).toBe('A');
    expect(s.calls.animations).toEqual([[s.A.id, 'x']]);
  });
});

describe('when things go wrong', () => {
  it('a failing script is logged with its name; the rest of the cascade still runs and stays one undo step', () => {
    const s = scene();
    s.addScriptTrigger(s.ref(s.A), { kind: 'click' }, 'api.updateNode(api.self.id, { name: "half done" }); throw new Error("boom")');
    s.addScriptTrigger(s.ref(s.A), { kind: 'click' }, 'api.updateNode(api.getAdjacentNodes()[0].id, { name: "neighbour ok" })');
    s.engine.dispatch(createUserEvent('click', s.h.rootId, s.ref(s.A)));

    expect(s.log).toHaveLength(1);
    expect(s.log[0].error).toBe('Script "script" on "A": boom');
    expect(s.log[0].fired).toHaveLength(2);
    expect(s.names()).toMatchObject({ A: 'half done', B: 'neighbour ok' }); // earlier writes are kept
    s.h.undo();
    expect(s.names()).toMatchObject({ A: 'A', B: 'B' });
  });

  it('a script that keeps emitting is stopped by the depth limit', () => {
    const s = scene();
    s.addScriptTrigger(s.ref(s.A), { kind: 'global', event: 'tick' }, 'api.setData("n", (api.getData("n") ?? 0) + 1); api.emit("tick")');
    s.engine.dispatch(createSystemEvent('tick', s.h.rootId));
    const entry = s.h.view().nodes[s.A.id].data.find((e) => e.name === 'n');
    expect(entry).toMatchObject({ value: 33 }); // depths 0..32 with the default limit of 32
    expect(s.log[s.log.length - 1].error).toMatch(/depth limit \(32\)/);
    s.h.undo();
    expect(s.h.view().nodes[s.A.id].data.find((e) => e.name === 'n')).toBeUndefined(); // the whole runaway is one step
  });

  it('a script that deletes its own owner does not break later bindings', () => {
    const s = scene();
    s.addScriptTrigger(s.ref(s.D), { kind: 'global', event: 'bye' }, 'api.deleteNode(api.self.id)');
    s.addScriptTrigger(s.ref(s.D), { kind: 'global', event: 'bye' }, 'api.log("never")');
    s.addScriptTrigger(s.ref(s.A), { kind: 'global', event: 'bye' }, 'api.log("still runs")');
    s.engine.dispatch(createSystemEvent('bye', s.h.rootId));
    expect(s.h.view().nodes[s.D.id]).toBeUndefined();
    expect(s.calls.logs).toEqual([['still runs']]);
    expect(s.log[0].error).toMatch(/node that owns this script no longer exists/); // the second D script found its owner gone
  });
});
