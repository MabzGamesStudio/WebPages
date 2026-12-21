import { useSyncExternalStore } from 'react';

export interface LogEntry {
  id: number;
  time: string;
  level: 'info' | 'warn' | 'error';
  message: string;
  detail?: string;
}

const KEY = 'localai.logs';
const MAX = 300;

// sessionStorage: survives a reload, disappears when the tab is closed.
function load(): LogEntry[] {
  try {
    return JSON.parse(sessionStorage.getItem(KEY) ?? '[]');
  } catch {
    return [];
  }
}

let entries = load();
let nextId = entries.reduce((m, e) => Math.max(m, e.id), 0) + 1;
const listeners = new Set<() => void>();

function publish(next: LogEntry[]) {
  entries = next;
  try {
    sessionStorage.setItem(KEY, JSON.stringify(entries));
  } catch {
    /* storage full or blocked: keep the in-memory log */
  }
  listeners.forEach((l) => l());
}

export function describeError(e: unknown): string {
  if (!(e instanceof Error)) return String(e);
  const cause = e.cause ? `\ncause: ${describeError(e.cause)}` : '';
  return `${e.name}: ${e.message}${cause}${e.stack ? `\n${e.stack}` : ''}`;
}

export function log(level: LogEntry['level'], message: string, detail?: unknown) {
  const text =
    detail === undefined
      ? undefined
      : typeof detail === 'string'
        ? detail
        : detail instanceof Error
          ? describeError(detail)
          : JSON.stringify(detail, null, 2);
  const entry: LogEntry = {
    id: nextId++,
    time: new Date().toISOString(),
    level,
    message,
    detail: text?.slice(0, 6000),
  };
  publish([...entries, entry].slice(-MAX));
}

export const clearLogs = () => publish([]);

export function useLogs() {
  return useSyncExternalStore(
    (cb) => {
      listeners.add(cb);
      return () => listeners.delete(cb);
    },
    () => entries,
  );
}

export function captureGlobalErrors() {
  window.addEventListener('error', (e) => log('error', `Uncaught error: ${e.message}`, e.error));
  window.addEventListener('unhandledrejection', (e) =>
    log('error', 'Unhandled promise rejection', describeError(e.reason)),
  );
}
