import { describe, expect, it } from 'vitest';
import type { GraphEdge, GraphNode, ObjectRef, TriggerAction, TriggerEvent } from '../../types';
import { createSubgraph, updateNode } from '../model/mutations';
import { createTriggerHarness } from '../testing/triggerHarness';
import { buttonEventName, createChildEvent, createSystemEvent, createUserEvent } from './triggerEvents';
import { getAdjacentObjects, getEventRecipients, resolveBindings } from './triggerResolver';

const noop: TriggerAction = { kind: 'emit', event: 'noop', scope: 'global' };

/** A -e1-> B -e2-> C, plus an isolated D. */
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
  const resolve = (event: TriggerEvent) => resolveBindings(h.project, event);
  const owners = (event: TriggerEvent) => resolve(event).map((b) => b.owner.id);
  const adjacentEvent = (from: ObjectRef, name = 'ping') => createChildEvent(createSystemEvent('start', h.rootId), name, 'adjacent', from);
  return { ...t, A, B, C, D, e1, e2, ref, resolve, owners, adjacentEvent };
}

describe('resolveBindings: global', () => {
  it('finds every enabled global binding with the event name, nodes before edges', () => {
    const { h, addTrigger, ref, A, B, e1, owners } = scene();
    addTrigger(ref(e1), { kind: 'global', event: 'reset' }, noop);
    addTrigger(ref(B), { kind: 'global', event: 'reset' }, noop);
    addTrigger(ref(A), { kind: 'global', event: 'reset' }, noop);
    addTrigger(ref(A), { kind: 'global', event: 'other' }, noop);
    expect(owners(createSystemEvent('reset', h.rootId))).toEqual([A.id, B.id, e1.id]);
    expect(owners(createSystemEvent('nothing', h.rootId))).toEqual([]);
  });

  it('skips disabled bindings and data entries that are not triggers', () => {
    const { h, addTrigger, addScript, ref, A } = scene();
    addTrigger(ref(A), { kind: 'global', event: 'reset' }, noop, false);
    addScript(ref(A), 'reset', 'return 1');
    expect(resolveBindings(h.project, createSystemEvent('reset', h.rootId))).toEqual([]);
  });

  it('reports the owner, the entry id and the action', () => {
    const { h, addTrigger, ref, A } = scene();
    const action: TriggerAction = { kind: 'playAnimation', animationId: 'pulse' };
    const entryId = addTrigger(ref(A), { kind: 'global', event: 'go' }, action);
    expect(resolveBindings(h.project, createSystemEvent('go', h.rootId))).toEqual([{ owner: { kind: 'node', id: A.id }, entryId, action }]);
  });

  it('respects the event scope: self reaches only the emitter, adjacent never reaches global bindings', () => {
    const { h, addTrigger, ref, A, B, owners } = scene();
    addTrigger(ref(A), { kind: 'global', event: 'x' }, noop);
    addTrigger(ref(B), { kind: 'global', event: 'x' }, noop);
    const from = (scope: 'global' | 'self' | 'adjacent') => createChildEvent(createSystemEvent('s', h.rootId), 'x', scope, ref(A));
    expect(owners(from('global'))).toEqual([A.id, B.id]);
    expect(owners(from('self'))).toEqual([A.id]);
    expect(owners(from('adjacent'))).toEqual([]);
  });

  it('only looks at the view the event was raised in', () => {
    const { h, addTrigger, ref, A } = scene();
    addTrigger(ref(A), { kind: 'global', event: 'reset' }, noop);
    expect(resolveBindings(h.project, createSystemEvent('reset', 'no-such-view'))).toEqual([]);
  });
});

describe('resolveBindings: click, button and viewEnter', () => {
  it('click bindings fire only for the clicked object', () => {
    const { h, addTrigger, ref, A, B, owners } = scene();
    addTrigger(ref(A), { kind: 'click' }, noop);
    addTrigger(ref(B), { kind: 'click' }, noop);
    expect(owners(createUserEvent('click', h.rootId, ref(A)))).toEqual([A.id]);
    expect(owners(createUserEvent('click', h.rootId, ref(B)))).toEqual([B.id]);
    expect(owners(createUserEvent('click', h.rootId))).toEqual([]); // click on the background
    expect(owners(createUserEvent('hover', h.rootId, ref(A)))).toEqual([]);
  });

  it('an object and an edge with the same id kind do not mix up', () => {
    const { h, addTrigger, ref, A, e1, owners } = scene();
    addTrigger(ref(A), { kind: 'click' }, noop);
    addTrigger(ref(e1), { kind: 'click' }, noop);
    expect(owners(createUserEvent('click', h.rootId, ref(e1)))).toEqual([e1.id]);
  });

  it('button bindings need the right button on the right object', () => {
    const { h, addTrigger, ref, A, B, owners } = scene();
    addTrigger(ref(A), { kind: 'button', buttonId: 'go' }, noop);
    addTrigger(ref(B), { kind: 'button', buttonId: 'go' }, noop);
    addTrigger(ref(A), { kind: 'button', buttonId: 'stop' }, noop);
    expect(owners(createUserEvent(buttonEventName('go'), h.rootId, ref(A)))).toEqual([A.id]);
    expect(owners(createUserEvent(buttonEventName('stop'), h.rootId, ref(A)))).toEqual([A.id]);
    expect(owners(createUserEvent(buttonEventName('go'), h.rootId, ref(B)))).toEqual([B.id]);
    expect(owners(createUserEvent('go', h.rootId, ref(A)))).toEqual([]); // not a button event name
  });

  it('viewEnter bindings fire for every owner in the view', () => {
    const { h, addTrigger, ref, A, e2, owners } = scene();
    addTrigger(ref(e2), { kind: 'viewEnter' }, noop);
    addTrigger(ref(A), { kind: 'viewEnter' }, noop);
    expect(owners(createSystemEvent('viewEnter', h.rootId))).toEqual([A.id, e2.id]);
    expect(owners(createSystemEvent('viewExit', h.rootId))).toEqual([]);
  });
});

describe('resolveBindings: adjacent', () => {
  it('adjacentNode fires for objects next to the emitting node, not for the emitter or strangers', () => {
    const { addTrigger, ref, A, B, C, D, e1, owners, adjacentEvent } = scene();
    for (const o of [A, B, C, D, e1]) addTrigger(ref(o), { kind: 'adjacentNode', event: 'ping' }, noop);
    // A is joined to B by e1, so B and e1 are next to A.
    expect(owners(adjacentEvent(ref(A)))).toEqual([B.id, e1.id]);
    // B is joined to A and C, and touches e1 and e2.
    expect(owners(adjacentEvent(ref(B)))).toEqual([A.id, C.id, e1.id]);
    expect(owners(adjacentEvent(ref(D)))).toEqual([]);
  });

  it('adjacentEdge fires for objects next to the emitting edge', () => {
    const { addTrigger, ref, A, B, C, e1, e2, owners, adjacentEvent } = scene();
    for (const o of [A, B, C, e1, e2]) addTrigger(ref(o), { kind: 'adjacentEdge', event: 'ping' }, noop);
    expect(owners(adjacentEvent(ref(e1)))).toEqual([A.id, B.id, e2.id]);
  });

  it('needs an adjacent-scoped event of the right name and the right kind of emitter', () => {
    const { h, addTrigger, ref, A, B, owners } = scene();
    addTrigger(ref(B), { kind: 'adjacentNode', event: 'ping' }, noop);
    addTrigger(ref(B), { kind: 'adjacentEdge', event: 'ping' }, noop);
    const raised = (scope: 'global' | 'self' | 'adjacent', name = 'ping') => createChildEvent(createSystemEvent('s', h.rootId), name, scope, ref(A));
    expect(owners(raised('adjacent'))).toEqual([B.id]); // A is a node: only the adjacentNode binding matches
    expect(owners(raised('global'))).toEqual([]);
    expect(owners(raised('self'))).toEqual([]);
    expect(owners(raised('adjacent', 'pong'))).toEqual([]);
    expect(owners(createUserEvent('ping', h.rootId, ref(A)))).toEqual([]); // user events have no adjacent scope
  });

  it('narrows to emitters that carry one of the listed tags', () => {
    const { h, addTrigger, ref, A, B, C, owners, adjacentEvent } = scene();
    addTrigger(ref(B), { kind: 'adjacentNode', event: 'ping', tags: ['hot', 'urgent'] }, noop);
    expect(owners(adjacentEvent(ref(A)))).toEqual([]);
    h.run('Tag A', (d) => updateNode(d, h.rootId, A.id, { tags: ['urgent'] }));
    expect(owners(adjacentEvent(ref(A)))).toEqual([B.id]);
    h.run('Tag C', (d) => updateNode(d, h.rootId, C.id, { tags: ['cold'] }));
    expect(owners(adjacentEvent(ref(C)))).toEqual([]); // wrong tag
  });

  it('an empty tag list does not filter anything', () => {
    const { addTrigger, ref, A, B, owners, adjacentEvent } = scene();
    addTrigger(ref(B), { kind: 'adjacentNode', event: 'ping', tags: [] }, noop);
    expect(owners(adjacentEvent(ref(A)))).toEqual([B.id]);
  });

  it('parallel edges and self-loops count as adjacent', () => {
    const { h, addTrigger, ref, A, B, e1 } = scene();
    const twin = h.edge(A, B, 'twin');
    const loop = h.edge(A, A, 'loop');
    addTrigger(ref(twin), { kind: 'adjacentEdge', event: 'ping' }, noop);
    addTrigger(ref(A), { kind: 'adjacentEdge', event: 'ping' }, noop);
    const from = (o: ObjectRef) => createChildEvent(createSystemEvent('s', h.rootId), 'ping', 'adjacent', o);
    expect(resolveBindings(h.project, from(ref(e1))).map((b) => b.owner.id)).toEqual([A.id, twin.id]);
    expect(resolveBindings(h.project, from(ref(loop))).map((b) => b.owner.id)).toEqual([A.id, twin.id]); // loop touches A, which touches twin
  });

  it('ignores an emitter that no longer exists', () => {
    const { h, addTrigger, ref, B } = scene();
    addTrigger(ref(B), { kind: 'adjacentNode', event: 'ping', tags: ['x'] }, noop);
    const ghost = createChildEvent(createSystemEvent('s', h.rootId), 'ping', 'adjacent', { kind: 'node', id: 'ghost' });
    expect(resolveBindings(h.project, ghost)).toEqual([]);
  });
});

describe('getAdjacentObjects', () => {
  it('lists neighbouring nodes then incident edges for a node, and endpoints then touching edges for an edge', () => {
    const { h, A, B, C, e1, e2 } = scene();
    const ids = (ref: ObjectRef) => getAdjacentObjects(h.project, h.rootId, ref).map((o) => o.id);
    expect(ids({ kind: 'node', id: B.id })).toEqual([A.id, C.id, e1.id, e2.id]);
    expect(ids({ kind: 'edge', id: e1.id })).toEqual([A.id, B.id, e2.id]);
  });

  it('is empty for unknown objects and views', () => {
    const { h } = scene();
    expect(getAdjacentObjects(h.project, h.rootId, { kind: 'node', id: 'ghost' })).toEqual([]);
    expect(getAdjacentObjects(h.project, h.rootId, { kind: 'edge', id: 'ghost' })).toEqual([]);
    expect(getAdjacentObjects(h.project, 'no-view', { kind: 'node', id: 'x' })).toEqual([]);
  });
});

describe('getEventRecipients', () => {
  const recipients = (project: Parameters<typeof getEventRecipients>[0], event: TriggerEvent) => [...getEventRecipients(project, event)].sort();

  it('a global event reaches every object of the view, with or without bindings', () => {
    const { h, A, B, C, D, e1, e2 } = scene();
    const all = [A.id, B.id, C.id, D.id, e1.id, e2.id].sort();
    expect(recipients(h.project, createSystemEvent('anything', h.rootId))).toEqual(all);
    expect(recipients(h.project, createChildEvent(createSystemEvent('s', h.rootId), 'x', 'global', { kind: 'node', id: A.id }))).toEqual(all);
  });

  it('self reaches only the emitter, adjacent only what is next to it', () => {
    const { h, A, B, e1, e2, ref } = scene();
    const from = (scope: 'self' | 'adjacent', of: ObjectRef) => createChildEvent(createSystemEvent('s', h.rootId), 'x', scope, of);
    expect(recipients(h.project, from('self', ref(A)))).toEqual([A.id]);
    expect(recipients(h.project, from('adjacent', ref(A)))).toEqual([B.id, e1.id].sort());
    expect(recipients(h.project, from('adjacent', ref(e1)))).toEqual([A.id, B.id, e2.id].sort()); // both ends and the edge that shares B
  });

  it('click and button events reach only the clicked object, whatever the scope says', () => {
    const { h, A, B, ref } = scene();
    expect(recipients(h.project, createUserEvent('click', h.rootId, ref(A)))).toEqual([A.id]);
    expect(recipients(h.project, createUserEvent(buttonEventName('go'), h.rootId, ref(B)))).toEqual([B.id]);
    expect(recipients(h.project, createUserEvent('click', h.rootId))).toEqual([]); // clicked the background
  });

  it('viewEnter and viewExit reach every object of the view', () => {
    const { h, A, B, C, D, e1, e2 } = scene();
    const all = [A.id, B.id, C.id, D.id, e1.id, e2.id].sort();
    expect(recipients(h.project, createSystemEvent('viewEnter', h.rootId))).toEqual(all);
    expect(recipients(h.project, createSystemEvent('viewExit', h.rootId))).toEqual(all);
  });

  it('viewEnter and viewExit ignore the scope, like their bindings do', () => {
    const { h, A, B, C, D, e1, e2, ref } = scene();
    const all = [A.id, B.id, C.id, D.id, e1.id, e2.id].sort();
    for (const name of ['viewEnter', 'viewExit']) {
      expect(recipients(h.project, createChildEvent(createSystemEvent('s', h.rootId), name, 'self', ref(A)))).toEqual(all);
      expect(recipients(h.project, createChildEvent(createSystemEvent('s', h.rootId), name, 'adjacent', ref(A)))).toEqual(all);
    }
  });

  it('an origin that names an id without a kind (or a kind without an id) has no emitter', () => {
    const { h, A, e1 } = scene();
    const base = createSystemEvent('x', h.rootId);
    expect(recipients(h.project, { ...base, scope: 'self', origin: { kind: 'script', objectId: e1.id } })).toEqual([]);
    expect(recipients(h.project, { ...base, scope: 'self', origin: { kind: 'script', objectKind: 'node' } })).toEqual([]);
    expect(recipients(h.project, { ...base, scope: 'self', origin: { kind: 'script', objectKind: 'node', objectId: A.id } })).toEqual([A.id]);
  });

  it('reaches nothing when the emitter is not in the view (self, adjacent, click) or the view is gone', () => {
    const { h, A } = scene();
    const ghost: ObjectRef = { kind: 'node', id: 'ghost' };
    const from = (scope: 'self' | 'adjacent') => createChildEvent(createSystemEvent('s', h.rootId), 'x', scope, ghost);
    expect(recipients(h.project, from('self'))).toEqual([]);
    expect(recipients(h.project, from('adjacent'))).toEqual([]);
    expect(recipients(h.project, createUserEvent('click', h.rootId, ghost))).toEqual([]);
    expect(recipients(h.project, createSystemEvent('x', 'no-such-view'))).toEqual([]);
    expect(recipients(h.project, createChildEvent(createSystemEvent('s', h.rootId), 'x', 'self', { kind: 'edge', id: A.id }))).toEqual([]); // right id, wrong kind
  });

  it('only counts objects of the event view', () => {
    const { h, A } = scene();
    let inner = '';
    h.run('Sub', (d) => {
      inner = createSubgraph(d, h.rootId, { kind: 'node', id: A.id }, 'Inside');
    });
    const insideNode = h.node('Inner', 0, 0, inner);
    const ids = recipients(h.project, createSystemEvent('x', inner));
    expect(ids).toContain(insideNode.id);
    expect(ids).not.toContain(A.id);
  });
});
