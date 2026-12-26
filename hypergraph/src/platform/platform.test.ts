import { afterEach, describe, expect, it, vi } from 'vitest';
import { isMacPlatform } from './platform';

afterEach(() => vi.unstubAllGlobals());

describe('isMacPlatform', () => {
  it.each([
    ['MacIntel', true],
    ['MacPPC', true],
    ['iPhone', true],
    ['iPad', true],
    ['iPod touch', true],
    ['Win32', false],
    ['Linux x86_64', false],
    ['', false],
  ])('%j -> %s', (platform, expected) => {
    vi.stubGlobal('navigator', { platform });
    expect(isMacPlatform()).toBe(expected);
  });

  it('is false without a browser, or when the browser does not say', () => {
    vi.stubGlobal('navigator', undefined);
    expect(isMacPlatform()).toBe(false);
    vi.stubGlobal('navigator', {});
    expect(isMacPlatform()).toBe(false);
    vi.stubGlobal('navigator', { platform: 5 });
    expect(isMacPlatform()).toBe(false);
  });
});
