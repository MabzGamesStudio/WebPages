/** Facts about the browser the editor runs in, behind functions so app code can be tested. */

/** True on macOS and iOS, where the shortcut modifier is Cmd rather than Ctrl. False without a browser. */
export function isMacPlatform(): boolean {
  if (typeof navigator === 'undefined') return false;
  const platform = typeof navigator.platform === 'string' ? navigator.platform : '';
  return /mac|iphone|ipad|ipod/i.test(platform);
}
