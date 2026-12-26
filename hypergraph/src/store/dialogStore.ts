import { create } from 'zustand';
import type { Id, ProjectSummary } from '../types';

/** The modal dialogs that need data from an app action. One at a time. */
export type DialogRequest =
  | { kind: 'openProject'; projects: ProjectSummary[] }
  /** About a codebase node: its code, its comments and notes, or what it depends on (`depth` layers). */
  | { kind: 'code' | 'notes'; viewId: Id; nodeId: Id }
  | { kind: 'deps'; viewId: Id; nodeId: Id; depth: number };

/**
 * Which dialog is showing. App actions open one (`openProject()` lists the saved projects and
 * asks for a pick); the dialog component renders it and calls the matching action when the person
 * chooses (`openProjectById(id)`), or `close()` when they cancel.
 */
interface DialogState {
  dialog: DialogRequest | null;
  open(request: DialogRequest): void;
  close(): void;
}

export const useDialogStore = create<DialogState>((set) => ({
  dialog: null,
  open: (dialog) => set({ dialog }),
  close: () => set({ dialog: null }),
}));
