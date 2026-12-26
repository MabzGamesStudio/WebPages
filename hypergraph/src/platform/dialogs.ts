/** Browser dialogs behind a function, so app code can be tested (and swapped for a nicer dialog later). */

/** Asks a yes/no question. Without a browser window there is nobody to ask, so the answer is yes. */
export function confirmDialog(message: string): boolean {
  return typeof window === 'undefined' || typeof window.confirm !== 'function' ? true : window.confirm(message);
}
