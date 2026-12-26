import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { AnimationDef, TriggerEvent } from '../types';
import { createSystemEvent, createUserEvent } from '../core/triggers/triggerEvents';
import { removeObjects, updateNode } from '../core/model/mutations';
import { useConsoleStore } from './consoleStore';
import { animationEngine, buildScriptApiDeps, connectEngines, dispatchTrigger, engineClockMs, triggerEngine } from './engines';
import { getActiveProject, mutateActive, undoActive } from './mutator';
import { enterSubgraph } from './navigationController';
import { useNavigationStore } from './navigationStore';
import { useProjectStore } from './projectStore';
import { useRuntimeStore } from './runtimeStore';
import { useUiStore } from './uiStore';
import { addNodeTo, addScriptTrigger, addSubgraphTo, nodeRef, realProject, resetStores, rootId } from './testing/storeHarness';
import { switchMode } from './modeController';

let disconnect: (() => void) | null = null;
beforeEach(() => {
  resetStores();
  disconnect = connectEngines();
});
afterEach(() => {
  disconnect?.();
  disconnect = null;
});

const pulse = (extra: Partial<AnimationDef> = {}): AnimationDef => ({
  id: 'pulse',
  name: 'Pulse',
  durationMs: 1000,
  delayMs: 0,
  loop: 'loop',
  iterations: 'infinite',
  start: { kind: 'manual' },
  tracks: [{ id: 't', property: 'opacity', keyframes: [{ time: 0, value: 0, easing: 'linear' }, { time: 1, value: 1, easing: 'linear' }] }],
  ...extra,
});

function withAnimation(name: string, animation: AnimationDef) {
  const node = addNodeTo(name);
  mutateActive('Animation', (draft) => updateNode(draft, rootId(), node.id, { appearance: { animations: [animation] } }));
  return node;
}

describe('buildScriptApiDeps', () => {
  it('reads the project of the active mode', () => {
    addNodeTo('Real');
    const deps = buildScriptApiDeps();
    expect(deps.getProject()).toBe(realProject());
    switchMode('view');
    expect(deps.getProject()).toBe(useRuntimeStore.getState().sandbox);
    expect(deps.getProject()).not.toBe(realProject());
  });

  it('mutates the real project in edit mode and only the sandbox in view mode', () => {
    const deps = buildScriptApiDeps();
    const node = addNodeTo('A');
    deps.mutate('Rename', (draft) => void (draft.views[draft.rootViewId].nodes[node.id].name = 'edit'), { source: 'script' });
    expect(realProject().views[rootId()].nodes[node.id].name).toBe('edit');
    expect(useProjectStore.getState().historySnapshot.undoLabel).toBe('Rename');

    switchMode('view');
    deps.mutate('Rename', (draft) => void (draft.views[draft.rootViewId].nodes[node.id].name = 'temp'), { source: 'script' });
    expect(getActiveProject().views[rootId()].nodes[node.id].name).toBe('temp');
    expect(realProject().views[rootId()].nodes[node.id].name).toBe('edit');
  });

  it('plays and stops animations on the shared engine, with the engine clock', () => {
    const node = withAnimation('A', pulse());
    const deps = buildScriptApiDeps();
    deps.playAnimation(node.id, 'pulse');
    expect(animationEngine.isAnimating()).toBe(true);
    expect(animationEngine.tick(getActiveProject(), engineClockMs() + 500).get(node.id)?.opacity).toBeGreaterThan(0.3);
    deps.stopAnimation(node.id, 'pulse');
    expect(animationEngine.isAnimating()).toBe(false);
    deps.playAnimation(node.id, 'pulse');
    deps.stopAnimation(node.id);
    expect(animationEngine.isAnimating()).toBe(false);
  });

  it('sets a property directly, and refuses one that cannot be animated', () => {
    const node = addNodeTo('A');
    const deps = buildScriptApiDeps();
    deps.setAnimatedProperty(node.id, 'opacity', 0.3);
    expect(animationEngine.tick(getActiveProject(), 0).get(node.id)).toEqual({ opacity: 0.3 });
    expect(() => deps.setAnimatedProperty(node.id, 'bogus', 1)).toThrow('"bogus" is not an animatable property');
    expect(() => deps.setAnimatedProperty(node.id, '__proto__', 1)).toThrow(/not an animatable property/);
  });

  it('prints log calls to the console, formatted', () => {
    const deps = buildScriptApiDeps();
    deps.log('hello', { a: 1 }, 2);
    deps.log();
    expect(useConsoleStore.getState().entries.map((e) => [e.level, e.text])).toEqual([['log', 'hello {"a":1} 2'], ['log', '']]);
  });

  it('navigates through the navigation controller', () => {
    const outer = addNodeTo('Outer');
    const inner = addSubgraphTo(nodeRef(outer));
    const deps = buildScriptApiDeps();
    deps.enterSubgraph(nodeRef(outer));
    expect(useNavigationStore.getState().path.map((s) => s.viewId)).toEqual([rootId(), inner]);
    deps.exitSubgraph();
    expect(useNavigationStore.getState().path.map((s) => s.viewId)).toEqual([rootId()]);
  });

  it('emits through the trigger engine, one level deeper than the parent', () => {
    const node = addNodeTo('A');
    const seen: TriggerEvent[] = [];
    const stop = triggerEngine.log.subscribe((entry) => void seen.push(entry.event));
    const parent = createUserEvent('click', rootId(), nodeRef(node));
    triggerEngine.dispatch(parent);
    buildScriptApiDeps().emit(parent, 'later', 'global', nodeRef(node));
    stop();
    expect(seen.map((e) => [e.name, e.depth])).toEqual([['click', 0], ['later', 1]]);
  });
});

describe('triggerEngine', () => {
  it('runs a script binding against the active project, as ONE undo step named after the event', () => {
    const node = addNodeTo('A');
    addScriptTrigger(nodeRef(node), { kind: 'global', event: 'spawn' }, "api.createNode({ name: 'one' }); api.createNode({ name: 'two' });");
    dispatchTrigger(createSystemEvent('spawn', rootId()));
    expect(Object.values(realProject().views[rootId()].nodes).map((n) => n.name)).toEqual(['A', 'one', 'two']);
    expect(useProjectStore.getState().historySnapshot.undoLabel).toBe('Trigger: spawn');
    undoActive();
    expect(Object.values(realProject().views[rootId()].nodes).map((n) => n.name)).toEqual(['A']);
  });

  it('in view mode the same script changes only the sandbox', () => {
    const node = addNodeTo('A');
    addScriptTrigger(nodeRef(node), { kind: 'global', event: 'spawn' }, "api.createNode({ name: 'temp' });");
    switchMode('view');
    dispatchTrigger(createSystemEvent('spawn', rootId()));
    expect(Object.keys(getActiveProject().views[rootId()].nodes)).toHaveLength(2);
    expect(Object.keys(realProject().views[rootId()].nodes)).toHaveLength(1);
    switchMode('edit');
    expect(Object.keys(getActiveProject().views[rootId()].nodes)).toHaveLength(1);
  });

  it('prints a failing script as an error in the console, with the event name', () => {
    const node = addNodeTo('A');
    addScriptTrigger(nodeRef(node), { kind: 'click' }, "throw new Error('boom');");
    dispatchTrigger(createUserEvent('click', rootId(), nodeRef(node)));
    const [entry] = useConsoleStore.getState().entries;
    expect(entry.level).toBe('error');
    expect(entry.text).toBe('click: Script "script" on "A": boom');
  });

  it('prints nothing for a cascade that ran without error', () => {
    const node = addNodeTo('A');
    addScriptTrigger(nodeRef(node), { kind: 'click' }, 'api.log("fine");');
    dispatchTrigger(createUserEvent('click', rootId(), nodeRef(node)));
    expect(useConsoleStore.getState().entries.map((e) => e.level)).toEqual(['log']);
  });

  it('lets one script start an animation of another object', () => {
    const target = withAnimation('Target', pulse());
    const trigger = addNodeTo('Trigger');
    addScriptTrigger(nodeRef(trigger), { kind: 'click' }, `api.playAnimation('${target.id}', 'pulse');`);
    dispatchTrigger(createUserEvent('click', rootId(), nodeRef(trigger)));
    expect(animationEngine.isAnimating()).toBe(true);
  });
});

describe('onTrigger animations', () => {
  const onPing = pulse({ start: { kind: 'onTrigger', event: 'ping' } });

  it('start for the objects a global event reaches, even without any binding', () => {
    const a = withAnimation('A', onPing);
    dispatchTrigger(createSystemEvent('ping', rootId()));
    expect(animationEngine.isAnimating()).toBe(true);
    expect(animationEngine.tick(getActiveProject(), engineClockMs() + 10).has(a.id)).toBe(true);
  });

  it('do not start for another event name', () => {
    withAnimation('A', onPing);
    dispatchTrigger(createSystemEvent('pong', rootId()));
    expect(animationEngine.isAnimating()).toBe(false);
  });

  it('start only for the clicked object on a click, and not for the others', () => {
    const clickAnim = pulse({ start: { kind: 'onTrigger', event: 'click' } });
    const a = withAnimation('A', clickAnim);
    const b = withAnimation('B', { ...clickAnim, id: 'pulse' });
    dispatchTrigger(createUserEvent('click', rootId(), nodeRef(a)));
    const overrides = animationEngine.tick(getActiveProject(), engineClockMs() + 10);
    expect(overrides.has(a.id)).toBe(true);
    expect(overrides.has(b.id)).toBe(false);
  });
});

describe('connectEngines: view lifecycle', () => {
  it('entering view mode starts onViewEnter animations and raises viewEnter, in the sandbox', () => {
    const a = withAnimation('A', pulse({ start: { kind: 'onViewEnter' } }));
    addScriptTrigger(nodeRef(a), { kind: 'viewEnter' }, "api.createNode({ name: 'welcome' });");
    expect(animationEngine.isAnimating()).toBe(false);
    switchMode('view');
    expect(animationEngine.isAnimating()).toBe(true);
    expect(Object.values(getActiveProject().views[rootId()].nodes).map((n) => n.name)).toEqual(['A', 'welcome']);
    expect(Object.values(realProject().views[rootId()].nodes).map((n) => n.name)).toEqual(['A']);
  });

  it('nothing is announced in edit mode', () => {
    const a = withAnimation('A', pulse({ start: { kind: 'onViewEnter' } }));
    addScriptTrigger(nodeRef(a), { kind: 'viewEnter' }, "api.createNode({ name: 'welcome' });");
    addSubgraphTo(nodeRef(a));
    enterSubgraph(nodeRef(a));
    expect(useNavigationStore.getState().path).toHaveLength(2);
    expect(animationEngine.isAnimating()).toBe(false);
    expect(Object.keys(realProject().views[rootId()].nodes)).toHaveLength(1);
  });

  it('in view mode, entering a subgraph raises viewExit on the old view and viewEnter on the new one', () => {
    const outer = addNodeTo('Outer');
    const inner = addSubgraphTo(nodeRef(outer));
    const deep = addNodeTo('Deep', 0, 0, inner);
    addScriptTrigger(nodeRef(outer), { kind: 'global', event: 'viewExit' }, "api.log('exit root');");
    addScriptTrigger(nodeRef(deep), { kind: 'viewEnter' }, "api.log('enter inner');", inner);
    switchMode('view');
    useConsoleStore.getState().clear();
    enterSubgraph(nodeRef(outer));
    expect(useConsoleStore.getState().entries.map((e) => e.text)).toEqual(['exit root', 'enter inner']);
  });

  it('leaving a view stops the animations running in it', () => {
    const outer = withAnimation('Outer', pulse());
    addSubgraphTo(nodeRef(outer));
    switchMode('view');
    animationEngine.play(outer.id, 'pulse', engineClockMs());
    expect(animationEngine.isAnimating()).toBe(true);
    enterSubgraph(nodeRef(outer));
    expect(animationEngine.isAnimating()).toBe(false);
  });

  it('keeps the route valid when the user undoes the creation of the subgraph they are in', () => {
    const outer = addNodeTo('Outer');
    addSubgraphTo(nodeRef(outer));
    enterSubgraph(nodeRef(outer));
    expect(useNavigationStore.getState().path).toHaveLength(2);
    undoActive();
    expect(useNavigationStore.getState().path).toHaveLength(1);
  });

  it('follows the sandbox too: leaving view mode returns to a route the saved project has', () => {
    const outer = addNodeTo('Outer');
    switchMode('view');
    const temp = addSubgraphTo(nodeRef(outer), 'Temp');
    enterSubgraph(nodeRef(outer));
    expect(useNavigationStore.getState().path.map((s) => s.viewId)).toContain(temp);
    switchMode('edit');
    expect(useNavigationStore.getState().path.map((s) => s.viewId)).toEqual([rootId()]);
  });
});

describe('connectEngines: the route follows the project', () => {
  it('in view mode too: removing the view the person is in (a script, say) takes them back up', () => {
    const owner = addNodeTo('Owner');
    addSubgraphTo(nodeRef(owner));
    switchMode('view');
    enterSubgraph(nodeRef(owner));
    expect(useNavigationStore.getState().path).toHaveLength(2);
    mutateActive('Script removes it', (draft) => void removeObjects(draft, rootId(), [nodeRef(owner)]));
    expect(useNavigationStore.getState().path.map((s) => s.viewId)).toEqual([rootId()]);
  });

  it('in edit mode: undoing the creation of the subgraph the person is in takes them back up', () => {
    const owner = addNodeTo('Owner');
    addSubgraphTo(nodeRef(owner));
    enterSubgraph(nodeRef(owner));
    undoActive();
    expect(useNavigationStore.getState().path.map((s) => s.viewId)).toEqual([rootId()]);
  });
});

describe('connectEngines: disconnecting', () => {
  it('stops announcing views, following the project and printing trigger errors', () => {
    withAnimation('A', pulse({ start: { kind: 'onViewEnter' } }));
    const node = addNodeTo('B');
    addScriptTrigger(nodeRef(node), { kind: 'click' }, "throw new Error('x');");
    disconnect?.();
    disconnect = null;

    switchMode('view');
    expect(animationEngine.isAnimating()).toBe(false);
    dispatchTrigger(createUserEvent('click', rootId(), nodeRef(node)));
    expect(useConsoleStore.getState().entries).toEqual([]);
  });

  it('a stale disconnect does not undo a newer connection (React strict mode mounts, cleans up and mounts again)', () => {
    withAnimation('A', pulse({ start: { kind: 'onViewEnter' } }));
    const first = disconnect!;
    disconnect = connectEngines(); // the second connection replaces the first
    first(); // ...and then the first one's cleanup runs late
    switchMode('view');
    expect(animationEngine.isAnimating()).toBe(true);
  });

  it('disconnecting the current connection stops the announcements', () => {
    withAnimation('A', pulse({ start: { kind: 'onViewEnter' } }));
    disconnect?.();
    disconnect = null;
    switchMode('view');
    expect(animationEngine.isAnimating()).toBe(false);
  });
});
