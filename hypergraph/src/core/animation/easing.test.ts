import { describe, expect, it } from 'vitest';
import type { EasingName } from '../../types';
import { applyEasing } from './easing';

const NAMES: EasingName[] = ['linear', 'easeIn', 'easeOut', 'easeInOut', 'step', 'bounce'];

describe('applyEasing', () => {
  it.each(NAMES)('%s starts at 0 and ends at 1', (name) => {
    expect(applyEasing(name, 0)).toBe(0);
    expect(applyEasing(name, 1)).toBe(1);
  });

  it.each(NAMES)('%s clamps out-of-range and NaN input', (name) => {
    expect(applyEasing(name, -3)).toBe(0);
    expect(applyEasing(name, 7)).toBe(1);
    expect(applyEasing(name, Number.NaN)).toBe(0);
  });

  it.each(NAMES)('%s stays within [0,1] over the whole range', (name) => {
    for (let i = 0; i <= 200; i += 1) {
      const v = applyEasing(name, i / 200);
      expect(v).toBeGreaterThanOrEqual(0);
      expect(v).toBeLessThanOrEqual(1);
    }
  });

  it('linear is the identity', () => {
    expect(applyEasing('linear', 0.25)).toBe(0.25);
    expect(applyEasing('linear', 0.8)).toBe(0.8);
  });

  it('easeIn is slow at first, easeOut fast at first', () => {
    expect(applyEasing('easeIn', 0.5)).toBe(0.25);
    expect(applyEasing('easeOut', 0.5)).toBe(0.75);
    expect(applyEasing('easeIn', 0.25)).toBeCloseTo(0.0625);
    expect(applyEasing('easeOut', 0.25)).toBeCloseTo(0.4375);
  });

  it('easeInOut is symmetric around the midpoint', () => {
    expect(applyEasing('easeInOut', 0.5)).toBe(0.5);
    expect(applyEasing('easeInOut', 0.25)).toBeCloseTo(0.125);
    expect(applyEasing('easeInOut', 0.75)).toBeCloseTo(0.875);
    for (const t of [0.1, 0.3, 0.45]) {
      expect(applyEasing('easeInOut', t) + applyEasing('easeInOut', 1 - t)).toBeCloseTo(1);
    }
  });

  it('step holds the start value until t reaches 1', () => {
    expect(applyEasing('step', 0.999)).toBe(0);
    expect(applyEasing('step', 0.5)).toBe(0);
    expect(applyEasing('step', 1)).toBe(1);
  });

  it('bounce touches 1 several times on its way, dipping back in between', () => {
    // First bounce touches 1 at t = 1/2.75, then falls again before the next ones.
    expect(applyEasing('bounce', 1 / 2.75)).toBeCloseTo(1);
    expect(applyEasing('bounce', 1.5 / 2.75)).toBeCloseTo(0.75);
    expect(applyEasing('bounce', 2 / 2.75)).toBeCloseTo(1);
    expect(applyEasing('bounce', 2.25 / 2.75)).toBeCloseTo(0.9375);
    expect(applyEasing('bounce', 2.5 / 2.75)).toBeCloseTo(1);
    expect(applyEasing('bounce', 2.625 / 2.75)).toBeCloseTo(0.984375);
    expect(applyEasing('bounce', 0.5)).toBeCloseTo(0.765625); // inside the second bounce
    expect(applyEasing('bounce', 0.8)).toBeCloseTo(0.9375 + 7.5625 * (0.8 - 2.25 / 2.75) ** 2);
    expect(applyEasing('bounce', 0.95)).toBeCloseTo(0.984375 + 7.5625 * (0.95 - 2.625 / 2.75) ** 2);
  });

  it('unknown names (hand-edited files) fall back to linear', () => {
    expect(applyEasing('wobble' as EasingName, 0.3)).toBe(0.3);
  });
});
