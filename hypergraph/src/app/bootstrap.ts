import { connectEngines } from '../store/engines';
import { syncNavigation } from '../store/navigationController';
import { notify } from '../store/notificationStore';
import { useProjectStore } from '../store/projectStore';
import { openLatestProject, saveProject } from './actions';

/** Quiet time after the last edit before the project is saved automatically. */
export const AUTOSAVE_DELAY_MS = 2000;
/** Wait before trying again after an automatic save failed (the server may simply be restarting). */
export const AUTOSAVE_RETRY_MS = 15000;

export interface BootstrapOptions {
  autosaveDelayMs?: number;
  autosaveRetryMs?: number;
}

/**
 * Saves the project a moment after the person stops editing. Only the real project is ever
 * saved (view-mode changes live in the sandbox and never make it dirty).
 *
 * A failed save keeps the project unsaved and is retried every `retryMs` (an edit makes the next
 * attempt come sooner). The person is told about the first failure only, not about every retry,
 * and is told again when saving works again. Returns the function that stops it.
 */
export function startAutosave({ delayMs = AUTOSAVE_DELAY_MS, retryMs = AUTOSAVE_RETRY_MS }: { delayMs?: number; retryMs?: number } = {}): () => void {
  let timer: ReturnType<typeof setTimeout> | undefined;
  let stopped = false;
  let failing = false; // the last automatic save failed and the person has been told

  const cancel = (): void => {
    if (timer !== undefined) clearTimeout(timer);
    timer = undefined;
  };
  const schedule = (ms: number): void => {
    cancel();
    timer = setTimeout(() => void attempt(), ms);
  };

  const attempt = async (): Promise<void> => {
    timer = undefined;
    if (stopped || !useProjectStore.getState().dirty) return;
    let failure = '';
    const saved = await saveProject({ quiet: true, onError: (message) => (failure = message) });
    if (stopped) return;
    if (saved) {
      if (failing) {
        failing = false;
        notify.success('Saved. Autosave is working again.');
      }
      return; // an edit made during the request has already scheduled the next save
    }
    if (!failing) {
      failing = true;
      notify.error(`${failure} (autosave will try again)`);
    }
    if (timer === undefined && useProjectStore.getState().dirty) schedule(retryMs);
  };

  const unsubscribe = useProjectStore.subscribe((state, previous) => {
    if (!state.dirty) {
      cancel(); // saved by hand, or another project was opened: nothing waits to be saved
      return;
    }
    if (state.project !== previous.project || !previous.dirty) schedule(delayMs);
  });
  if (useProjectStore.getState().dirty) schedule(delayMs);

  return () => {
    stopped = true;
    cancel();
    unsubscribe();
  };
}

/** Makes the browser ask before the tab is closed or reloaded with unsaved changes. Returns the function that stops it. */
export function guardUnsavedChanges(): () => void {
  if (typeof window === 'undefined') return () => undefined;
  const onBeforeUnload = (event: BeforeUnloadEvent): void => {
    if (!useProjectStore.getState().dirty) return;
    event.preventDefault();
    event.returnValue = ''; // older browsers only ask when this is set
  };
  window.addEventListener('beforeunload', onBeforeUnload);
  return () => window.removeEventListener('beforeunload', onBeforeUnload);
}

/**
 * Runs once when the app starts: connects the trigger and animation engines, opens the project
 * saved most recently (an empty one when there is none or the server cannot be reached), and
 * starts autosave and the unsaved-changes guard.
 *
 * Returns the function that undoes all of it, so it can be the cleanup of a React effect (React's
 * strict mode runs the effect, cleans it up and runs it again; a load still in flight from the
 * first run is discarded).
 */
export function bootstrapApp(options: BootstrapOptions = {}): () => void {
  const disconnectEngines = connectEngines();
  syncNavigation(); // the route starts at the root of whatever project is open
  const stopAutosave = startAutosave({ delayMs: options.autosaveDelayMs, retryMs: options.autosaveRetryMs });
  const stopGuard = guardUnsavedChanges();
  const loading = new AbortController();
  void openLatestProject({ signal: loading.signal });

  return () => {
    loading.abort();
    stopGuard();
    stopAutosave();
    disconnectEngines();
  };
}
