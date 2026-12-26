import type { GraphObject, Id, TriggerAction } from '../../../types';
import { createUserEvent } from '../../../core/triggers/triggerEvents';
import { useConsoleStore } from '../../../store/consoleStore';
import { executeBinding } from '../../../store/engines';
import { runInActiveTransaction } from '../../../store/mutator';
import { currentViewIdNow } from '../../../store/navigationController';
import { notify } from '../../../store/notificationStore';
import { requestRender } from '../../../store/renderRequest';

/**
 * Runs one action right now as if a trigger had fired it ("Run now" / "Fire now"). Same rules as
 * a real trigger: in edit mode the changes are real and undoable (one step), in view mode they
 * only touch the temporary sandbox. A failure goes to the console and a toast; it never throws.
 */
export function runActionNow(owner: GraphObject, entryId: Id, action: TriggerAction, label: string): void {
  const ref = { kind: owner.kind, id: owner.id } as const;
  try {
    runInActiveTransaction(label, () => executeBinding({ owner: ref, entryId, action }, createUserEvent('manual', currentViewIdNow(), ref)), { source: 'script' });
  } catch (error) {
    const text = error instanceof Error ? error.message : String(error);
    useConsoleStore.getState().add('error', text);
    notify.error(text);
  }
  requestRender();
}
