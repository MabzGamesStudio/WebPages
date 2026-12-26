import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ProjectSummary } from '../types';
import { projectsApi } from '../api/client';
import { createEmptyProject } from '../core/model/factories';
import { serializeProject } from '../core/io/serialize';
import { createUserEvent } from '../core/triggers/triggerEvents';
import { useConsoleStore } from '../store/consoleStore';
import { dispatchTrigger } from '../store/engines';
import { switchMode } from '../store/modeController';
import { useNavigationStore } from '../store/navigationStore';
import { useNotificationStore } from '../store/notificationStore';
import { useProjectStore } from '../store/projectStore';
import { addNodeTo, addScriptTrigger, nodeRef, realProject, resetStores } from '../store/testing/storeHarness';
import { saveProject, undo } from './actions';
import { AUTOSAVE_DELAY_MS, AUTOSAVE_RETRY_MS, bootstrapApp, guardUnsavedChanges, startAutosave } from './bootstrap';

vi.mock('../api/client', () => ({ projectsApi: { list: vi.fn(), load: vi.fn(), save: vi.fn(), remove: vi.fn() } }));

const api = vi.mocked(projectsApi);
const stops: Array<() => void> = [];
const track = (stop: () => void): (() => void) => {
  stops.push(stop);
  return stop;
};

beforeEach(() => {
  vi.useFakeTimers();
  vi.resetAllMocks();
  api.save.mockResolvedValue({ ok: true });
  api.list.mockResolvedValue([]);
  resetStores();
});
afterEach(() => {
  for (const stop of stops.splice(0)) stop();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

const messages = () => useNotificationStore.getState().notifications.map((n) => [n.kind, n.text]);
const advance = (ms: number) => vi.advanceTimersByTimeAsync(ms);
const savedNodeCounts = () => api.save.mock.calls.map(([p]) => Object.keys(p.views[p.rootViewId].nodes).length);

describe('constants', () => {
  it('waits two seconds after the last edit and retries every fifteen', () => {
    expect(AUTOSAVE_DELAY_MS).toBe(2000);
    expect(AUTOSAVE_RETRY_MS).toBe(15000);
  });
});

describe('startAutosave', () => {
  it('does nothing while nothing is unsaved', async () => {
    track(startAutosave());
    await advance(60_000);
    expect(api.save).not.toHaveBeenCalled();
  });

  it('saves once, quietly, a moment after an edit', async () => {
    track(startAutosave());
    addNodeTo('A');
    await advance(AUTOSAVE_DELAY_MS - 1);
    expect(api.save).not.toHaveBeenCalled();
    await advance(1);
    expect(savedNodeCounts()).toEqual([1]);
    expect(useProjectStore.getState().dirty).toBe(false);
    expect(messages()).toEqual([]);
    await advance(60_000);
    expect(api.save).toHaveBeenCalledTimes(1); // clean again: nothing more to save
  });

  it('waits for a quiet moment: every edit restarts the wait, and one save covers them all', async () => {
    track(startAutosave());
    addNodeTo('A');
    await advance(1500);
    addNodeTo('B');
    await advance(1500);
    expect(api.save).not.toHaveBeenCalled();
    await advance(500);
    expect(savedNodeCounts()).toEqual([2]);
  });

  it('uses the delays it is given', async () => {
    track(startAutosave({ delayMs: 100, retryMs: 300 }));
    addNodeTo('A');
    await advance(99);
    expect(api.save).not.toHaveBeenCalled();
    await advance(1);
    expect(api.save).toHaveBeenCalledTimes(1);
  });

  it('undo and redo are changes too', async () => {
    addNodeTo('A');
    await saveProject({ quiet: true });
    api.save.mockClear();
    track(startAutosave());
    undo();
    await advance(AUTOSAVE_DELAY_MS);
    expect(savedNodeCounts()).toEqual([0]);
  });

  it('a save by hand makes the waiting one unnecessary', async () => {
    track(startAutosave());
    addNodeTo('A');
    await advance(1000);
    await saveProject({ quiet: true });
    await advance(60_000);
    expect(api.save).toHaveBeenCalledTimes(1);
  });

  it('opening another project cancels the wait', async () => {
    track(startAutosave());
    addNodeTo('A');
    useProjectStore.getState().loadProject(createEmptyProject('Other'));
    await advance(60_000);
    expect(api.save).not.toHaveBeenCalled();
  });

  it('starts the wait at once when the project is already unsaved', async () => {
    addNodeTo('A');
    track(startAutosave());
    await advance(AUTOSAVE_DELAY_MS);
    expect(api.save).toHaveBeenCalledTimes(1);
  });

  it('a project that is flagged unsaved without a change (an import) is saved too', async () => {
    track(startAutosave());
    useProjectStore.getState().loadProject(createEmptyProject('Imported'));
    useProjectStore.getState().markDirty();
    await advance(AUTOSAVE_DELAY_MS);
    expect(api.save).toHaveBeenCalledTimes(1);
    expect(api.save.mock.calls[0][0].name).toBe('Imported');
  });

  it('never saves what only changed in view mode', async () => {
    track(startAutosave());
    switchMode('view');
    addNodeTo('Temporary');
    await advance(60_000);
    expect(api.save).not.toHaveBeenCalled();
    switchMode('edit');
    await advance(60_000);
    expect(api.save).not.toHaveBeenCalled();
  });

  it('an edit made while the request runs is saved by the next round', async () => {
    track(startAutosave());
    addNodeTo('A');
    let finish: () => void = () => undefined;
    api.save.mockReturnValueOnce(new Promise((resolve) => (finish = () => resolve({ ok: true }))));
    await advance(AUTOSAVE_DELAY_MS);
    addNodeTo('B');
    finish();
    await advance(AUTOSAVE_DELAY_MS);
    expect(savedNodeCounts()).toEqual([1, 2]);
    expect(useProjectStore.getState().dirty).toBe(false);
  });

  describe('when saving fails', () => {
    it('tells the person once, keeps the project unsaved and retries on a slower clock', async () => {
      track(startAutosave());
      api.save.mockRejectedValue(new Error('offline'));
      addNodeTo('A');
      await advance(AUTOSAVE_DELAY_MS);
      expect(messages()).toEqual([['error', 'Could not save: offline (autosave will try again)']]);
      expect(useProjectStore.getState().dirty).toBe(true);

      await advance(AUTOSAVE_RETRY_MS - 1);
      expect(api.save).toHaveBeenCalledTimes(1);
      await advance(1);
      expect(api.save).toHaveBeenCalledTimes(2);
      await advance(AUTOSAVE_RETRY_MS);
      expect(api.save).toHaveBeenCalledTimes(3);
      expect(messages()).toHaveLength(1); // not one message per retry
    });

    it('says so when saving works again, and then stays quiet', async () => {
      track(startAutosave());
      api.save.mockRejectedValueOnce(new Error('offline'));
      addNodeTo('A');
      await advance(AUTOSAVE_DELAY_MS);
      await advance(AUTOSAVE_RETRY_MS);
      expect(messages()).toEqual([
        ['error', 'Could not save: offline (autosave will try again)'],
        ['success', 'Saved. Autosave is working again.'],
      ]);
      expect(useProjectStore.getState().dirty).toBe(false);
      addNodeTo('B');
      await advance(AUTOSAVE_DELAY_MS);
      expect(messages()).toHaveLength(2);
    });

    it('a later failure after recovering is reported again', async () => {
      track(startAutosave());
      api.save.mockRejectedValueOnce(new Error('first')).mockResolvedValueOnce({ ok: true }).mockRejectedValueOnce(new Error('second'));
      addNodeTo('A');
      await advance(AUTOSAVE_DELAY_MS + AUTOSAVE_RETRY_MS);
      addNodeTo('B');
      await advance(AUTOSAVE_DELAY_MS);
      expect(messages().map(([, text]) => text)).toEqual([
        'Could not save: first (autosave will try again)',
        'Saved. Autosave is working again.',
        'Could not save: second (autosave will try again)',
      ]);
    });

    it('an edit brings the next attempt forward from the slow retry clock', async () => {
      track(startAutosave());
      api.save.mockRejectedValueOnce(new Error('offline'));
      addNodeTo('A');
      await advance(AUTOSAVE_DELAY_MS);
      await advance(5000);
      addNodeTo('B');
      await advance(AUTOSAVE_DELAY_MS);
      expect(savedNodeCounts()).toEqual([1, 2]);
    });

    it('an edit made while the failing request was running is tried again after the short wait, not the slow one', async () => {
      track(startAutosave());
      let fail: () => void = () => undefined;
      api.save.mockReturnValueOnce(new Promise((_, reject) => (fail = () => reject(new Error('offline')))));
      addNodeTo('A');
      await advance(AUTOSAVE_DELAY_MS); // the request is running
      addNodeTo('B');
      fail();
      await advance(AUTOSAVE_DELAY_MS);
      expect(savedNodeCounts()).toEqual([1, 2]);
      expect(useProjectStore.getState().dirty).toBe(false);
    });

    it('stops retrying once a save by hand has worked', async () => {
      track(startAutosave());
      api.save.mockRejectedValueOnce(new Error('offline'));
      addNodeTo('A');
      await advance(AUTOSAVE_DELAY_MS);
      await saveProject({ quiet: true });
      await advance(AUTOSAVE_RETRY_MS * 3);
      expect(api.save).toHaveBeenCalledTimes(2);
    });

    it('keeps the wording of a project the file format cannot hold, and does not hammer the server with it', async () => {
      track(startAutosave());
      useProjectStore.getState().mutate('Break', (draft) => {
        draft.settings.gridSize = Number.NaN;
      });
      await advance(AUTOSAVE_DELAY_MS);
      expect(api.save).not.toHaveBeenCalled(); // refused before any request
      expect(messages()).toHaveLength(1);
      expect(messages()[0][1]).toMatch(/^Could not save: .* \(autosave will try again\)$/);
    });
  });

  describe('stopping it', () => {
    it('cancels a save that is waiting', async () => {
      const stop = track(startAutosave());
      addNodeTo('A');
      stop();
      await advance(60_000);
      expect(api.save).not.toHaveBeenCalled();
    });

    it('ignores edits made afterwards', async () => {
      const stop = track(startAutosave());
      stop();
      addNodeTo('A');
      await advance(60_000);
      expect(api.save).not.toHaveBeenCalled();
    });

    it('says nothing about a request that fails after it was stopped, and does not retry', async () => {
      const stop = track(startAutosave());
      let fail: (error: Error) => void = () => undefined;
      api.save.mockReturnValueOnce(new Promise((_, reject) => (fail = reject)));
      addNodeTo('A');
      await advance(AUTOSAVE_DELAY_MS);
      stop();
      fail(new Error('late'));
      await advance(AUTOSAVE_RETRY_MS * 2);
      expect(messages()).toEqual([]);
      expect(api.save).toHaveBeenCalledTimes(1);
    });

    it('can be called twice', () => {
      const stop = startAutosave();
      stop();
      expect(() => stop()).not.toThrow();
    });
  });
});

describe('guardUnsavedChanges', () => {
  const beforeUnload = () => new Event('beforeunload', { cancelable: true });

  it('asks the browser to confirm leaving only while there are unsaved changes', () => {
    const target = new EventTarget();
    vi.stubGlobal('window', target);
    track(guardUnsavedChanges());

    const clean = beforeUnload();
    target.dispatchEvent(clean);
    expect(clean.defaultPrevented).toBe(false);

    addNodeTo('A');
    const dirty = beforeUnload();
    target.dispatchEvent(dirty);
    expect(dirty.defaultPrevented).toBe(true);

    useProjectStore.getState().markSaved();
    const saved = beforeUnload();
    target.dispatchEvent(saved);
    expect(saved.defaultPrevented).toBe(false);
  });

  it('stops asking once removed', () => {
    const target = new EventTarget();
    vi.stubGlobal('window', target);
    const stop = guardUnsavedChanges();
    addNodeTo('A');
    stop();
    const event = beforeUnload();
    target.dispatchEvent(event);
    expect(event.defaultPrevented).toBe(false);
  });

  it('does nothing without a browser window', () => {
    vi.stubGlobal('window', undefined);
    expect(() => guardUnsavedChanges()()).not.toThrow();
  });
});

describe('bootstrapApp', () => {
  const summary = (id: string, updatedAt: string): ProjectSummary => ({ id, name: id, updatedAt });
  const file = (name: string) => JSON.parse(serializeProject(createEmptyProject(name))) as unknown;

  it('opens the project saved last', async () => {
    api.list.mockResolvedValue([summary('p', '2026-01-01T00:00:00Z')]);
    api.load.mockResolvedValue(file('Last one'));
    track(bootstrapApp());
    await vi.waitFor(() => expect(realProject().name).toBe('Last one'));
    expect(useProjectStore.getState().dirty).toBe(false);
  });

  it('starts with an empty project at the root when nothing is saved or the server is down', async () => {
    useNavigationStore.setState({ path: [] });
    track(bootstrapApp());
    await advance(0);
    expect(useNavigationStore.getState().path.map((s) => s.viewId)).toEqual([realProject().rootViewId]);
    expect(messages()).toEqual([]);

    api.list.mockRejectedValue(new Error('Failed to fetch'));
    track(bootstrapApp());
    await advance(0);
    expect(messages().map(([kind]) => kind)).toEqual(['error']);
  });

  it('autosaves edits, with the delays it is given', async () => {
    track(bootstrapApp({ autosaveDelayMs: 50 }));
    addNodeTo('A');
    await advance(50);
    expect(api.save).toHaveBeenCalledTimes(1);
  });

  it('autosaves with its default delay when none is given', async () => {
    track(bootstrapApp());
    addNodeTo('A');
    await advance(AUTOSAVE_DELAY_MS - 1);
    expect(api.save).not.toHaveBeenCalled();
    await advance(1);
    expect(api.save).toHaveBeenCalledTimes(1);
  });

  it('retries with the delay it is given', async () => {
    api.save.mockRejectedValueOnce(new Error('x'));
    track(bootstrapApp({ autosaveDelayMs: 10, autosaveRetryMs: 70 }));
    addNodeTo('A');
    await advance(10);
    await advance(69);
    expect(api.save).toHaveBeenCalledTimes(1);
    await advance(1);
    expect(api.save).toHaveBeenCalledTimes(2);
  });

  it('guards against closing the tab with unsaved changes', () => {
    const target = new EventTarget();
    vi.stubGlobal('window', target);
    track(bootstrapApp());
    addNodeTo('A');
    const event = new Event('beforeunload', { cancelable: true });
    target.dispatchEvent(event);
    expect(event.defaultPrevented).toBe(true);
  });

  it('connects the engines: a failing script shows up in the console; after the cleanup it no longer does', () => {
    const stop = bootstrapApp();
    const node = addNodeTo('A');
    addScriptTrigger(nodeRef(node), { kind: 'click' }, "throw new Error('boom');");
    dispatchTrigger(createUserEvent('click', realProject().rootViewId, nodeRef(node)));
    expect(useConsoleStore.getState().entries.map((e) => e.text)).toEqual(['click: Script "script" on "A": boom']);

    stop();
    useConsoleStore.getState().clear();
    dispatchTrigger(createUserEvent('click', realProject().rootViewId, nodeRef(node)));
    expect(useConsoleStore.getState().entries).toEqual([]);
  });

  describe('the cleanup it returns', () => {
    it('discards a project that was still loading', async () => {
      let finish: (value: unknown) => void = () => undefined;
      api.list.mockResolvedValue([summary('p', '2026-01-01T00:00:00Z')]);
      api.load.mockReturnValue(new Promise((resolve) => (finish = resolve)));
      const stop = bootstrapApp();
      await vi.waitFor(() => expect(api.load).toHaveBeenCalled());
      stop();
      finish(file('Too late'));
      await advance(0);
      expect(realProject().name).not.toBe('Too late');
    });

    it('stops autosave', async () => {
      const stop = bootstrapApp();
      addNodeTo('A');
      stop();
      await advance(60_000);
      expect(api.save).not.toHaveBeenCalled();
    });

    it('stops guarding the tab', () => {
      const target = new EventTarget();
      vi.stubGlobal('window', target);
      const stop = bootstrapApp();
      addNodeTo('A');
      stop();
      const event = new Event('beforeunload', { cancelable: true });
      target.dispatchEvent(event);
      expect(event.defaultPrevented).toBe(false);
    });

    it('lets strict mode run the app twice: only the second run opens the project, and once', async () => {
      api.list.mockResolvedValue([summary('p', '2026-01-01T00:00:00Z')]);
      api.load.mockResolvedValue(file('Opened once'));
      const first = bootstrapApp();
      first(); // React strict mode: effect, cleanup...
      track(bootstrapApp()); // ...effect again
      await vi.waitFor(() => expect(realProject().name).toBe('Opened once'));
      expect(api.load).toHaveBeenCalledTimes(1);
      addNodeTo('A');
      await advance(AUTOSAVE_DELAY_MS);
      expect(api.save).toHaveBeenCalledTimes(1); // one autosave, not one per run
    });
  });
});
