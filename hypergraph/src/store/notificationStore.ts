import { create } from 'zustand';

export type NotificationKind = 'info' | 'success' | 'error';

export interface Notification {
  id: number;
  kind: NotificationKind;
  text: string;
}

/** Most messages shown at once; a new one pushes the oldest out. */
export const MAX_NOTIFICATIONS = 5;

/**
 * Short messages for the person using the editor ("Saved", "2 objects were locked and stayed").
 * App actions push here; a toast list in the layout shows them and calls `dismiss` (the store does
 * not time anything out itself, so it stays deterministic and testable).
 */
interface NotificationState {
  notifications: Notification[];
  push(kind: NotificationKind, text: string): number;
  dismiss(id: number): void;
  clear(): void;
}

let nextId = 1;

export const useNotificationStore = create<NotificationState>((set) => ({
  notifications: [],
  push: (kind, text) => {
    const id = nextId++;
    set((state) => {
      const notifications = [...state.notifications, { id, kind, text }];
      return { notifications: notifications.slice(-MAX_NOTIFICATIONS) };
    });
    return id;
  },
  dismiss: (id) => set((state) => ({ notifications: state.notifications.filter((n) => n.id !== id) })),
  clear: () => set({ notifications: [] }),
}));

/** Shorthands for app code that is not a React component. */
export const notify = {
  info: (text: string): number => useNotificationStore.getState().push('info', text),
  success: (text: string): number => useNotificationStore.getState().push('success', text),
  error: (text: string): number => useNotificationStore.getState().push('error', text),
};
