import { useEffect } from 'react';
import { handleHotkeyEvent } from '../app/hotkeys';
import { useDialogStore } from '../store/dialogStore';
import { useUiStore } from '../store/uiStore';

/**
 * Listens for the global keyboard shortcuts of app/hotkeys.ts for the lifetime of the calling
 * component. Which keys count (not while typing in a field, not a button's own Enter, ...) is
 * decided by `handleHotkeyEvent`; the current mode is read at the moment of each key press.
 */
export function useHotkeys(): void {
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent): void => {
      // behind a code / notes / dependency dialog the plane must not react (Delete, arrows...)
      const dialog = useDialogStore.getState().dialog;
      if (dialog && dialog.kind !== 'openProject') return;
      handleHotkeyEvent(event, { mode: useUiStore.getState().mode });
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);
}
