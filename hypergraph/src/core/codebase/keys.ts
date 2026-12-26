/**
 * Names for the things of an analyzed codebase, and the containment between them:
 *   dir:src/lib   file:src/a.js   module:src/a.js (a file's top-level code)
 *   symbol:src/a.js#outer.inner   package:react
 */
export const dirKey = (path: string): string => `dir:${path}`;
export const moduleKey = (path: string): string => `module:${path}`;

export const kindOfKey = (key: string): 'dir' | 'file' | 'module' | 'symbol' | 'package' => key.slice(0, key.indexOf(':')) as never;

/** The file or folder path a key lives at ('' for packages). */
export function pathOfKey(key: string): string {
  const body = key.slice(key.indexOf(':') + 1);
  if (key.startsWith('package:')) return '';
  return key.startsWith('symbol:') ? body.slice(0, body.indexOf('#')) : body;
}

/** Is `key` the container itself or something inside it? */
export function isWithin(key: string, container: string): boolean {
  if (key === container) return true;
  if (container.startsWith('dir:')) return pathOfKey(key).startsWith(`${pathOfKey(container)}/`);
  if (container.startsWith('file:')) return (key.startsWith('symbol:') || key.startsWith('module:')) && pathOfKey(key) === pathOfKey(container);
  if (container.startsWith('symbol:')) return key.startsWith(`${container}.`);
  return false;
}
