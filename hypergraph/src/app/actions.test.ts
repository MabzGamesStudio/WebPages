import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ProjectSummary } from '../types';
import { projectsApi } from '../api/client';
import { ProjectFileError } from '../core/io/errors';
import { exportProjectFile, importProjectFile } from '../core/io/importExport';
import { createStyleResolver } from '../core/appearance/resolve';
import { getViewBounds } from '../core/geometry/bounds';
import { createEmptyProject } from '../core/model/factories';
import { serializeProject } from '../core/io/serialize';
import { updateNode } from '../core/model/mutations';
import { PresetConfigError } from '../core/presets';
import { confirmDialog } from '../platform/dialogs';
import { useConsoleStore } from '../store/consoleStore';
import { useDialogStore } from '../store/dialogStore';
import { animationEngine, connectEngines } from '../store/engines';
import { useInteractionStore } from '../store/interactionStore';
import { switchMode } from '../store/modeController';
import { getActiveProject, mutateActive } from '../store/mutator';
import { enterSubgraph as enterSubgraphNow } from '../store/navigationController';
import { useNavigationStore } from '../store/navigationStore';
import { useNotificationStore } from '../store/notificationStore';
import { useProjectStore } from '../store/projectStore';
import { useSelectionStore } from '../store/selectionStore';
import { addEdgeTo, addNodeTo, addSubgraphTo, edgeRef, nodeRef, realProject, resetStores, rootId } from '../store/testing/storeHarness';
import { useUiStore } from '../store/uiStore';
import { useViewportStore } from '../store/viewportStore';
import {
  deleteSelection,
  duplicateSelection,
  enterSelectedSubgraph,
  cancelOrExit,
  exitSubgraph,
  exportProject,
  importProject,
  insertPreset,
  newProject,
  openLatestProject,
  openProject,
  openProjectById,
  redo,
  resetCamera,
  saveProject,
  selectAll,
  undo,
  zoomToFit,
  ZOOM_FIT_PADDING,
} from './actions';

vi.mock('../api/client', () => ({ projectsApi: { list: vi.fn(), load: vi.fn(), save: vi.fn(), remove: vi.fn() } }));
vi.mock('../core/io/importExport', () => ({ importProjectFile: vi.fn(), exportProjectFile: vi.fn() }));
vi.mock('../platform/dialogs', () => ({ confirmDialog: vi.fn() }));

const api = vi.mocked(projectsApi);
const confirm = vi.mocked(confirmDialog);

let disconnect: (() => void) | null = null;
beforeEach(() => {
  vi.resetAllMocks();
  confirm.mockReturnValue(true);
  api.save.mockResolvedValue({ ok: true });
  resetStores();
  disconnect = connectEngines();
});
afterEach(() => disconnect?.());

const messages = () => useNotificationStore.getState().notifications.map((n) => [n.kind, n.text]);
const lastMessage = () => messages().at(-1);
const nodeNames = () => Object.values(getActiveProject().views[rootId()].nodes).map((n) => n.name);
const undoLabel = () => useProjectStore.getState().historySnapshot.undoLabel;
const select = (...refs: Array<ReturnType<typeof nodeRef>>) => useSelectionStore.getState().set(refs);

describe('undo / redo', () => {
  it('step through the active history', () => {
    addNodeTo('A');
    undo();
    expect(nodeNames()).toEqual([]);
    redo();
    expect(nodeNames()).toEqual(['A']);
  });
});

describe('newProject', () => {
  it('starts an empty project without asking when nothing is unsaved', () => {
    const oldId = realProject().id;
    newProject();
    expect(confirm).not.toHaveBeenCalled();
    expect(realProject().id).not.toBe(oldId);
  });

  it('asks when there are unsaved changes, and keeps everything on "no"', () => {
    addNodeTo('A');
    confirm.mockReturnValue(false);
    newProject();
    expect(confirm).toHaveBeenCalledWith('You have unsaved changes. Discard them?');
    expect(nodeNames()).toEqual(['A']);
  });

  it('replaces the project on "yes" and resets selection, route, cameras, console, hover and mode', () => {
    const a = addNodeTo('A');
    const inner = addSubgraphTo(nodeRef(a));
    enterSubgraphNow(nodeRef(a));
    select(nodeRef(a));
    useViewportStore.getState().set(inner, { x: 1, y: 2, zoom: 3 });
    useConsoleStore.getState().add('log', 'old');
    useInteractionStore.getState().setHover({ kind: 'node', id: a.id });
    switchMode('view');
    newProject();
    expect(confirm).toHaveBeenCalledTimes(1);
    expect(useUiStore.getState().mode).toBe('edit');
    expect(nodeNames()).toEqual([]);
    expect(useNavigationStore.getState().path.map((s) => s.viewId)).toEqual([rootId()]);
    expect(useSelectionStore.getState().nodeIds).toEqual([]);
    expect(useViewportStore.getState().viewports).toEqual({});
    expect(useConsoleStore.getState().entries).toEqual([]);
    expect(useInteractionStore.getState().hover).toBeNull();
    expect(useProjectStore.getState().dirty).toBe(false);
    expect(useProjectStore.getState().historySnapshot.canUndo).toBe(false);
  });
});

describe('saveProject', () => {
  it('sends the open project under its own id with a fresh updatedAt, then clears the unsaved flag', async () => {
    addNodeTo('A');
    const project = realProject();
    expect(await saveProject()).toBe(true);
    expect(api.save).toHaveBeenCalledTimes(1);
    const sent = api.save.mock.calls[0][0];
    expect(sent).toEqual({ ...project, updatedAt: sent.updatedAt });
    expect(Date.parse(sent.updatedAt)).toBeGreaterThan(Date.parse(project.updatedAt) - 1);
    expect(sent.updatedAt).not.toBe(project.updatedAt);
    expect(useProjectStore.getState().dirty).toBe(false);
    expect(realProject()).toBe(project); // saving is not an edit
    expect(lastMessage()).toEqual(['success', `Saved "${project.name}"`]);
  });

  it('stays quiet when asked to (autosave)', async () => {
    addNodeTo('A');
    await saveProject({ quiet: true });
    expect(messages()).toEqual([]);
    expect(useProjectStore.getState().dirty).toBe(false);
  });

  it('reports a server failure, stays unsaved and resolves false', async () => {
    addNodeTo('A');
    api.save.mockRejectedValue(new Error('disk full'));
    expect(await saveProject({ quiet: true })).toBe(false);
    expect(lastMessage()).toEqual(['error', 'Could not save: disk full']);
    expect(useProjectStore.getState().dirty).toBe(true);
  });

  it('hands a failure to onError instead of the notification list when asked to', async () => {
    addNodeTo('A');
    api.save.mockRejectedValue(new Error('offline'));
    const seen: string[] = [];
    expect(await saveProject({ quiet: true, onError: (m) => seen.push(m) })).toBe(false);
    expect(seen).toEqual(['Could not save: offline']);
    expect(messages()).toEqual([]);
  });

  it('refuses a project the file format cannot hold, without contacting the server', async () => {
    const a = addNodeTo('A');
    mutateActive('Break', (draft) => updateNode(draft, rootId(), a.id, { position: { x: Number.NaN, y: 0 } }));
    expect(() => serializeProject(realProject())).toThrow(ProjectFileError);
    expect(await saveProject()).toBe(false);
    expect(api.save).not.toHaveBeenCalled();
    expect(lastMessage()?.[0]).toBe('error');
    expect(lastMessage()?.[1]).toMatch(/^Could not save: /);
  });

  it('stays unsaved when the project was edited while the request was running', async () => {
    addNodeTo('A');
    let finish: () => void = () => undefined;
    api.save.mockReturnValue(new Promise((resolve) => (finish = () => resolve({ ok: true }))));
    const saving = saveProject({ quiet: true });
    await vi.waitFor(() => expect(api.save).toHaveBeenCalledTimes(1)); // the request is running now
    addNodeTo('B'); // edited during the request
    finish();
    expect(await saving).toBe(true);
    expect(useProjectStore.getState().dirty).toBe(true);
  });

  it('runs saves one after another, each with the project as it is when it starts', async () => {
    addNodeTo('A');
    const started: number[] = [];
    const finishers: Array<() => void> = [];
    api.save.mockImplementation((project) => {
      started.push(Object.keys(project.views[project.rootViewId].nodes).length);
      return new Promise((resolve) => finishers.push(() => resolve({ ok: true })));
    });
    const first = saveProject({ quiet: true });
    const second = saveProject({ quiet: true });
    await Promise.resolve();
    expect(started).toEqual([1]); // the second waits
    addNodeTo('B');
    finishers[0]();
    await first;
    await vi.waitFor(() => expect(started).toEqual([1, 2])); // and sees the newer project
    finishers[1]();
    await second;
    expect(useProjectStore.getState().dirty).toBe(false);
  });

  it('a failed save does not block the ones after it', async () => {
    addNodeTo('A');
    api.save.mockRejectedValueOnce(new Error('offline'));
    const first = saveProject({ quiet: true });
    const second = saveProject({ quiet: true });
    expect([await first, await second]).toEqual([false, true]);
  });

  it('saves the real project, not the view-mode sandbox', async () => {
    addNodeTo('A');
    switchMode('view');
    addNodeTo('Temporary');
    await saveProject({ quiet: true });
    const sent = api.save.mock.calls[0][0];
    expect(Object.values(sent.views[sent.rootViewId].nodes).map((n) => n.name)).toEqual(['A']);
  });
});

describe('openProject', () => {
  const summaries: ProjectSummary[] = [{ id: 'p1', name: 'One', updatedAt: '2026-01-01T00:00:00Z' }];

  it('opens the picker with the saved projects', async () => {
    api.list.mockResolvedValue(summaries);
    await openProject();
    expect(useDialogStore.getState().dialog).toEqual({ kind: 'openProject', projects: summaries });
  });

  it('says so when nothing is saved yet, and does not open an empty picker', async () => {
    api.list.mockResolvedValue([]);
    await openProject();
    expect(useDialogStore.getState().dialog).toBeNull();
    expect(lastMessage()).toEqual(['info', 'There are no saved projects yet.']);
  });

  it('reports a server failure', async () => {
    api.list.mockRejectedValue(new Error('Request failed: 500'));
    await openProject();
    expect(lastMessage()).toEqual(['error', 'Could not list the saved projects: Request failed: 500']);
    expect(useDialogStore.getState().dialog).toBeNull();
  });
});

describe('openProjectById', () => {
  const saved = () => {
    const project = createEmptyProject('Saved one');
    return JSON.parse(serializeProject(project)) as unknown;
  };

  it('loads, migrates and opens the project, closes the picker and says so', async () => {
    api.load.mockResolvedValue(saved());
    useDialogStore.getState().open({ kind: 'openProject', projects: [] });
    expect(await openProjectById('p1')).toBe(true);
    expect(api.load).toHaveBeenCalledWith('p1');
    expect(realProject().name).toBe('Saved one');
    expect(useProjectStore.getState().dirty).toBe(false);
    expect(useDialogStore.getState().dialog).toBeNull();
    expect(lastMessage()).toEqual(['success', 'Opened "Saved one"']);
    expect(useNavigationStore.getState().path.map((s) => s.viewId)).toEqual([realProject().rootViewId]);
  });

  it('asks first when there are unsaved changes, and does not even fetch on "no"', async () => {
    addNodeTo('Unsaved');
    confirm.mockReturnValue(false);
    expect(await openProjectById('p1')).toBe(false);
    expect(api.load).not.toHaveBeenCalled();
    expect(nodeNames()).toEqual(['Unsaved']);
  });

  it('asks again when the project was edited while the file was loading, and keeps the edits on "no"', async () => {
    let finish: (value: unknown) => void = () => undefined;
    api.load.mockReturnValue(new Promise((resolve) => (finish = resolve)));
    const opening = openProjectById('p1');
    addNodeTo('Typed meanwhile');
    confirm.mockReturnValue(false);
    finish(saved());
    expect(await opening).toBe(false);
    expect(confirm).toHaveBeenCalledTimes(1);
    expect(nodeNames()).toEqual(['Typed meanwhile']);
  });

  it('opens it anyway when the person agrees to discard the edits made meanwhile', async () => {
    let finish: (value: unknown) => void = () => undefined;
    api.load.mockReturnValue(new Promise((resolve) => (finish = resolve)));
    const opening = openProjectById('p1');
    addNodeTo('Typed meanwhile');
    finish(saved());
    expect(await opening).toBe(true);
    expect(realProject().name).toBe('Saved one');
  });

  it('mentions repairs and upgrades', async () => {
    const raw = saved() as { views: Record<string, { zOrder: string[] }>; rootViewId: string; schemaVersion: number };
    raw.views[raw.rootViewId].zOrder.push('ghost'); // a damaged file
    api.load.mockResolvedValue(raw);
    await openProjectById('p1');
    expect(lastMessage()?.[1]).toMatch(/^Opened "Saved one" \(1 problem in the file was repaired\)$/);
  });

  it('reports a file that cannot be used and leaves the open project alone', async () => {
    addNodeTo('Mine');
    useProjectStore.getState().markSaved();
    api.load.mockResolvedValue({ schemaVersion: 999 }); // saved by a newer editor
    expect(await openProjectById('p1')).toBe(false);
    expect(lastMessage()?.[0]).toBe('error');
    expect(lastMessage()?.[1]).toMatch(/^Could not open the project: This project was saved by a newer version of the editor/);
    expect(nodeNames()).toEqual(['Mine']);
    expect(useProjectStore.getState().dirty).toBe(false);
  });

  it('reports a server failure and keeps the picker open', async () => {
    api.load.mockRejectedValue(new Error('Project not found'));
    useDialogStore.getState().open({ kind: 'openProject', projects: [] });
    expect(await openProjectById('gone')).toBe(false);
    expect(lastMessage()).toEqual(['error', 'Could not open the project: Project not found']);
    expect(useDialogStore.getState().dialog).not.toBeNull();
  });

  it('leaves view mode', async () => {
    switchMode('view');
    api.load.mockResolvedValue(saved());
    await openProjectById('p1');
    expect(useUiStore.getState().mode).toBe('edit');
  });
});

describe('openLatestProject (startup)', () => {
  const summary = (id: string, updatedAt: string): ProjectSummary => ({ id, name: id, updatedAt });
  const file = (name: string) => JSON.parse(serializeProject(createEmptyProject(name))) as unknown;

  it('opens the project saved last, whatever order the server lists them in, and says nothing', async () => {
    api.list.mockResolvedValue([summary('old', '2026-01-01T00:00:00Z'), summary('new', '2026-03-01T00:00:00Z'), summary('mid', '2026-02-01T00:00:00Z')]);
    api.load.mockResolvedValue(file('Newest'));
    expect(await openLatestProject()).toBe(true);
    expect(api.load).toHaveBeenCalledTimes(1);
    expect(api.load).toHaveBeenCalledWith('new');
    expect(realProject().name).toBe('Newest');
    expect(useProjectStore.getState().dirty).toBe(false);
    expect(messages()).toEqual([]);
    expect(useNavigationStore.getState().path.map((s) => s.viewId)).toEqual([realProject().rootViewId]);
  });

  it('compares dates, not text, and counts a date that cannot be read as the oldest', async () => {
    api.list.mockResolvedValue([summary('bad', 'not a date'), summary('a', '2026-01-01T10:00:00+02:00'), summary('b', '2026-01-01T09:00:00Z')]);
    api.load.mockResolvedValue(file('X'));
    await openLatestProject();
    expect(api.load).toHaveBeenCalledWith('b'); // 09:00Z is later than 08:00Z (10:00+02:00)
  });

  it('on equal dates keeps the first one listed', async () => {
    api.list.mockResolvedValue([summary('first', '2026-01-01T00:00:00Z'), summary('second', '2026-01-01T00:00:00Z')]);
    api.load.mockResolvedValue(file('X'));
    await openLatestProject();
    expect(api.load).toHaveBeenCalledWith('first');
  });

  it('with only unreadable dates still opens something', async () => {
    api.list.mockResolvedValue([summary('x', 'nope'), summary('y', 'nada')]);
    api.load.mockResolvedValue(file('X'));
    expect(await openLatestProject()).toBe(true);
    expect(api.load).toHaveBeenCalledWith('x');
  });

  it('does nothing, quietly, when nothing has been saved yet', async () => {
    api.list.mockResolvedValue([]);
    const open = realProject();
    expect(await openLatestProject()).toBe(false);
    expect(realProject()).toBe(open);
    expect(api.load).not.toHaveBeenCalled();
    expect(messages()).toEqual([]);
  });

  it('mentions repairs, since the person may want to know', async () => {
    const raw = file('Damaged') as { views: Record<string, { zOrder: string[] }>; rootViewId: string };
    raw.views[raw.rootViewId].zOrder.push('ghost');
    api.list.mockResolvedValue([summary('p', '2026-01-01T00:00:00Z')]);
    api.load.mockResolvedValue(raw);
    await openLatestProject();
    expect(lastMessage()).toEqual(['success', 'Opened "Damaged" (1 problem in the file was repaired)']);
  });

  it('tells the person when the server cannot be reached, and leaves the empty project', async () => {
    api.list.mockRejectedValue(new Error('Failed to fetch'));
    const open = realProject();
    expect(await openLatestProject()).toBe(false);
    expect(realProject()).toBe(open);
    expect(lastMessage()).toEqual(['error', 'Could not open your last project: Failed to fetch (starting with an empty project)']);
  });

  it('tells the person when the file cannot be used', async () => {
    api.list.mockResolvedValue([summary('p', '2026-01-01T00:00:00Z')]);
    api.load.mockResolvedValue({ schemaVersion: 999 });
    expect(await openLatestProject()).toBe(false);
    expect(lastMessage()?.[0]).toBe('error');
    expect(lastMessage()?.[1]).toMatch(/^Could not open your last project: This project was saved by a newer version/);
  });

  it('leaves what the person started meanwhile alone, in silence', async () => {
    let finish: (value: unknown) => void = () => undefined;
    api.list.mockResolvedValue([summary('p', '2026-01-01T00:00:00Z')]);
    api.load.mockReturnValue(new Promise((resolve) => (finish = resolve)));
    const opening = openLatestProject();
    await vi.waitFor(() => expect(api.load).toHaveBeenCalled());
    addNodeTo('Typed meanwhile');
    finish(file('Late'));
    expect(await opening).toBe(false);
    expect(nodeNames()).toEqual(['Typed meanwhile']);
    expect(messages()).toEqual([]);
  });

  it('also notices a change made while the list was still loading', async () => {
    let finish: (value: ProjectSummary[]) => void = () => undefined;
    api.list.mockReturnValue(new Promise((resolve) => (finish = resolve)));
    const opening = openLatestProject();
    addNodeTo('Typed meanwhile');
    finish([summary('p', '2026-01-01T00:00:00Z')]);
    expect(await opening).toBe(false);
    expect(api.load).not.toHaveBeenCalled();
  });

  it('does nothing once aborted (the app was closed or restarted), also without complaining about errors', async () => {
    const controller = new AbortController();
    let finish: (value: unknown) => void = () => undefined;
    api.list.mockResolvedValue([summary('p', '2026-01-01T00:00:00Z')]);
    api.load.mockReturnValue(new Promise((resolve) => (finish = resolve)));
    const opening = openLatestProject({ signal: controller.signal });
    await vi.waitFor(() => expect(api.load).toHaveBeenCalled());
    controller.abort();
    finish(file('Late'));
    expect(await opening).toBe(false);
    expect(realProject().name).not.toBe('Late');

    api.list.mockRejectedValue(new Error('down'));
    expect(await openLatestProject({ signal: controller.signal })).toBe(false);
    expect(messages()).toEqual([]);
  });
});

describe('importProject', () => {
  const imported = (name = 'Imported') => ({ project: createEmptyProject(name), issues: [], migratedFrom: null });

  it('does nothing when the file picker is cancelled', async () => {
    vi.mocked(importProjectFile).mockResolvedValue(null);
    addNodeTo('Mine');
    await importProject();
    expect(nodeNames()).toEqual(['Mine']);
    expect(confirm).not.toHaveBeenCalled();
    expect(messages()).toEqual([]);
  });

  it('opens the file as a NEW project (fresh id) that counts as unsaved', async () => {
    const result = imported();
    vi.mocked(importProjectFile).mockResolvedValue(result);
    await importProject();
    expect(realProject().name).toBe('Imported');
    expect(realProject().id).not.toBe(result.project.id);
    expect(realProject().id).toMatch(/^proj_[0-9a-f]{12}$/);
    expect(useProjectStore.getState().dirty).toBe(true);
    expect(lastMessage()).toEqual(['success', 'Opened "Imported"']);
  });

  it('asks first when there are unsaved changes (after the file was picked), and keeps the project on "no"', async () => {
    vi.mocked(importProjectFile).mockResolvedValue(imported());
    addNodeTo('Mine');
    confirm.mockReturnValue(false);
    await importProject();
    expect(nodeNames()).toEqual(['Mine']);
  });

  it('reports repairs and upgrades', async () => {
    vi.mocked(importProjectFile).mockResolvedValue({
      project: createEmptyProject('Old'),
      issues: [
        { path: 'a', message: 'x' },
        { path: 'b', message: 'y' },
      ] as never,
      migratedFrom: 1,
    });
    await importProject();
    expect(lastMessage()).toEqual(['success', 'Opened "Old" (upgraded from file version 1; 2 problems in the file were repaired)']);
  });

  it('reports a file that cannot be used and keeps the project', async () => {
    vi.mocked(importProjectFile).mockRejectedValue(new ProjectFileError('This is not a hypergraph file.'));
    addNodeTo('Mine');
    await importProject();
    expect(lastMessage()).toEqual(['error', 'Could not import the file: This is not a hypergraph file.']);
    expect(nodeNames()).toEqual(['Mine']);
  });
});

describe('exportProject', () => {
  it('downloads the open project (never the sandbox)', async () => {
    addNodeTo('A');
    switchMode('view');
    addNodeTo('Temporary');
    await exportProject();
    expect(exportProjectFile).toHaveBeenCalledWith(realProject());
  });

  it('reports a failure', async () => {
    vi.mocked(exportProjectFile).mockRejectedValue(new ProjectFileError('Cannot be written'));
    await exportProject();
    expect(lastMessage()).toEqual(['error', 'Could not export the project: Cannot be written']);
  });
});

describe('deleteSelection', () => {
  it('does nothing without a selection (no undo step)', () => {
    addNodeTo('A');
    const before = undoLabel();
    deleteSelection();
    expect(undoLabel()).toBe(before);
  });

  it('deletes the selected nodes with their edges as one undo step, and clears the selection', () => {
    const a = addNodeTo('A');
    const b = addNodeTo('B');
    const c = addNodeTo('C');
    addEdgeTo(a, b);
    addEdgeTo(b, c);
    select(nodeRef(b));
    deleteSelection();
    expect(nodeNames()).toEqual(['A', 'C']);
    expect(Object.keys(getActiveProject().views[rootId()].edges)).toEqual([]);
    expect(undoLabel()).toBe('Delete 1 object');
    expect(useSelectionStore.getState().nodeIds).toEqual([]);
    expect(messages()).toEqual([]); // nothing was refused, so nothing to say
    undo();
    expect(nodeNames().sort()).toEqual(['A', 'B', 'C']); // drawing order lives in zOrder, not in key order
    expect(Object.keys(getActiveProject().views[rootId()].edges)).toHaveLength(2);
    expect(getActiveProject().views[rootId()].zOrder).toHaveLength(5);
  });

  it('deletes selected edges and counts every selected object in the step name', () => {
    const a = addNodeTo('A');
    const b = addNodeTo('B');
    const e = addEdgeTo(a, b);
    select(nodeRef(a), edgeRef(e));
    deleteSelection();
    expect(undoLabel()).toBe('Delete 2 objects');
    expect(nodeNames()).toEqual(['B']);
  });

  it('deletes a selected edge on its own and leaves its nodes', () => {
    const a = addNodeTo('A');
    const b = addNodeTo('B');
    const e = addEdgeTo(a, b);
    select(edgeRef(e));
    deleteSelection();
    expect(Object.keys(getActiveProject().views[rootId()].edges)).toEqual([]);
    expect(nodeNames()).toEqual(['A', 'B']);
    expect(undoLabel()).toBe('Delete 1 object');
    expect(useSelectionStore.getState().edgeIds).toEqual([]);
  });

  it('says "they are" when several objects had to stay', () => {
    const a = addNodeTo('A');
    const b = addNodeTo('B');
    for (const node of [a, b]) mutateActive('Lock', (draft) => updateNode(draft, rootId(), node.id, { locked: true }));
    select(nodeRef(a), nodeRef(b));
    deleteSelection();
    expect(lastMessage()).toEqual(['info', '2 objects could not be deleted: they are locked or automatic portal nodes.']);
    expect(useSelectionStore.getState().nodeIds).toEqual([a.id, b.id]);
  });

  it('keeps locked objects, keeps them selected and says why', () => {
    const a = addNodeTo('A');
    const b = addNodeTo('B');
    mutateActive('Lock', (draft) => updateNode(draft, rootId(), a.id, { locked: true }));
    select(nodeRef(a), nodeRef(b));
    deleteSelection();
    expect(nodeNames()).toEqual(['A']);
    expect(useSelectionStore.getState().nodeIds).toEqual([a.id]);
    expect(lastMessage()).toEqual(['info', '1 object could not be deleted: it is locked or automatic portal nodes.']);
  });

  it('a selection of only protected objects changes nothing and is not an unsaved change', () => {
    const a = addNodeTo('A');
    mutateActive('Lock', (draft) => updateNode(draft, rootId(), a.id, { locked: true }));
    useProjectStore.getState().markSaved();
    select(nodeRef(a));
    deleteSelection();
    expect(nodeNames()).toEqual(['A']);
    expect(useProjectStore.getState().dirty).toBe(false);
  });

  it('deletes inside the subgraph the person is viewing', () => {
    const owner = addNodeTo('Owner');
    const inner = addSubgraphTo(nodeRef(owner));
    const inside = addNodeTo('Inside', 0, 0, inner);
    enterSubgraphNow(nodeRef(owner));
    select(nodeRef(inside));
    deleteSelection();
    expect(Object.values(getActiveProject().views[inner].nodes).filter((n) => !n.portal)).toEqual([]);
    expect(nodeNames()).toEqual(['Owner']);
  });
});

describe('duplicateSelection', () => {
  it('copies the selected nodes and the connections between them, selects the copies, in one undo step', () => {
    const a = addNodeTo('A', 0, 0);
    const b = addNodeTo('B', 100, 0);
    addEdgeTo(a, b, 'ab');
    select(nodeRef(a), nodeRef(b));
    duplicateSelection();
    expect(nodeNames()).toEqual(['A', 'B', 'A', 'B']);
    const view = getActiveProject().views[rootId()];
    expect(Object.values(view.edges).map((e) => e.name)).toEqual(['ab', 'ab']);
    expect(Object.values(view.nodes)[2].position).toEqual({ x: 24, y: 24 });
    expect(undoLabel()).toBe('Duplicate 3 objects');
    expect(messages()).toEqual([]);
    const { nodeIds, edgeIds } = useSelectionStore.getState();
    expect(nodeIds).toEqual(Object.keys(view.nodes).slice(2));
    expect(edgeIds).toEqual(Object.keys(view.edges).slice(1));
    undo();
    expect(nodeNames()).toEqual(['A', 'B']);
  });

  it('does nothing without a selection', () => {
    addNodeTo('A');
    const before = undoLabel();
    duplicateSelection();
    expect(undoLabel()).toBe(before);
    expect(messages()).toEqual([]);
  });

  it('explains that an edge cannot be copied without its nodes', () => {
    const a = addNodeTo('A');
    const b = addNodeTo('B');
    const e = addEdgeTo(a, b);
    select(edgeRef(e));
    const before = undoLabel();
    duplicateSelection();
    expect(undoLabel()).toBe(before);
    expect(lastMessage()).toEqual(['info', 'Select at least one node to duplicate (an edge needs both of its nodes).']);
  });

  it('says that subgraphs are not copied', () => {
    const owner = addNodeTo('Owner');
    addSubgraphTo(nodeRef(owner));
    select(nodeRef(owner));
    duplicateSelection();
    expect(nodeNames()).toEqual(['Owner', 'Owner']);
    expect(lastMessage()).toEqual(['info', 'Subgraphs are not copied: the copies start without one.']);
  });
});

describe('selectAll', () => {
  it('selects every node and edge of the visible view', () => {
    const a = addNodeTo('A');
    const b = addNodeTo('B');
    const e = addEdgeTo(a, b);
    selectAll();
    expect(useSelectionStore.getState().nodeIds).toEqual([a.id, b.id]);
    expect(useSelectionStore.getState().edgeIds).toEqual([e.id]);
  });

  it('only looks at the visible view', () => {
    const owner = addNodeTo('Owner');
    const inner = addSubgraphTo(nodeRef(owner));
    const inside = addNodeTo('Inside', 0, 0, inner);
    enterSubgraphNow(nodeRef(owner));
    selectAll();
    expect(useSelectionStore.getState().nodeIds).toContain(inside.id);
    expect(useSelectionStore.getState().nodeIds).not.toContain(owner.id);
  });
});

describe('zoomToFit / resetCamera', () => {
  it('centers the content in the canvas, at a zoom that leaves the padding free', () => {
    addNodeTo('A', 0, 0);
    addNodeTo('B', 1000, 500);
    useViewportStore.getState().setCanvasSize({ w: 1000, h: 800 });
    zoomToFit();
    const project = getActiveProject();
    const bounds = getViewBounds(project.views[rootId()], createStyleResolver(project));
    if (!bounds) throw new Error('the view has content');
    expect(bounds.w).toBeGreaterThan(1064); // two 64-wide nodes 1000 apart, plus their outlines
    const camera = useViewportStore.getState().get(rootId());
    expect(camera.zoom).toBeCloseTo(Math.min((1000 - 2 * ZOOM_FIT_PADDING) / bounds.w, (800 - 2 * ZOOM_FIT_PADDING) / bounds.h), 9);
    // On screen the content is centered and touches the padding on its tighter side.
    const left = bounds.x * camera.zoom + camera.x;
    const right = (bounds.x + bounds.w) * camera.zoom + camera.x;
    const top = bounds.y * camera.zoom + camera.y;
    const bottom = (bounds.y + bounds.h) * camera.zoom + camera.y;
    expect(left + right).toBeCloseTo(1000, 6);
    expect(top + bottom).toBeCloseTo(800, 6);
    expect(left).toBeCloseTo(ZOOM_FIT_PADDING, 6);
    expect(top).toBeGreaterThan(ZOOM_FIT_PADDING);
    expect(ZOOM_FIT_PADDING).toBe(48);
  });

  it('stays within the project zoom limits: a lone small node is not blown up, a huge spread is not shrunk to nothing', () => {
    const { min, max } = getActiveProject().settings.zoomLimits;
    useViewportStore.getState().setCanvasSize({ w: 2000, h: 2000 }); // a 66-wide box would fit at about 29x
    addNodeTo('A', 10, 10);
    zoomToFit();
    expect(useViewportStore.getState().get(rootId()).zoom).toBe(max);
    addNodeTo('Far', 1_000_000, 0);
    zoomToFit();
    expect(useViewportStore.getState().get(rootId()).zoom).toBe(min);
  });

  it('returns an empty view to its starting camera', () => {
    useViewportStore.getState().set(rootId(), { x: 500, y: 500, zoom: 4 });
    zoomToFit();
    expect(useViewportStore.getState().get(rootId())).toEqual(getActiveProject().views[rootId()].initialViewport);
  });

  it('ignores hidden objects, like the renderer does', () => {
    addNodeTo('Visible', 0, 0);
    const far = addNodeTo('Far', 50000, 0);
    mutateActive('Hide', (draft) => updateNode(draft, rootId(), far.id, { hidden: true }));
    zoomToFit();
    expect(useViewportStore.getState().get(rootId()).zoom).toBeGreaterThan(1);
  });

  it('works on the visible subgraph, and leaves other views alone', () => {
    const owner = addNodeTo('Owner');
    const inner = addSubgraphTo(nodeRef(owner));
    addNodeTo('Inside', 300, 300, inner);
    enterSubgraphNow(nodeRef(owner));
    zoomToFit();
    expect(useViewportStore.getState().viewports[inner]).toBeDefined();
    expect(useViewportStore.getState().viewports[rootId()]).toBeUndefined();
  });

  it('resetCamera goes back to the view start, however far the person moved', () => {
    useViewportStore.getState().set(rootId(), { x: 123, y: 456, zoom: 2.5 });
    resetCamera();
    expect(useViewportStore.getState().get(rootId())).toEqual(getActiveProject().views[rootId()].initialViewport);
    resetCamera();
    expect(useViewportStore.getState().viewports[rootId()]).not.toBe(getActiveProject().views[rootId()].initialViewport); // a copy
  });
});

describe('enterSelectedSubgraph / exitSubgraph', () => {
  it('enters the subgraph of the single selected object, and exitSubgraph comes back', () => {
    const owner = addNodeTo('Owner');
    const inner = addSubgraphTo(nodeRef(owner));
    select(nodeRef(owner));
    enterSelectedSubgraph();
    expect(useNavigationStore.getState().path.map((s) => s.viewId)).toEqual([rootId(), inner]);
    exitSubgraph();
    expect(useNavigationStore.getState().path.map((s) => s.viewId)).toEqual([rootId()]);
  });

  it('works for an edge that owns a subgraph', () => {
    const a = addNodeTo('A');
    const b = addNodeTo('B');
    const e = addEdgeTo(a, b);
    const inner = addSubgraphTo(edgeRef(e));
    select(edgeRef(e));
    enterSelectedSubgraph();
    expect(useNavigationStore.getState().path.at(-1)?.viewId).toBe(inner);
  });

  it('with nothing or several things selected, uses the object under the pointer', () => {
    const owner = addNodeTo('Owner');
    const other = addNodeTo('Other');
    const inner = addSubgraphTo(nodeRef(owner));
    useInteractionStore.getState().setHover({ kind: 'node', id: owner.id });
    enterSelectedSubgraph();
    expect(useNavigationStore.getState().path.at(-1)?.viewId).toBe(inner);
    exitSubgraph();
    select(nodeRef(owner), nodeRef(other));
    enterSelectedSubgraph();
    expect(useNavigationStore.getState().path.at(-1)?.viewId).toBe(inner);
  });

  it('works for an edge under the pointer too', () => {
    const a = addNodeTo('A');
    const b = addNodeTo('B');
    const e = addEdgeTo(a, b);
    const inner = addSubgraphTo(edgeRef(e));
    useInteractionStore.getState().setHover({ kind: 'edge', id: e.id });
    enterSelectedSubgraph();
    expect(useNavigationStore.getState().path.at(-1)?.viewId).toBe(inner);
  });

  it('prefers the single selected object over the one under the pointer', () => {
    const owner = addNodeTo('Owner');
    const plain = addNodeTo('Plain');
    addSubgraphTo(nodeRef(owner));
    select(nodeRef(plain));
    useInteractionStore.getState().setHover({ kind: 'node', id: owner.id });
    enterSelectedSubgraph();
    expect(useNavigationStore.getState().path.length).toBeLessThanOrEqual(1);
    expect(lastMessage()).toEqual(['info', '"Plain" has no subgraph. Add one from its settings.']);
  });

  it('does nothing when there is no target, the pointer is over a button, or the object is gone', () => {
    addNodeTo('A');
    enterSelectedSubgraph();
    useInteractionStore.getState().setHover({ kind: 'button', ownerKind: 'node', ownerId: 'x', buttonId: 'b' });
    enterSelectedSubgraph();
    select({ kind: 'node', id: 'ghost' });
    enterSelectedSubgraph();
    expect(messages()).toEqual([]);
    expect(useNavigationStore.getState().path.length).toBeLessThanOrEqual(1);
  });

  it('exitSubgraph at the root does nothing', () => {
    exitSubgraph();
    expect(useNavigationStore.getState().path.length).toBeLessThanOrEqual(1);
  });
});

describe('cancelOrExit (Escape)', () => {
  const route = () => useNavigationStore.getState().path.map((s) => s.viewId);

  it('closes an open dialog first, and nothing else', () => {
    const a = addNodeTo('A');
    select(nodeRef(a));
    useInteractionStore.getState().setMarquee({ x: 0, y: 0, w: 5, h: 5 });
    useDialogStore.getState().open({ kind: 'openProject', projects: [] });
    cancelOrExit();
    expect(useDialogStore.getState().dialog).toBeNull();
    expect(useInteractionStore.getState().marquee).not.toBeNull();
    expect(useSelectionStore.getState().nodeIds).toEqual([a.id]);
  });

  it('then drops an edge being drawn or a marquee, keeping the selection', () => {
    const a = addNodeTo('A');
    select(nodeRef(a));
    useInteractionStore.getState().setEdgeDraft({ tail: a.id, cursor: { x: 1, y: 1 } });
    cancelOrExit();
    expect(useInteractionStore.getState().edgeDraft).toBeNull();
    expect(useSelectionStore.getState().nodeIds).toEqual([a.id]);

    useInteractionStore.getState().setMarquee({ x: 0, y: 0, w: 5, h: 5 });
    cancelOrExit();
    expect(useInteractionStore.getState().marquee).toBeNull();
    expect(useSelectionStore.getState().nodeIds).toEqual([a.id]);
  });

  it('then clears the selection, but stays in the subgraph', () => {
    const owner = addNodeTo('Owner');
    const inner = addSubgraphTo(nodeRef(owner));
    const inside = addNodeTo('Inside', 0, 0, inner);
    enterSubgraphNow(nodeRef(owner));
    select(nodeRef(inside));
    cancelOrExit();
    expect(useSelectionStore.getState().nodeIds).toEqual([]);
    expect(route()).toEqual([rootId(), inner]);
  });

  it('finally goes up one level, and does nothing at the root', () => {
    const owner = addNodeTo('Owner');
    addSubgraphTo(nodeRef(owner));
    enterSubgraphNow(nodeRef(owner));
    cancelOrExit();
    expect(route()).toEqual([rootId()]);
    cancelOrExit();
    expect(route()).toEqual([rootId()]);
  });

  it('a selected edge counts as a selection too', () => {
    const a = addNodeTo('A');
    const b = addNodeTo('B');
    const e = addEdgeTo(a, b);
    select(edgeRef(e));
    cancelOrExit();
    expect(useSelectionStore.getState().edgeIds).toEqual([]);
  });
});

describe('insertPreset', () => {
  it('adds the preset centered on the visible plane as one undo step and selects it', () => {
    insertPreset('array', { length: 3 });
    const nodes = Object.values(getActiveProject().views[rootId()].nodes);
    expect(nodes.map((n) => n.name)).toEqual(['[0]', '[1]', '[2]']);
    expect(nodes.map((n) => n.position)).toEqual([{ x: 336, y: 300 }, { x: 400, y: 300 }, { x: 464, y: 300 }]); // the middle node sits at the canvas center (400, 300)
    expect(undoLabel()).toBe('Add Array preset');
    expect(useSelectionStore.getState().nodeIds).toEqual(nodes.map((n) => n.id));
    undo();
    expect(nodeNames()).toEqual([]);
  });

  it('selects the edges it created too', () => {
    insertPreset('list', { length: 3 });
    expect(useSelectionStore.getState().nodeIds).toHaveLength(3);
    expect(useSelectionStore.getState().edgeIds).toHaveLength(2);
  });

  it('follows the camera: the middle of what the person sees', () => {
    useViewportStore.getState().setCanvasSize({ w: 1000, h: 600 });
    useViewportStore.getState().set(rootId(), { x: -2000, y: 100, zoom: 2 }); // world x from 1000 to 1500, y from -50 to 250
    insertPreset('array', { length: 1 });
    expect(Object.values(getActiveProject().views[rootId()].nodes)[0].position).toEqual({ x: 1250, y: 100 });
  });

  it('uses the view start camera when the person has not moved yet', () => {
    mutateActive('Camera', (draft) => void (draft.views[draft.rootViewId].initialViewport = { x: -400, y: -300, zoom: 1 }));
    insertPreset('array', { length: 1 });
    expect(Object.values(getActiveProject().views[rootId()].nodes)[0].position).toEqual({ x: 800, y: 600 });
  });

  it('snaps the default origin to the grid when snapping is on', () => {
    useUiStore.setState({ snapToGrid: true });
    useViewportStore.getState().set(rootId(), { x: -13, y: -17, zoom: 1 }); // visible center (413, 317)
    insertPreset('array', { length: 1 });
    const { gridSize } = getActiveProject().settings;
    const { x, y } = Object.values(getActiveProject().views[rootId()].nodes)[0].position;
    expect(x % gridSize).toBe(0);
    expect(y % gridSize).toBe(0);
    expect(Math.abs(x - 413)).toBeLessThanOrEqual(gridSize / 2);
  });

  it('puts it exactly where it is told to', () => {
    useUiStore.setState({ snapToGrid: true });
    insertPreset('array', { length: 1 }, { x: 11, y: 13 });
    expect(Object.values(getActiveProject().views[rootId()].nodes)[0].position).toEqual({ x: 11, y: 13 });
  });

  it('adds to the subgraph the person is in', () => {
    const owner = addNodeTo('Owner');
    const inner = addSubgraphTo(nodeRef(owner));
    enterSubgraphNow(nodeRef(owner));
    insertPreset('array', { length: 2 }, { x: 0, y: 0 });
    expect(Object.values(getActiveProject().views[inner].nodes).filter((n) => !n.portal)).toHaveLength(2);
    expect(nodeNames()).toEqual(['Owner']);
  });

  it('inserts into the sandbox in view mode and leaves the saved project alone', () => {
    switchMode('view');
    insertPreset('array', { length: 2 }, { x: 0, y: 0 });
    expect(nodeNames()).toEqual(['[0]', '[1]']);
    expect(Object.keys(realProject().views[rootId()].nodes)).toHaveLength(0);
  });

  it('throws the preset error and changes nothing for an unusable configuration', () => {
    const a = addNodeTo('A');
    const before = undoLabel();
    select(nodeRef(a));
    expect(() => insertPreset('neuralNetwork', { layers: 'x' })).toThrow(PresetConfigError);
    expect(() => insertPreset('hexagon', {})).toThrow('There is no preset called "hexagon".');
    expect(undoLabel()).toBe(before);
    expect(nodeNames()).toEqual(['A']);
    expect(useSelectionStore.getState().nodeIds).toHaveLength(1); // the selection was not touched either
  });
});

describe('the animation engine is not left running by a project change', () => {
  it('opening another project stops everything that was playing', async () => {
    const a = addNodeTo('A');
    animationEngine.play(a.id, 'x', 0);
    expect(animationEngine.isAnimating()).toBe(true);
    useProjectStore.getState().markSaved();
    api.load.mockResolvedValue(JSON.parse(serializeProject(createEmptyProject('Other'))));
    await openProjectById('p');
    expect(animationEngine.isAnimating()).toBe(false);
  });
});
