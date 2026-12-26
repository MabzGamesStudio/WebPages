/**
 * Following dependencies across every graph of a codebase. Each code node stores what its own code
 * reaches; a folder, file or function also has everything its contents reach.
 */
import type { GraphNode, Id, JsonValue, Project } from '../../types';
import { isWithin, kindOfKey } from './keys';

export const CODE_REF = 'codeRef';

export type CodeKind = 'dir' | 'file' | 'module' | 'function' | 'class' | 'variable' | 'package' | 'facet' | 'item';

export interface CodeRef {
  codebase: string;
  key: string;
  kind: CodeKind;
  path: string;
  line: number | null;
  reference: boolean;
  deps: string[];
  /** Overview items: the key of the definition they stand for, for "Go to". */
  target: string | null;
}

export function codeRefOf(node: GraphNode): CodeRef | null {
  const entry = node.data.find((e) => e.name === CODE_REF && e.kind === 'keyValue');
  if (entry?.kind !== 'keyValue') return null;
  const pairs: Record<string, JsonValue> = entry.pairs;
  if (typeof pairs.codebase !== 'string' || typeof pairs.key !== 'string') return null;
  return {
    codebase: pairs.codebase,
    key: pairs.key,
    kind: pairs.kind as CodeKind,
    path: typeof pairs.path === 'string' ? pairs.path : '',
    line: typeof pairs.line === 'number' ? pairs.line : null,
    reference: pairs.reference === true,
    target: typeof pairs.target === 'string' ? pairs.target : null,
    deps: Array.isArray(pairs.deps) ? pairs.deps.filter((d): d is string => typeof d === 'string') : [],
  };
}

export interface CodeEntry {
  viewId: Id;
  node: GraphNode;
  ref: CodeRef;
}

/** Every real (not reference) node of one inserted codebase, by key. */
export function indexCodebase(project: Project, codebase: string): Map<string, CodeEntry> {
  const index = new Map<string, CodeEntry>();
  for (const view of Object.values(project.views)) {
    for (const node of Object.values(view.nodes)) {
      const ref = codeRefOf(node);
      if (ref && ref.codebase === codebase && !ref.reference && !index.has(ref.key)) index.set(ref.key, { viewId: view.id, node, ref });
    }
  }
  return index;
}

export interface Dependencies {
  /** layers[0] are the direct dependencies, layers[1] theirs, and so on. Nothing appears twice. */
  layers: string[][];
  /** Which listed item needs which: [from, to]. `from` may be the start. */
  links: Array<[string, string]>;
  /** True when going deeper than asked would find more. */
  more: boolean;
}

/** What `key` (with everything inside it) reaches directly, outside of itself. */
function directDependencies(index: Map<string, CodeEntry>, keys: readonly string[], key: string): string[] {
  const kind = kindOfKey(key);
  const inside = kind === 'dir' || kind === 'file' || kind === 'symbol' ? keys.filter((k) => isWithin(k, key)) : [key];
  const found = new Set<string>();
  for (const k of inside) {
    for (const dep of index.get(k)?.ref.deps ?? []) if (!isWithin(dep, key)) found.add(dep);
  }
  // "imports that file" says nothing more when something particular from the file is already listed
  for (const dep of [...found]) {
    if (kindOfKey(dep) === 'file' && [...found].some((other) => other !== dep && isWithin(other, dep))) found.delete(dep);
  }
  return [...found].sort();
}

export function dependencyLayers(index: Map<string, CodeEntry>, start: string, depth: number): Dependencies {
  const keys = [...index.keys()];
  const seen = new Set([start]);
  const result: Dependencies = { layers: [], links: [], more: false };
  let frontier = [start];
  for (let level = 0; level <= depth && frontier.length > 0; level += 1) {
    const next: string[] = [];
    for (const from of frontier) {
      for (const to of directDependencies(index, keys, from)) {
        // what is inside the start is the start, not a dependency of it
        if (isWithin(to, start)) continue;
        if (!seen.has(to)) {
          if (level === depth) {
            result.more = true;
            continue;
          }
          seen.add(to);
          next.push(to);
        }
        if (level < depth) result.links.push([from, to]);
      }
    }
    if (next.length > 0) result.layers.push(next);
    frontier = next;
  }
  return result;
}
