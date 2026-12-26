import type { EasingName } from '../../types';

/** Standard "ease out bounce" curve (four decaying bounces, ends exactly at 1). */
function bounceOut(t: number): number {
  const n = 7.5625;
  const d = 2.75;
  if (t < 1 / d) return n * t * t;
  if (t < 2 / d) {
    const u = t - 1.5 / d;
    return n * u * u + 0.75;
  }
  if (t < 2.5 / d) {
    const u = t - 2.25 / d;
    return n * u * u + 0.9375;
  }
  const u = t - 2.625 / d;
  return n * u * u + 0.984375;
}

/**
 * Maps t in [0,1] to eased progress in [0,1].
 *
 * `t` is clamped first (NaN counts as 0), so every curve starts at 0 and ends at 1 and callers
 * can never extrapolate. `step` holds the start value for the whole segment and jumps at t = 1.
 */
export function applyEasing(name: EasingName, t: number): number {
  const x = Number.isNaN(t) ? 0 : Math.min(1, Math.max(0, t));
  switch (name) {
    case 'linear':
      return x;
    case 'easeIn':
      return x * x;
    case 'easeOut':
      return 1 - (1 - x) * (1 - x);
    case 'easeInOut':
      return x < 0.5 ? 2 * x * x : 1 - 2 * (1 - x) * (1 - x);
    case 'step':
      return x < 1 ? 0 : 1;
    case 'bounce':
      return bounceOut(x);
    default:
      // Unknown names come from hand-edited JSON; fall back to linear rather than breaking the frame.
      return x;
  }
}
