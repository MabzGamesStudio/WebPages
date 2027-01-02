import { useSyncExternalStore } from 'react';

/**
 * Keeps the app clear of the notch, rounded corners and home bar. The choice is kept in localStorage
 * under this key; change it here if your other pages use a different name for the same setting.
 */
export const SAFE_SCREEN_KEY = 'safeScreen';

const read = () => {
  try {
    return !['false', 'off', '0'].includes((localStorage.getItem(SAFE_SCREEN_KEY) ?? '').toLowerCase());
  } catch {
    return true;
  }
};

const listeners = new Set<() => void>();

export function applySafeScreen() {
  document.documentElement.classList.toggle('safe-screen', read());
  listeners.forEach((l) => l());
}

export function setSafeScreen(on: boolean) {
  try {
    localStorage.setItem(SAFE_SCREEN_KEY, String(on));
  } catch {
    /* storage blocked: nothing to remember */
  }
  applySafeScreen();
}

// Another tab or page on this site changed it.
window.addEventListener('storage', (e) => e.key === SAFE_SCREEN_KEY && applySafeScreen());

export const useSafeScreen = () =>
  useSyncExternalStore((cb) => {
    listeners.add(cb);
    return () => listeners.delete(cb);
  }, read);
