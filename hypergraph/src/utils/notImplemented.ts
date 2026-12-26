/**
 * Marker for skeleton function bodies. Search the codebase for `notImplemented(` to find
 * everything that still needs to be written.
 */
export class NotImplementedError extends Error {
  constructor(what: string) {
    super(`Not implemented: ${what}`);
    this.name = 'NotImplementedError';
  }
}

export function notImplemented(what: string): never {
  throw new NotImplementedError(what);
}
