export type Side = 'top' | 'right' | 'bottom' | 'left';
export type Space = Record<Side, number>; // percent of screen height (top/bottom) or width (left/right)

const KEY = 'safeScreenSpace';
export const NONE: Space = { top: 0, right: 0, bottom: 0, left: 0 };
export const clamp = (n: unknown) => Math.min(40, Math.max(0, Number(n) || 0));

export function loadSpace(): Space | null {
  try {
    const v = JSON.parse(localStorage.getItem(KEY) ?? 'null');
    return v && { top: clamp(v.top), right: clamp(v.right), bottom: clamp(v.bottom), left: clamp(v.left) };
  } catch {
    return null;
  }
}

/** With nothing saved, the CSS falls back to the device's own safe area. */
export function applySafeScreen() {
  const space = loadSpace();
  for (const side of Object.keys(NONE) as Side[]) {
    const unit = side === 'top' || side === 'bottom' ? 'dvh' : 'dvw';
    const style = document.documentElement.style;
    if (space) style.setProperty(`--safe-${side}`, `${space[side]}${unit}`);
    else style.removeProperty(`--safe-${side}`);
  }
}

export function saveSpace(space: Space | null) {
  try {
    if (space) localStorage.setItem(KEY, JSON.stringify(space));
    else localStorage.removeItem(KEY);
  } catch {
    /* storage blocked */
  }
  applySafeScreen();
}

// Another page on the same site changed it.
window.addEventListener('storage', (e) => e.key === KEY && applySafeScreen());