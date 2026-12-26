import type { Id } from '../types';

/** Generates a new random id, optionally prefixed ("node_", "edge_", "view_", ...). */
export function newId(prefix = ''): Id {
  return `${prefix}${crypto.randomUUID().replace(/-/g, '').slice(0, 12)}`;
}

/** Returns `candidate` if unused, otherwise a deduplicated variant ("name-2"). */
export function makeUniqueId(candidate: Id, taken: ReadonlySet<Id>): Id {
  if (!taken.has(candidate)) return candidate;
  let n = 2;
  while (taken.has(`${candidate}-${n}`)) n += 1;
  return `${candidate}-${n}`;
}
