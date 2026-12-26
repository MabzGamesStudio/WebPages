import { create } from 'zustand';

/** Newest lines kept; older ones are dropped so a script that logs in a loop cannot grow memory without bound. */
export const MAX_CONSOLE_ENTRIES = 200;

export type ConsoleLevel = 'log' | 'error';

export interface ConsoleEntry {
  /** Increases with every entry, never reused: a stable React key. */
  id: number;
  timestamp: number;
  level: ConsoleLevel;
  text: string;
}

/**
 * What scripts print with `api.log` and the errors raised while running triggers. Shown in the
 * triggers tab. Runtime only: never saved, not undoable, and it lives across mode switches
 * (scripts also run in edit mode, for "Fire now").
 */
interface ConsoleState {
  entries: ConsoleEntry[];
  add(level: ConsoleLevel, text: string): void;
  clear(): void;
}

let nextId = 1;

export const useConsoleStore = create<ConsoleState>((set) => ({
  entries: [],
  add: (level, text) =>
    set((state) => {
      const entries = [...state.entries, { id: nextId++, timestamp: Date.now(), level, text }];
      return { entries: entries.slice(-MAX_CONSOLE_ENTRIES) };
    }),
  clear: () => set({ entries: [] }),
}));
