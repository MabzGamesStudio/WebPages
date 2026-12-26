import type {
  AnimationOverrides,
  DeepPartial,
  EdgeAppearance,
  GraphEdge,
  GraphNode,
  Id,
  NodeAppearance,
  PartialEdgeAppearance,
  PartialNodeAppearance,
  Project,
} from '../../types';
import { deepMerge, isPlainObject } from '../../utils/deepMerge';
import { own } from '../model/queries';

/**
 * Appearance cascade (later wins):
 *   1. project.settings.default{Node,Edge}Appearance   (complete)
 *   2. registry tag styles, in the order of object.tags (partial)
 *   3. object.appearance                               (partial: only what the user set explicitly)
 *   4. animation overrides (runtime only)
 *
 * The renderer ONLY draws resolved appearances; it never reads raw appearance directly.
 *
 * Merge rules (see utils/deepMerge): plain objects merge key by key; arrays (`animations`) and
 * primitives are replaced; a different union variant (`{kind:'solid'}` vs `{kind:'gradient'}`)
 * replaces the whole value, so no stale fields leak through.
 *
 * Results may be SHARED with the project defaults or a cache: treat them as read-only.
 */

/* ------------------------------------------------------------------- cascade */

interface MemoEntry {
  base: unknown;
  tagLayers: readonly unknown[];
  result: unknown;
}

/** Cache per stored appearance object. Valid because project data is immutable (Immer-frozen). */
const memo = new WeakMap<object, MemoEntry>();

function sameRefs(a: readonly unknown[], b: readonly unknown[]): boolean {
  return a.length === b.length && a.every((value, index) => value === b[index]);
}

function cascade<T extends object>(stored: DeepPartial<T>, base: T, tagLayers: Array<DeepPartial<T>>): T {
  // Only frozen objects are cached: a mutable one could change without us noticing.
  const cacheable = Object.isFrozen(stored);
  if (cacheable) {
    const hit = memo.get(stored);
    if (hit && hit.base === base && sameRefs(hit.tagLayers, tagLayers)) return hit.result as T;
  }
  let result = base;
  for (const layer of tagLayers) result = deepMerge(result, layer);
  result = deepMerge(result, stored);
  if (cacheable) memo.set(stored, { base, tagLayers, result });
  return result;
}

function tagStyles(tags: readonly string[], project: Project, kind: 'node'): PartialNodeAppearance[];
function tagStyles(tags: readonly string[], project: Project, kind: 'edge'): PartialEdgeAppearance[];
function tagStyles(tags: readonly string[], project: Project, kind: 'node' | 'edge'): Array<PartialNodeAppearance | PartialEdgeAppearance> {
  const layers: Array<PartialNodeAppearance | PartialEdgeAppearance> = [];
  for (const tag of tags) {
    const style = own(project.registry.tag, tag)?.style?.[kind];
    if (style) layers.push(style);
  }
  return layers;
}

export function resolveNodeAppearance(
  node: GraphNode,
  project: Project,
  overrides?: AnimationOverrides,
): NodeAppearance {
  const resolved = cascade<NodeAppearance>(node.appearance, project.settings.defaultNodeAppearance, tagStyles(node.tags, project, 'node'));
  return overrides ? applyAnimationOverrides(resolved, overrides) : resolved;
}

export function resolveEdgeAppearance(
  edge: GraphEdge,
  project: Project,
  overrides?: AnimationOverrides,
): EdgeAppearance {
  const resolved = cascade<EdgeAppearance>(edge.appearance, project.settings.defaultEdgeAppearance, tagStyles(edge.tags, project, 'edge'));
  return overrides ? applyAnimationOverrides(resolved, overrides) : resolved;
}

/* ------------------------------------------------------------ style resolver */

/**
 * Everything that needs the resolved look of objects but not the whole project (geometry,
 * bounds, hit testing) takes one of these. Stored appearances are sparse, so sizes, shapes and
 * line widths can only be read after resolving.
 */
export interface StyleResolver {
  node(node: GraphNode): NodeAppearance;
  edge(edge: GraphEdge): EdgeAppearance;
}

/** Resolver bound to a project, optionally layering per-object animation output on top. */
export function createStyleResolver(project: Project, overrides?: ReadonlyMap<Id, AnimationOverrides>): StyleResolver {
  return {
    node: (node) => resolveNodeAppearance(node, project, overrides?.get(node.id)),
    edge: (edge) => resolveEdgeAppearance(edge, project, overrides?.get(edge.id)),
  };
}

/* --------------------------------------------------------- animation overrides */

/**
 * Edges have no top-level shape, so the bare animatable paths that only make sense for a line
 * are redirected to it. (The badge is addressed explicitly: "badge.fill", "badge.label.template".)
 */
const EDGE_PATH_ALIASES: ReadonlyMap<string, string> = new Map([
  ['opacity', 'line.opacity'],
  ['shadow.color', 'line.shadow.color'],
  ['shadow.blur', 'line.shadow.blur'],
]);

const FORBIDDEN_SEGMENTS: ReadonlySet<string> = new Set(['__proto__', 'constructor', 'prototype']);
const MISSING = Symbol('missing');

function readPath(root: unknown, segments: string[]): unknown {
  let cursor: unknown = root;
  for (const segment of segments) {
    if (!isPlainObject(cursor) || !Object.hasOwn(cursor, segment)) return MISSING;
    cursor = cursor[segment];
  }
  return cursor;
}

/** An override must have the same shape as the value it replaces, so a bad keyframe cannot break drawing. */
function isCompatible(existing: unknown, next: unknown): boolean {
  if (existing === null) return next === null || typeof next === 'string'; // image.src, maxWidth-like nullable slots
  if (typeof existing === 'number') return typeof next === 'number' && Number.isFinite(next);
  if (typeof existing === 'string') return typeof next === 'string';
  if (typeof existing === 'boolean') return typeof next === 'boolean';
  if (Array.isArray(existing)) return Array.isArray(next);
  return isPlainObject(existing) && isPlainObject(next);
}

/** Copy-on-write set: clones only the objects along `segments`. */
function withValue(root: Record<string, unknown>, segments: string[], value: unknown): Record<string, unknown> {
  const [head, ...rest] = segments;
  return { ...root, [head]: rest.length === 0 ? value : withValue(root[head] as Record<string, unknown>, rest, value) };
}

/**
 * Applies sampled animation values (property path -> value) onto an appearance, returning a copy
 * (only the touched branches are cloned). Unknown paths, forbidden keys and values of the wrong
 * type are ignored.
 */
export function applyAnimationOverrides<T extends NodeAppearance | EdgeAppearance>(
  appearance: T,
  overrides: AnimationOverrides,
): T {
  const isEdge = 'line' in appearance;
  let result = appearance as unknown as Record<string, unknown>;

  for (const [key, value] of Object.entries(overrides)) {
    if (value === undefined) continue;
    const path = isEdge ? (EDGE_PATH_ALIASES.get(key) ?? key) : key;
    const segments = path.split('.');
    if (segments.some((segment) => segment === '' || FORBIDDEN_SEGMENTS.has(segment))) continue;
    const existing = readPath(result, segments);
    if (existing === MISSING || !isCompatible(existing, value)) continue;
    result = withValue(result, segments, value);
  }
  return result as unknown as T;
}
