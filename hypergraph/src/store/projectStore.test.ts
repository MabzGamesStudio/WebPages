import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createEmptyProject, createNode } from '../core/model/factories';
import { addNode } from '../core/model/mutations';
import { useProjectStore } from './projectStore';

const store = () => useProjectStore.getState();
const nodeCount = () => Object.keys(store().project.views[store().project.rootViewId].nodes).length;
const addOne = () => store().mutate('Add node', (draft) => addNode(draft, draft.rootViewId, createNode({ x: 0, y: 0 })));

beforeEach(() => store().newProject());

describe('useProjectStore: unsaved changes', () => {
  it('starts clean', () => {
    expect(store().dirty).toBe(false);
  });

  it('an edit makes the project dirty, and saving makes it clean again', () => {
    addOne();
    expect(store().dirty).toBe(true);
    store().markSaved();
    expect(store().dirty).toBe(false);
  });

  it('a recipe that changes nothing is not an edit: same project, still clean, no undo step', () => {
    const before = store().project;
    store().mutate('Nothing', () => undefined);
    expect(store().project).toBe(before);
    expect(store().dirty).toBe(false);
    expect(store().historySnapshot.canUndo).toBe(false);
  });

  it('a recipe that changes nothing does not clear the unsaved flag either', () => {
    addOne();
    store().mutate('Nothing', () => undefined);
    expect(store().dirty).toBe(true);
  });

  it('undo and redo count as changes (the saved copy no longer matches for sure)', () => {
    addOne();
    store().markSaved();
    store().undo();
    expect(store().dirty).toBe(true);
    expect(nodeCount()).toBe(0);
    store().markSaved();
    store().redo();
    expect(store().dirty).toBe(true);
    expect(nodeCount()).toBe(1);
  });

  it('markDirty flags a project that is not on the server yet', () => {
    store().markDirty();
    expect(store().dirty).toBe(true);
  });
});

describe('useProjectStore: a freshly started app', () => {
  it('starts with an empty, saved project whose registry is already in step with its defaults', async () => {
    vi.resetModules();
    const { useProjectStore: fresh } = await import('./projectStore');
    const state = fresh.getState();
    expect(state.dirty).toBe(false);
    expect(state.historySnapshot.canUndo).toBe(false);
    expect(Object.keys(state.project.views[state.project.rootViewId].nodes)).toEqual([]);
    expect(Object.keys(state.project.registry.font).length).toBeGreaterThan(0);
  });
});

describe('useProjectStore: replacing the project', () => {
  it('loadProject opens it as saved, with a fresh history', () => {
    addOne();
    const other = createEmptyProject('Other');
    store().loadProject(other);
    expect(store().project).toBe(other);
    expect(store().dirty).toBe(false);
    expect(store().historySnapshot.canUndo).toBe(false);
    store().undo(); // nothing to undo: the old history is gone
    expect(store().project.name).toBe('Other');
  });

  it('a new project already lists what its defaults use, so the first edit changes only what the person did', () => {
    expect(Object.keys(store().project.registry.font).length).toBeGreaterThan(0);
    const before = store().project.registry;
    addOne();
    expect(store().project.registry.font).toEqual(before.font);
  });

  it('newProject starts empty, clean and with a name when given one', () => {
    addOne();
    store().newProject('Fresh');
    expect(store().project.name).toBe('Fresh');
    expect(nodeCount()).toBe(0);
    expect(store().dirty).toBe(false);
    expect(store().historySnapshot.canUndo).toBe(false);
  });
});
