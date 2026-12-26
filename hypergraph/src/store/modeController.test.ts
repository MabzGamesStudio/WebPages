import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { updateNode } from '../core/model/mutations';
import { animationEngine, connectEngines, engineClockMs } from './engines';
import { resetViewSession, switchMode } from './modeController';
import { getActiveProject, mutateActive } from './mutator';
import { enterSubgraph } from './navigationController';
import { useNavigationStore } from './navigationStore';
import { useRuntimeStore } from './runtimeStore';
import { useSelectionStore } from './selectionStore';
import { useUiStore } from './uiStore';
import { addNodeTo, addScriptTrigger, addSubgraphTo, nodeRef, realProject, resetStores, rootId } from './testing/storeHarness';

let disconnect: (() => void) | null = null;
beforeEach(() => {
  resetStores();
  disconnect = connectEngines();
});
afterEach(() => disconnect?.());

const names = (project = getActiveProject()) => Object.values(project.views[project.rootViewId].nodes).map((n) => n.name);

describe('switchMode', () => {
  it('view mode: clones the project into a sandbox, selects the select tool and clears the selection', () => {
    const a = addNodeTo('A');
    useSelectionStore.getState().set([nodeRef(a)]);
    useUiStore.getState().setTool('createNode');
    switchMode('view');
    expect(useUiStore.getState().mode).toBe('view');
    expect(useUiStore.getState().activeTool).toBe('select');
    expect(useSelectionStore.getState().nodeIds).toEqual([]);
    const sandbox = useRuntimeStore.getState().sandbox;
    expect(sandbox).not.toBeNull();
    expect(sandbox).not.toBe(realProject());
    expect(sandbox).toEqual(realProject());
  });

  it('edit mode: starts with the select tool again, whatever was chosen in view mode', () => {
    switchMode('view');
    useUiStore.setState({ activeTool: 'pan' });
    switchMode('edit');
    expect(useUiStore.getState().activeTool).toBe('select');
  });

  it('edit mode: throws the sandbox away, so view-mode changes vanish', () => {
    addNodeTo('A');
    switchMode('view');
    addNodeTo('Temporary');
    expect(names()).toEqual(['A', 'Temporary']);
    switchMode('edit');
    expect(useRuntimeStore.getState().sandbox).toBeNull();
    expect(useUiStore.getState().mode).toBe('edit');
    expect(names()).toEqual(['A']);
    expect(names(realProject())).toEqual(['A']);
  });

  it('view mode changes leave the saved project and its undo history alone', () => {
    addNodeTo('A');
    const before = realProject();
    const snapshot = useRuntimeStore.getState().historySnapshot;
    switchMode('view');
    addNodeTo('B');
    expect(realProject()).toBe(before);
    expect(useRuntimeStore.getState().historySnapshot).not.toBe(snapshot);
  });

  it('switching to the mode that is already active does nothing', () => {
    const a = addNodeTo('A');
    useSelectionStore.getState().set([nodeRef(a)]);
    switchMode('edit');
    expect(useSelectionStore.getState().nodeIds).toEqual([a.id]);
    switchMode('view');
    useSelectionStore.getState().set([nodeRef(a)]);
    switchMode('view');
    expect(useSelectionStore.getState().nodeIds).toEqual([a.id]);
  });

  it('starts the route at the root when there is none, and keeps the view the user is in', () => {
    const outer = addNodeTo('Outer');
    const inner = addSubgraphTo(nodeRef(outer));
    switchMode('view');
    expect(useNavigationStore.getState().path.map((s) => s.viewId)).toEqual([rootId()]);
    enterSubgraph(nodeRef(outer));
    switchMode('edit');
    expect(useNavigationStore.getState().path.map((s) => s.viewId)).toEqual([rootId(), inner]);
  });

  it('stops running animations when the mode changes', () => {
    const a = addNodeTo('A');
    animationEngine.play(a.id, 'x', engineClockMs());
    switchMode('view');
    expect(animationEngine.isAnimating()).toBe(false);
  });

  it('entering view mode starts onViewEnter animations and raises viewEnter', () => {
    const a = addNodeTo('A');
    mutateActive('Animation', (draft) =>
      updateNode(draft, rootId(), a.id, {
        appearance: {
          animations: [{ id: 'in', name: 'In', durationMs: 500, delayMs: 0, loop: 'once', iterations: 1, start: { kind: 'onViewEnter' }, tracks: [] }],
        },
      }),
    );
    addScriptTrigger(nodeRef(a), { kind: 'viewEnter' }, "api.createNode({ name: 'hello' });");
    switchMode('view');
    expect(names()).toEqual(['A', 'hello']);
    expect(animationEngine.isAnimating()).toBe(true);
    switchMode('edit');
    expect(names()).toEqual(['A']);
  });

  it('leaving view mode does not raise viewEnter', () => {
    const a = addNodeTo('A');
    addScriptTrigger(nodeRef(a), { kind: 'viewEnter' }, "api.createNode({ name: 'hello' });");
    switchMode('view');
    switchMode('edit');
    expect(names(realProject())).toEqual(['A']);
  });
});

describe('resetViewSession', () => {
  it('does nothing in edit mode', () => {
    addNodeTo('A');
    const before = realProject();
    resetViewSession();
    expect(realProject()).toBe(before);
    expect(useRuntimeStore.getState().sandbox).toBeNull();
  });

  it('restarts the session from the saved project, and enters the visible view again', () => {
    const a = addNodeTo('A');
    addScriptTrigger(nodeRef(a), { kind: 'viewEnter' }, "api.createNode({ name: 'welcome' });");
    switchMode('view');
    addNodeTo('Extra');
    useSelectionStore.getState().set([nodeRef(a)]);
    expect(names()).toEqual(['A', 'welcome', 'Extra']);
    resetViewSession();
    expect(names()).toEqual(['A', 'welcome']); // Extra is gone, the entry script ran again
    expect(useSelectionStore.getState().nodeIds).toEqual([]);
    expect(useUiStore.getState().mode).toBe('view');
  });
});
