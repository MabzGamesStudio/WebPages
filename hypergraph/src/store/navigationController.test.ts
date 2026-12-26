import { beforeEach, describe, expect, it } from 'vitest';
import type { Id } from '../types';
import { removeObjects } from '../core/model/mutations';
import { getActiveProject, mutateActive, undoActive } from './mutator';
import {
  announceViewEntered,
  currentViewIdNow,
  enterSubgraph,
  exitSubgraph,
  jumpToStep,
  resetNavigation,
  setViewLifecycle,
  syncNavigation,
} from './navigationController';
import { useNavigationStore } from './navigationStore';
import { useRuntimeStore } from './runtimeStore';
import { useSelectionStore } from './selectionStore';
import { useUiStore } from './uiStore';
import { addEdgeTo, addNodeTo, addSubgraphTo, edgeRef, nodeRef, resetStores, rootId } from './testing/storeHarness';

beforeEach(resetStores);

const path = () => useNavigationStore.getState().path.map((step) => step.viewId);

/** root -> (node Outer) -> inner -> (node Deep) -> deeper */
function nested() {
  const outer = addNodeTo('Outer');
  const inner = addSubgraphTo(nodeRef(outer), 'Inner');
  const deep = addNodeTo('Deep', 0, 0, inner);
  const deeper = addSubgraphTo(nodeRef(deep), 'Deeper', inner);
  return { outer, inner, deep, deeper, root: rootId() };
}

function recordLifecycle() {
  const calls: string[] = [];
  setViewLifecycle({ leaving: (id) => void calls.push(`leaving ${id}`), entered: (id) => void calls.push(`entered ${id}`) });
  return calls;
}

describe('currentViewIdNow', () => {
  it('is the root while no route is set, and the last step afterwards', () => {
    const { outer, inner, root } = nested();
    expect(path()).toEqual([]);
    expect(currentViewIdNow()).toBe(root);
    enterSubgraph(nodeRef(outer));
    expect(currentViewIdNow()).toBe(inner);
  });
});

describe('enterSubgraph / exitSubgraph / jumpToStep', () => {
  it('enters the subgraph of an object, starting from the root route when none is set', () => {
    const { outer, inner, root } = nested();
    expect(enterSubgraph(nodeRef(outer))).toBe(true);
    expect(path()).toEqual([root, inner]);
    expect(useNavigationStore.getState().path[1].via).toEqual(nodeRef(outer));
  });

  it('goes up one level at a time, and not above the root', () => {
    const { outer, deep, inner, root } = nested();
    enterSubgraph(nodeRef(outer));
    enterSubgraph(nodeRef(deep));
    expect(path()).toHaveLength(3);
    expect(exitSubgraph()).toBe(true);
    expect(path()).toEqual([root, inner]);
    expect(exitSubgraph()).toBe(true);
    expect(path()).toEqual([root]);
    expect(exitSubgraph()).toBe(false);
    expect(path()).toEqual([root]);
  });

  it('jumps to a breadcrumb step and keeps the route up to it', () => {
    const { outer, deep, inner, root } = nested();
    enterSubgraph(nodeRef(outer));
    enterSubgraph(nodeRef(deep));
    expect(jumpToStep(1)).toBe(true);
    expect(path()).toEqual([root, inner]);
    expect(jumpToStep(1)).toBe(false); // already there
    expect(jumpToStep(0)).toBe(true);
    expect(path()).toEqual([root]);
    expect(jumpToStep(-3)).toBe(false);
    expect(jumpToStep(99)).toBe(false); // clamps to the last step, which is where we are
  });

  it('does nothing for an object without a subgraph, an unknown object or a view already on the route', () => {
    const plain = addNodeTo('Plain');
    expect(enterSubgraph(nodeRef(plain))).toBe(false);
    expect(enterSubgraph({ kind: 'node', id: 'ghost' })).toBe(false);
    expect(path()).toEqual([rootId()]);
  });

  it('clears the selection when the visible view changes, and only then', () => {
    const { outer } = nested();
    useSelectionStore.getState().set([nodeRef(outer)]);
    exitSubgraph(); // already at the root: nothing changes
    expect(useSelectionStore.getState().nodeIds).toEqual([outer.id]);
    enterSubgraph(nodeRef(outer));
    expect(useSelectionStore.getState().nodeIds).toEqual([]);
  });

  it('announces leaving the old view, then entering the new one, in that order', () => {
    const { outer, inner, root } = nested();
    const calls = recordLifecycle();
    enterSubgraph(nodeRef(outer));
    exitSubgraph();
    expect(calls).toEqual([`leaving ${root}`, `entered ${inner}`, `leaving ${inner}`, `entered ${root}`]);
  });

  it('announces nothing when the move does not happen', () => {
    const calls = recordLifecycle();
    exitSubgraph();
    jumpToStep(0);
    enterSubgraph({ kind: 'node', id: 'ghost' });
    expect(calls).toEqual([]);
  });

  it('the old view is still current while it is being left, the new one already when it is entered', () => {
    const { outer, inner, root } = nested();
    const seen: Id[] = [];
    setViewLifecycle({ leaving: () => void seen.push(currentViewIdNow()), entered: () => void seen.push(currentViewIdNow()) });
    enterSubgraph(nodeRef(outer));
    expect(seen).toEqual([root, inner]);
  });

  it('works without any lifecycle registered', () => {
    const { outer } = nested();
    setViewLifecycle(null);
    expect(enterSubgraph(nodeRef(outer))).toBe(true);
  });
});

describe('view mode', () => {
  it('navigates the sandbox: a subgraph created during the session can be entered, the saved project does not have it', () => {
    const { root } = nested();
    useRuntimeStore.getState().beginSession(getActiveProject());
    useUiStore.getState().setMode('view');
    const sandboxNode = addNodeTo('Sandbox only');
    const view = addSubgraphTo(nodeRef(sandboxNode), 'Temp');
    expect(enterSubgraph(nodeRef(sandboxNode))).toBe(true);
    expect(path()).toEqual([root, view]);
  });
});

describe('syncNavigation', () => {
  it('starts the route at the root when there is none, without announcing anything', () => {
    const calls = recordLifecycle();
    syncNavigation();
    expect(path()).toEqual([rootId()]);
    expect(calls).toEqual([]);
  });

  it('leaves a valid route and selection untouched (the same objects, so nothing re-renders)', () => {
    const { outer } = nested();
    enterSubgraph(nodeRef(outer));
    const before = useNavigationStore.getState().path;
    const calls = recordLifecycle();
    syncNavigation();
    expect(useNavigationStore.getState().path).toBe(before);
    expect(calls).toEqual([]);
  });

  it('cuts the route back to the last view that still exists when the visible view is removed, and announces it', () => {
    const { outer, root } = nested();
    enterSubgraph(nodeRef(outer));
    useSelectionStore.getState().set([{ kind: 'node', id: 'whatever' }]);
    const calls = recordLifecycle();
    mutateActive('Delete', (draft) => void removeObjects(draft, root, [nodeRef(outer)]));
    syncNavigation();
    expect(path()).toEqual([root]);
    expect(useSelectionStore.getState().nodeIds).toEqual([]);
    expect(calls).toEqual([`entered ${root}`]);
  });

  it('cuts the route back after an undo removed the subgraph', () => {
    const outer = addNodeTo('Outer');
    const inner = addSubgraphTo(nodeRef(outer));
    enterSubgraph(nodeRef(outer));
    expect(path()).toContain(inner);
    undoActive(); // the subgraph is gone
    syncNavigation();
    expect(path()).toEqual([rootId()]);
  });

  it('drops selected objects that no longer exist and keeps the others', () => {
    const a = addNodeTo('A');
    const b = addNodeTo('B');
    useSelectionStore.getState().set([nodeRef(a), nodeRef(b), { kind: 'edge', id: 'ghost-edge' }]);
    mutateActive('Delete', (draft) => void removeObjects(draft, rootId(), [nodeRef(a)]));
    syncNavigation();
    expect(useSelectionStore.getState().nodeIds).toEqual([b.id]);
    expect(useSelectionStore.getState().edgeIds).toEqual([]);
  });

  it('prunes when only a node vanished, keeping the selected edge as an edge', () => {
    const a = addNodeTo('A');
    const b = addNodeTo('B');
    const loose = addNodeTo('Loose'); // no edges: deleting it removes nothing else
    const ab = addEdgeTo(a, b);
    useSelectionStore.getState().set([nodeRef(a), nodeRef(loose), edgeRef(ab)]);
    mutateActive('Delete Loose', (draft) => void removeObjects(draft, rootId(), [nodeRef(loose)]));
    syncNavigation();
    expect(useSelectionStore.getState().nodeIds).toEqual([a.id]);
    expect(useSelectionStore.getState().edgeIds).toEqual([ab.id]);
  });

  it('prunes when only an edge vanished, keeping the selected nodes as nodes', () => {
    const a = addNodeTo('A');
    const b = addNodeTo('B');
    const ab = addEdgeTo(a, b);
    useSelectionStore.getState().set([nodeRef(a), nodeRef(b), edgeRef(ab)]);
    mutateActive('Delete the edge', (draft) => void removeObjects(draft, rootId(), [edgeRef(ab)]));
    syncNavigation();
    expect(useSelectionStore.getState().nodeIds).toEqual([a.id, b.id]);
    expect(useSelectionStore.getState().edgeIds).toEqual([]);
  });

  it('does not touch a selection that is all valid', () => {
    const a = addNodeTo('A');
    useSelectionStore.getState().set([nodeRef(a)]);
    const before = useSelectionStore.getState().nodeIds;
    syncNavigation();
    expect(useSelectionStore.getState().nodeIds).toBe(before);
  });

  it('starts over at the root when the route begins in a view that is not the root', () => {
    nested();
    useNavigationStore.getState().setPath([{ viewId: 'some-old-root' }]);
    syncNavigation();
    expect(path()).toEqual([rootId()]);
  });
});

describe('announceViewEntered / resetNavigation', () => {
  it('announces the visible view', () => {
    const { outer, inner } = nested();
    enterSubgraph(nodeRef(outer));
    const calls = recordLifecycle();
    announceViewEntered();
    expect(calls).toEqual([`entered ${inner}`]);
  });

  it('resetNavigation starts at the root of the active project and clears the selection, silently', () => {
    const { outer } = nested();
    enterSubgraph(nodeRef(outer));
    useSelectionStore.getState().set([nodeRef(outer)]);
    const calls = recordLifecycle();
    resetNavigation();
    expect(path()).toEqual([rootId()]);
    expect(useSelectionStore.getState().nodeIds).toEqual([]);
    expect(calls).toEqual([]);
  });
});
