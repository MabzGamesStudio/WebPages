import { describe, expect, it } from 'vitest';
import type { GraphEdge, GraphNode, ObjectRef, ScriptApi } from '../../types';
import { createSubgraph, updateNode } from '../model/mutations';
import { createTriggerHarness } from '../testing/triggerHarness';
import { createSystemEvent } from '../triggers/triggerEvents';
import { createScriptApi } from './scriptApi';
import { ScriptError } from './scriptSandbox';

/** A -e1-> B -e2-> C, with `api` running as node A. */
function scene() {
  const t = createTriggerHarness();
  const { h } = t;
  const A = h.node('A', 0, 0);
  const B = h.node('B', 200, 0);
  const C = h.node('C', 400, 0);
  const e1 = h.edge(A, B, 'e1');
  const e2 = h.edge(B, C, 'e2');
  const ref = (o: GraphNode | GraphEdge): ObjectRef => ({ kind: o.kind, id: o.id });
  const event = createSystemEvent('go', h.rootId);
  const apiFor = (self: ObjectRef = ref(A), args = {}): ScriptApi => createScriptApi(t.deps, self, event, args);
  const live = () => h.view();
  return { ...t, A, B, C, e1, e2, ref, event, api: apiFor(), apiFor, live };
}

describe('api basics', () => {
  it('exposes the owner, the event and the args read-only', () => {
    const { api, A, event } = scene();
    expect(api.self).toEqual({ kind: 'node', id: A.id });
    expect(api.event).toEqual(event);
    expect(Object.isFrozen(api.self)).toBe(true);
    expect(Object.isFrozen(api.event)).toBe(true);
  });

  it('forwards log, exitSubgraph and animation calls to the host', () => {
    const { api, A, B, calls } = scene();
    api.log('a', 1, { x: 2 });
    api.exitSubgraph();
    api.playAnimation(A.id, 'pulse');
    api.stopAnimation(B.id);
    api.stopAnimation(B.id, 'pulse');
    api.setAnimatedProperty(A.id, 'opacity', 0.5);
    expect(calls.logs).toEqual([['a', 1, { x: 2 }]]);
    expect(calls.exited).toBe(1);
    expect(calls.animations).toEqual([[A.id, 'pulse']]);
    expect(calls.stops).toEqual([[B.id, undefined], [B.id, 'pulse']]);
    expect(calls.animated).toEqual([[A.id, 'opacity', 0.5]]);
  });

  it('rejects animation calls about unknown objects or without an animation id', () => {
    const { api, calls } = scene();
    expect(() => api.playAnimation('ghost', 'pulse')).toThrow(/No node or edge/);
    expect(() => api.stopAnimation('ghost')).toThrow(ScriptError);
    expect(() => api.setAnimatedProperty('ghost', 'opacity', 1)).toThrow(ScriptError);
    expect(() => api.playAnimation(api.self.id, '')).toThrow('animationId must be a non-empty string');
    expect(() => api.stopAnimation(api.self.id, '')).toThrow('animationId must be a non-empty string');
    expect(() => api.stopAnimation(api.self.id, 7 as never)).toThrow('animationId must be a non-empty string');
    expect(calls.animations).toEqual([]);
  });

  it('only sets properties an animation could drive', () => {
    const { api, A, calls } = scene();
    for (const property of ['nope', '', 'toString', '__proto__', 'size.w']) {
      expect(() => api.setAnimatedProperty(A.id, property as never, 1), property).toThrow(`"${property}" is not an animatable property`);
    }
    expect(() => api.setAnimatedProperty(A.id, 5 as never, 1)).toThrow('"5" is not an animatable property');
    expect(calls.animated).toEqual([]);
    api.setAnimatedProperty(A.id, 'badge.label.template', 'x');
    expect(calls.animated).toEqual([[A.id, 'badge.label.template', 'x']]);
  });
});

describe('api reading', () => {
  it('returns copies: changing them never changes the project', () => {
    const { api, A, live } = scene();
    const node = api.getNode(A.id)!;
    node.name = 'hacked';
    node.tags.push('x');
    expect(live().nodes[A.id].name).toBe('A');
    expect(live().nodes[A.id].tags).toEqual([]);
    expect(api.getNode(A.id)!.name).toBe('A');
  });

  it('finds nodes and edges by id and keeps the kinds apart', () => {
    const { api, A, e1 } = scene();
    expect(api.getNode(A.id)).toMatchObject({ kind: 'node', name: 'A' });
    expect(api.getEdge(e1.id)).toMatchObject({ kind: 'edge', name: 'e1', tail: expect.any(String) });
    expect(api.getNode(e1.id)).toBeUndefined();
    expect(api.getEdge(A.id)).toBeUndefined();
    expect(api.getNode('ghost')).toBeUndefined();
  });

  it('sees edits made earlier in the same script', () => {
    const { api, A } = scene();
    api.updateNode(A.id, { name: 'now' });
    expect(api.getNode(A.id)!.name).toBe('now');
  });

  it('lists adjacent nodes and edges of itself or of another object', () => {
    const { api, A, B, C, e1, e2 } = scene();
    expect(api.getAdjacentNodes().map((n) => n.id)).toEqual([B.id]);
    expect(api.getAdjacentEdges().map((e) => e.id)).toEqual([e1.id]);
    expect(api.getAdjacentNodes(B.id).map((n) => n.id)).toEqual([A.id, C.id]);
    expect(api.getAdjacentEdges(B.id).map((e) => e.id)).toEqual([e1.id, e2.id]);
    expect(api.getAdjacentNodes(e1.id).map((n) => n.id)).toEqual([A.id, B.id]); // an edge's endpoints
    expect(api.getAdjacentEdges(e1.id).map((e) => e.id)).toEqual([e2.id]);
    expect(() => api.getAdjacentNodes('ghost')).toThrow(ScriptError);
  });

  it('finds objects by tag in the event view', () => {
    const { api, h, B, e2 } = scene();
    h.run('Tags', (d) => {
      updateNode(d, h.rootId, B.id, { tags: ['hot'] });
      d.views[h.rootId].edges[e2.id].tags.push('hot');
    });
    expect(api.findByTag('hot').map((o) => o.id).sort()).toEqual([B.id, e2.id].sort());
    expect(api.findByTag('cold')).toEqual([]);
  });
});

describe('api data', () => {
  it('reads raw, input and key/value entries of its own object, as copies', () => {
    const { api, addEntry, ref, A } = scene();
    addEntry(ref(A), { id: 'd1', kind: 'raw', name: 'count', valueType: 'number', value: 3 });
    addEntry(ref(A), { id: 'd2', kind: 'keyValue', name: 'stats', pairs: { hp: 10, tags: ['a'] } });
    addEntry(ref(A), { id: 'd3', kind: 'input', name: 'speed', inputType: 'number', value: 7 });
    expect(api.getData('count')).toBe(3);
    expect(api.getData('speed')).toBe(7);
    expect(api.getData('stats', 'hp')).toBe(10);
    expect(api.getData('stats')).toEqual({ hp: 10, tags: ['a'] });
    expect(api.getData('stats', 'missing')).toBeUndefined();
    expect(api.getData('nothing')).toBeUndefined();
    (api.getData('stats') as { tags: string[] }).tags.push('b');
    expect(api.getData('stats', 'tags')).toEqual(['a']);
  });

  it('does not treat scripts and triggers as data', () => {
    const { api, addScript, addTrigger, ref, A } = scene();
    addScript(ref(A), 'fn', 'return 1');
    addTrigger(ref(A), { kind: 'click' }, { kind: 'enterSubgraph' }, true, 'when');
    expect(api.getData('fn')).toBeUndefined();
    expect(api.getData('when')).toBeUndefined();
  });

  it('creates a raw entry, infers its type, and later updates it in place', () => {
    const { api, h, A } = scene();
    api.setData('label', 'hi');
    api.setData('flag', true);
    api.setData('shape', { a: [1] });
    let data = h.view().nodes[A.id].data;
    expect(data.map((e) => [e.kind, e.name])).toEqual([['raw', 'label'], ['raw', 'flag'], ['raw', 'shape']]);
    expect(data.map((e) => (e.kind === 'raw' ? e.valueType : ''))).toEqual(['text', 'boolean', 'json']);
    expect(new Set(data.map((e) => e.id)).size).toBe(3);

    api.setData('label', 42);
    data = h.view().nodes[A.id].data;
    expect(data).toHaveLength(3);
    expect(data[0]).toMatchObject({ kind: 'raw', value: 42, valueType: 'number' });
    expect(api.getData('label')).toBe(42);
  });

  it('creates and updates key/value entries', () => {
    const { api, A, h } = scene();
    api.setData('stats', 5, 'hp');
    api.setData('stats', 'x', 'name');
    expect(api.getData('stats')).toEqual({ hp: 5, name: 'x' });
    api.setData('stats', { only: 1 });
    expect(api.getData('stats')).toEqual({ only: 1 });
    expect(h.view().nodes[A.id].data).toHaveLength(1);
    expect(() => api.setData('stats', 5)).toThrow(/key\/value pairs/);
    expect(() => api.setData('stats', [1])).toThrow(/key\/value pairs/);
  });

  it('updates input entries and refuses keys on single values', () => {
    const { api, addEntry, ref, A } = scene();
    addEntry(ref(A), { id: 'in', kind: 'input', name: 'speed', inputType: 'number', value: 1 });
    api.setData('speed', 9);
    expect(api.getData('speed')).toBe(9);
    expect(() => api.setData('speed', 1, 'k')).toThrow(/single value/);
  });

  it('keeps a binary entry binary', () => {
    const { api, addEntry, ref, A, h } = scene();
    addEntry(ref(A), { id: 'b', kind: 'raw', name: 'blob', valueType: 'binary', value: 'AAAA', mimeType: 'image/png' });
    api.setData('blob', 'BBBB');
    expect(h.view().nodes[A.id].data[0]).toMatchObject({ valueType: 'binary', value: 'BBBB' });
  });

  it('rejects values and keys that cannot be stored', () => {
    const { api } = scene();
    const cycle: Record<string, unknown> = {};
    cycle.self = cycle;
    expect(() => api.setData('x', undefined as never)).toThrow(/JSON/);
    expect(() => api.setData('x', (() => 1) as never)).toThrow(/JSON/);
    expect(() => api.setData('x', cycle as never)).toThrow(/circular/);
    expect(() => api.setData('', 1)).toThrow(/entryName/);
    expect(() => api.setData('x', 1, '__proto__')).toThrow(/Invalid key/);
    expect(() => api.setData('x', 1, '')).toThrow(/Invalid key/);
  });

  it('writes plain JSON (NaN becomes null) and never touches the prototype', () => {
    const { api } = scene();
    api.setData('n', Number.NaN);
    expect(api.getData('n')).toBeNull();
    api.setData('safe', 1, 'a');
    expect(({} as Record<string, unknown>).a).toBeUndefined();
  });

  it('fails when the owner has been deleted', () => {
    const { api, A, h } = scene();
    api.deleteNode(A.id);
    expect(h.view().nodes[A.id]).toBeUndefined();
    expect(() => api.setData('x', 1)).toThrow(/No node or edge/);
    expect(api.getData('x')).toBeUndefined();
  });
});

describe('api graph edits', () => {
  it('creates a node with defaults at the origin, or from a partial', () => {
    const { api, live } = scene();
    const plain = api.createNode();
    const custom = api.createNode({ name: 'Hub', tags: ['x'], position: { x: 10, y: 20 }, appearance: { fill: { kind: 'solid', color: '#ff0000' } } });
    expect(live().nodes[plain]).toMatchObject({ name: 'Node', position: { x: 0, y: 0 }, tags: [], appearance: {} });
    expect(live().nodes[custom]).toMatchObject({ name: 'Hub', position: { x: 10, y: 20 }, tags: ['x'], appearance: { fill: { color: '#ff0000' } } });
    expect(live().zOrder).toContain(plain);
    expect(live().zOrder).toContain(custom);
  });

  it('a half-given position falls back per axis, and a bad one is refused', () => {
    const { api, live } = scene();
    const id = api.createNode({ position: { x: 5 } as never });
    expect(live().nodes[id].position).toEqual({ x: 5, y: 0 });
    expect(() => api.createNode({ position: { x: Number.NaN, y: 0 } })).toThrow(/finite/);
    expect(() => api.createNode({ position: { x: '1', y: 0 } as never })).toThrow(/finite/);
  });

  it('ignores id, kind, subgraph and portal in the partial', () => {
    const { api, live } = scene();
    const id = api.createNode({ id: 'mine', kind: 'edge', subgraph: 'view_x', portal: { role: 'outgoing', represents: 'e' } } as never);
    expect(id).not.toBe('mine');
    expect(live().nodes[id]).toMatchObject({ kind: 'node', subgraph: null, portal: null });
  });

  it('refuses malformed partials', () => {
    const { api } = scene();
    expect(() => api.createNode('nope' as never)).toThrow(/plain object/);
    expect(() => api.createNode({ name: 5 } as never)).toThrow(/Invalid node/);
    expect(() => api.createNode({ tags: 'a' } as never)).toThrow(/Invalid node/);
    expect(() => api.createNode({ tags: [1] } as never)).toThrow(/Invalid node/);
    expect(() => api.createNode({ hidden: 'yes' } as never)).toThrow(/Invalid node/);
  });

  it('creates an edge between two nodes of the view, with the badge in the middle by default', () => {
    const { api, A, C, live } = scene();
    const id = api.createEdge({ tail: A.id, head: C.id, name: 'skip', geometry: { kind: 'bezier', c1: { x: 100, y: -80 }, c2: { x: 300, y: -80 } } });
    expect(live().edges[id]).toMatchObject({ kind: 'edge', tail: A.id, head: C.id, name: 'skip', position: { x: 200, y: 0 }, geometry: { kind: 'bezier', c1: { x: 100, y: -80 } } });
  });

  it('puts the default badge halfway between the endpoints on both axes', () => {
    const { api, h, live } = scene();
    const high = h.node('High', 100, 80);
    const low = h.node('Low', 300, 240);
    const id = api.createEdge({ tail: high.id, head: low.id });
    expect(live().edges[id].position).toEqual({ x: 200, y: 160 });
  });

  it('creates parallel edges and self-loops', () => {
    const { api, A, B, live } = scene();
    const twin = api.createEdge({ tail: A.id, head: B.id });
    const loop = api.createEdge({ tail: B.id, head: B.id, position: { x: 1, y: 2 } });
    expect(Object.values(live().edges).filter((e) => e.tail === A.id && e.head === B.id)).toHaveLength(2);
    expect(live().edges[twin].id).not.toBe(Object.keys(live().edges)[0]);
    expect(live().edges[loop].position).toEqual({ x: 1, y: 2 });
  });

  it('refuses edges with missing endpoints or malformed partials', () => {
    const { api, A } = scene();
    expect(() => api.createEdge({ tail: A.id, head: 'ghost' })).toThrow(/Head node/);
    expect(() => api.createEdge({ tail: 'ghost', head: A.id })).toThrow(/Tail node/);
    expect(() => api.createEdge({ tail: A.id } as never)).toThrow(/head/);
    expect(() => api.createEdge(undefined as never)).toThrow(/plain object/);
    expect(() => api.createEdge({ tail: A.id, head: A.id, tags: 7 } as never)).toThrow(/Invalid edge/);
  });

  it('updates nodes and edges with deep patches, and protects identity fields', () => {
    const { api, A, e1, live } = scene();
    api.updateNode(A.id, { name: 'Renamed', position: { x: 9 }, appearance: { size: { w: 80 } } } as never);
    expect(live().nodes[A.id]).toMatchObject({ name: 'Renamed', position: { x: 9, y: 0 }, appearance: { size: { w: 80 } } });
    api.updateNode(A.id, { id: 'other', kind: 'edge', subgraph: 'x' } as never);
    expect(live().nodes[A.id]).toMatchObject({ id: A.id, kind: 'node', subgraph: null });

    api.updateEdge(e1.id, { name: 'ee', geometry: { kind: 'bezier', c1: { x: 1, y: 2 }, c2: { x: 3, y: 4 } } });
    expect(live().edges[e1.id]).toMatchObject({ name: 'ee', geometry: { kind: 'bezier' } });
  });

  it('refuses updates through the wrong kind, unknown ids and non-object patches', () => {
    const { api, A, e1 } = scene();
    expect(() => api.updateNode(e1.id, {})).toThrow(/is an edge, not a node/);
    expect(() => api.updateEdge(A.id, {})).toThrow(/is a node, not an edge/);
    expect(() => api.updateNode('ghost', {})).toThrow(/No node or edge/);
    expect(() => api.updateNode(A.id, null as never)).toThrow(/plain object/);
    expect(() => api.updateEdge(e1.id, { head: 'ghost' })).toThrow(/endpoint/);
  });

  it('works on objects in other views, found by their project-unique id', () => {
    const { api, h, B } = scene();
    h.run('Subgraph', (d) => createSubgraph(d, h.rootId, { kind: 'node', id: B.id }, 'Inside'));
    const innerId = h.view().nodes[B.id].subgraph!;
    const created = h.node('Inner', 5, 5, innerId);
    api.updateNode(created.id, { name: 'edited from outside' });
    expect(h.view(innerId).nodes[created.id].name).toBe('edited from outside');
    expect(api.getNode(created.id)!.name).toBe('edited from outside');
  });

  it('deletes nodes with their edges, and edges alone', () => {
    const { api, A, B, C, e1, e2, live } = scene();
    api.deleteEdge(e2.id);
    expect(live().edges[e2.id]).toBeUndefined();
    expect(live().nodes[C.id]).toBeDefined();
    api.deleteNode(A.id);
    expect(live().nodes[A.id]).toBeUndefined();
    expect(live().edges[e1.id]).toBeUndefined(); // went with its tail node
    expect(live().nodes[B.id]).toBeDefined();
    expect(live().zOrder).not.toContain(A.id);
    expect(live().zOrder).not.toContain(e1.id);
  });

  it('refuses to delete locked objects and portals, leaving the project untouched', () => {
    const { api, h, A, e1, live } = scene();
    h.run('Lock', (d) => {
      d.views[h.rootId].nodes[A.id].locked = true;
      d.views[h.rootId].edges[e1.id].locked = true;
    });
    const before = h.project;
    expect(() => api.deleteNode(A.id)).toThrow(/locked or a portal/);
    expect(() => api.deleteEdge(e1.id)).toThrow(/locked/);
    expect(h.project).toBe(before);
    expect(live().nodes[A.id]).toBeDefined();
  });

  it('refuses to delete a portal node', () => {
    const { api, h, B } = scene();
    h.run('Subgraph', (d) => createSubgraph(d, h.rootId, { kind: 'node', id: B.id }, 'Inside'));
    const innerId = h.view().nodes[B.id].subgraph!;
    const portal = Object.values(h.view(innerId).nodes).find((n) => n.portal !== null)!;
    expect(() => api.deleteNode(portal.id)).toThrow(/portal/);
    expect(h.view(innerId).nodes[portal.id]).toBeDefined();
  });

  it('sets appearance overrides sparsely, for nodes and edges', () => {
    const { api, A, e1, live } = scene();
    api.setAppearance(A.id, { fill: { kind: 'solid', color: '#00ff00' } });
    api.setAppearance(e1.id, { line: { width: 6 } });
    expect(live().nodes[A.id].appearance).toEqual({ fill: { kind: 'solid', color: '#00ff00' } });
    expect(live().edges[e1.id].appearance).toEqual({ line: { width: 6 } });
    api.setAppearance(A.id, { size: { w: 90 } });
    expect(live().nodes[A.id].appearance).toMatchObject({ fill: { color: '#00ff00' }, size: { w: 90 } });
    expect(() => api.setAppearance('ghost', {})).toThrow(ScriptError);
    expect(() => api.setAppearance(A.id, 'red' as never)).toThrow(/plain object/);
  });

  it('records every edit as a script change', () => {
    const { api, A, calls } = scene();
    api.updateNode(A.id, { name: 'x' });
    api.createNode();
    expect(calls.metas.length).toBe(2);
    expect(calls.metas.every((m) => m.source === 'script')).toBe(true);
  });
});

describe('api settings', () => {
  it('sets simple settings of the same type', () => {
    const { api, h } = scene();
    api.setGlobalSetting('gridSize', 64);
    api.setGlobalSetting('backgroundColor', '#000000');
    api.setGlobalSetting('animationsEnabled', false);
    expect(h.project.settings).toMatchObject({ gridSize: 64, backgroundColor: '#000000', animationsEnabled: false });
  });

  it('merges object settings instead of replacing them', () => {
    const { api, h } = scene();
    api.setGlobalSetting('zoomLimits', { max: 4 } as never);
    expect(h.project.settings.zoomLimits).toEqual({ min: 0.05, max: 4 });
    api.setGlobalSetting('defaultNodeAppearance', { size: { w: 100 } } as never);
    expect(h.project.settings.defaultNodeAppearance.size).toEqual({ w: 100, h: 64 });
    expect(h.project.settings.defaultNodeAppearance.shape).toBe('circle');
  });

  it('replaces list settings', () => {
    const { api, h } = scene();
    api.setGlobalSetting('globalTriggers', [{ id: 't', event: 'reset', label: 'Reset' }]);
    expect(h.project.settings.globalTriggers).toHaveLength(1);
  });

  it('refuses unknown settings and values of the wrong type', () => {
    const { api, h } = scene();
    const before = h.project;
    expect(() => api.setGlobalSetting('nope' as never, 1 as never)).toThrow(/Unknown setting/);
    expect(() => api.setGlobalSetting('__proto__' as never, {} as never)).toThrow(/Unknown setting/);
    expect(() => api.setGlobalSetting('gridSize', '64' as never)).toThrow(/expects a number/);
    expect(() => api.setGlobalSetting('gridSize', Number.NaN as never)).toThrow(/expects a number/);
    expect(() => api.setGlobalSetting('zoomLimits', 3 as never)).toThrow(/expects a object/);
    expect(() => api.setGlobalSetting('globalButtons', {} as never)).toThrow(/expects a list/);
    expect(() => api.setGlobalSetting('animationsEnabled', 1 as never)).toThrow(/expects a boolean/);
    expect(h.project).toBe(before);
  });
});

describe('api emit and navigation', () => {
  it('raises events with global scope by default, from itself, in the same cascade', () => {
    const { api, calls, h, ref, A, addTrigger } = scene();
    addTrigger(ref(A), { kind: 'global', event: 'ping' }, { kind: 'playAnimation', animationId: 'seen' });
    api.emit('ping');
    // The api is not part of a cascade here: emit starts one.
    expect(calls.animations).toEqual([[A.id, 'seen']]);
    expect(h.history.snapshot().canUndo).toBe(true);
  });

  it('passes scope and payload to the host, as plain JSON', () => {
    const { event, deps, A, ref } = scene();
    const seen: unknown[][] = [];
    const api = createScriptApi({ ...deps, emit: (...a) => void seen.push(a) }, ref(A), event, {});
    api.emit('x', { scope: 'adjacent', payload: { n: [1, 2] } });
    api.emit('y');
    expect(seen).toEqual([
      [event, 'x', 'adjacent', { kind: 'node', id: A.id }, { n: [1, 2] }],
      [event, 'y', 'global', { kind: 'node', id: A.id }, undefined],
    ]);
  });

  it('rejects bad event names, scopes and payloads', () => {
    const { api } = scene();
    expect(() => api.emit('')).toThrow(/Event name/);
    expect(() => api.emit(5 as never)).toThrow(/Event name/);
    expect(() => api.emit('x', { scope: 'everywhere' as never })).toThrow(/scope/);
    expect(() => api.emit('x', { payload: (() => 1) as never })).toThrow(/payload/);
  });

  it('enters the subgraph of itself or of another object, and complains when there is none', () => {
    const { api, h, B, A, calls } = scene();
    expect(() => api.enterSubgraph()).toThrow(/has no subgraph/);
    h.run('Subgraph', (d) => createSubgraph(d, h.rootId, { kind: 'node', id: B.id }, 'Inside'));
    api.enterSubgraph(B.id);
    expect(calls.entered).toEqual([{ kind: 'node', id: B.id }]);
    expect(() => api.enterSubgraph(A.id)).toThrow(/has no subgraph/);
    expect(() => api.enterSubgraph('ghost')).toThrow(ScriptError);
  });
});
