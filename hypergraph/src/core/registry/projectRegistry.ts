import { current, type Draft } from 'immer';
import type {
  GraphEdge,
  GraphNode,
  GraphView,
  Id,
  ObjectRef,
  Project,
  ProjectRegistry,
  RegistryEntry,
  RegistryKind,
} from '../../types';
import { normalizeColor } from '../../utils/color';
import { cloneData, deepEqual, setByPath } from '../../utils/deepMerge';
import { hashString } from '../../utils/hash';
import { createEmptyRegistry } from '../model/factories';
import { getObject, own } from '../model/queries';
import { parseGradientKey, visitAppearanceSlots, visitStyleSlots, type SlotVisitor } from './styleSlots';

const KINDS: RegistryKind[] = ['tag', 'color', 'gradient', 'font', 'image', 'dataKey'];

/** Registry key for an image src: embedded data URIs are hashed so the key stays short. */
export function imageKey(src: string): string {
  return src.length > 120 ? `img_${hashString(src)}` : src;
}

function allObjects(project: Project): Array<GraphNode | GraphEdge> {
  return Object.values(project.views).flatMap((view) => [...Object.values(view.nodes), ...Object.values(view.edges)]);
}

type ViewCounts = Array<[RegistryKind, string, number]>;

/** Unchanged views keep their identity between edits, so a large project is only rescanned where it changed. */
const viewCounts = new WeakMap<GraphView, ViewCounts>();

function countView(view: GraphView): ViewCounts {
  const cached = viewCounts.get(view);
  if (cached) return cached;
  const counts = new Map<string, [RegistryKind, string, number]>();
  const bump = (kind: RegistryKind, key: string): void => {
    const id = `${kind}\n${key}`;
    const entry = counts.get(id);
    if (entry) entry[2] += 1;
    else counts.set(id, [kind, key, 1]);
  };
  const countSlot: SlotVisitor = (slot) => {
    if (slot.kind === 'color') bump('color', normalizeColor(slot.value));
    else if (slot.kind === 'font') bump('font', slot.value);
    else if (slot.kind === 'image') bump('image', imageKey(slot.value));
    else bump('gradient', slot.value);
  };
  for (const object of [...Object.values(view.nodes), ...Object.values(view.edges)]) {
    for (const tag of object.tags) if (tag.trim() !== '') bump('tag', tag);
    for (const entry of object.data) {
      if (entry.kind === 'keyValue') for (const key of Object.keys(entry.pairs)) bump('dataKey', key);
    }
    visitStyleSlots(object, countSlot);
  }
  const result = [...counts.values()];
  // only a frozen view (stored project data) is guaranteed not to change under the cache
  if (Object.isFrozen(view)) viewCounts.set(view, result);
  return result;
}

/**
 * key -> usage count for every kind, by scanning the whole project once: every object's own
 * (sparse) appearance and buttons, plus the project default appearances and the shared tag styles,
 * so a color that only lives in the defaults still shows up (and is renamed with the rest).
 */
function countUsage(project: Project, tagStyles: ProjectRegistry['tag']): Record<RegistryKind, Map<string, number>> {
  const counts = Object.fromEntries(KINDS.map((k) => [k, new Map<string, number>()])) as Record<RegistryKind, Map<string, number>>;
  const bump = (kind: RegistryKind, key: string) => counts[kind].set(key, (counts[kind].get(key) ?? 0) + 1);

  const countSlot: SlotVisitor = (slot) => {
    if (slot.kind === 'color') bump('color', normalizeColor(slot.value));
    else if (slot.kind === 'font') bump('font', slot.value);
    else if (slot.kind === 'image') bump('image', imageKey(slot.value));
    else bump('gradient', slot.value);
  };

  for (const view of Object.values(project.views)) {
    for (const [kind, key, count] of countView(view)) {
      counts[kind].set(key, (counts[kind].get(key) ?? 0) + count);
    }
  }

  visitAppearanceSlots('node', project.settings.defaultNodeAppearance, countSlot);
  visitAppearanceSlots('edge', project.settings.defaultEdgeAppearance, countSlot);
  for (const entry of Object.values(tagStyles)) {
    visitAppearanceSlots('node', entry.style?.node, countSlot);
    visitAppearanceSlots('edge', entry.style?.edge, countSlot);
  }
  return counts;
}

/**
 * Scans the whole project and rebuilds usage counts for tags, colors, gradients, fonts, images
 * and data keys (objects, project defaults and tag styles alike). Labels, pinned flags and tag
 * styles are carried over from `previous`; entries that are no longer used are dropped unless
 * pinned or they carry a tag style.
 */
export function collectRegistry(project: Project, previous: ProjectRegistry): ProjectRegistry {
  const counts = countUsage(project, previous.tag);
  const next = createEmptyRegistry();

  for (const kind of KINDS) {
    const old = previous[kind] ?? {};
    const keys = new Set<string>(counts[kind].keys());
    for (const [key, entry] of Object.entries(old)) {
      if (entry.pinned || (kind === 'tag' && entry.style)) keys.add(key);
    }
    for (const key of [...keys].sort()) {
      const prev = own(old, key);
      const entry: RegistryEntry = { key, kind, usageCount: counts[kind].get(key) ?? 0, pinned: prev?.pinned ?? false };
      if (prev?.label !== undefined) entry.label = prev.label;
      if (prev?.style !== undefined) entry.style = prev.style;
      next[kind][key] = entry;
    }
  }
  return next;
}

/**
 * Post-process hook: runs INSIDE the same recipe as the user's change, so registry updates land
 * in the same undo step. Only entries that actually changed are written, so a no-op mutation
 * produces no patches.
 */
export function syncRegistry(draft: Draft<Project>): void {
  const snapshot = current(draft) as Project;
  const next = collectRegistry(snapshot, snapshot.registry);
  for (const kind of KINDS) {
    const target = draft.registry[kind];
    for (const key of Object.keys(target)) {
      if (!Object.hasOwn(next[kind], key)) delete target[key];
    }
    for (const [key, entry] of Object.entries(next[kind])) {
      if (!deepEqual(own(snapshot.registry[kind], key), entry)) target[key] = entry;
    }
  }
}

/** Entries for autocomplete menus, most used first (ties alphabetical). */
export function listRegistryEntries(registry: ProjectRegistry, kind: RegistryKind): RegistryEntry[] {
  return Object.values(registry[kind]).sort((a, b) => b.usageCount - a.usageCount || a.key.localeCompare(b.key));
}

/* ------------------------------------------------------------------ editing */

/** First src in the project whose registry key matches (so an image entry can be re-applied). */
function findImageSrc(project: Project, key: string): string | undefined {
  for (const object of allObjects(project)) {
    let found: string | undefined;
    visitStyleSlots(object, (slot) => {
      if (slot.kind === 'image' && !found && imageKey(slot.value) === key) found = slot.value;
    });
    if (found) return found;
  }
  return undefined;
}

/**
 * Applies a registry entry to objects of one view:
 *   tag      -> adds the tag
 *   color    -> becomes the main color (node fill / edge line)
 *   gradient -> becomes the main fill (node) or line paint (edge)
 *   font     -> label font family (node label / edge badge label)
 *   image    -> image background (node / edge badge)
 *   dataKey  -> no-op (data keys describe data, they are not styles)
 */
export function applyRegistryEntry(
  draft: Draft<Project>,
  viewId: Id,
  entry: Pick<RegistryEntry, 'kind' | 'key'>,
  targets: ObjectRef[],
): void {
  const view = own(draft.views, viewId);
  if (!view) return;
  const gradient = entry.kind === 'gradient' ? parseGradientKey(entry.key) : null;
  const src = entry.kind === 'image' ? findImageSrc(current(draft) as Project, entry.key) : undefined;

  for (const ref of targets) {
    const object = getObject(view, ref) as Draft<GraphNode> | Draft<GraphEdge> | undefined;
    if (!object) continue;
    // Appearances are sparse: write only the path that changes. An edge's text/image live on its badge.
    const appearance = object.appearance as Record<string, unknown>;
    const shapePrefix = object.kind === 'node' ? '' : 'badge.';

    switch (entry.kind) {
      case 'tag':
        if (!object.tags.includes(entry.key)) object.tags.push(entry.key);
        break;
      case 'color':
        setByPath(appearance, object.kind === 'node' ? 'fill' : 'line.paint', { kind: 'solid', color: entry.key });
        break;
      case 'gradient':
        if (gradient) setByPath(appearance, object.kind === 'node' ? 'fill' : 'line.paint', { kind: 'gradient', gradient: cloneData(gradient) });
        break;
      case 'font':
        setByPath(appearance, `${shapePrefix}label.style.fontFamily`, entry.key);
        break;
      case 'image':
        if (src) setByPath(appearance, `${shapePrefix}image.src`, src);
        break;
      default:
        break;
    }
  }
}

/**
 * Renames a value everywhere it is used:
 *   tag     -> on every object (merged if `to` exists); the registry entry (label, pin, shared style) moves too
 *   color   -> every slot holding an equivalent color: objects, project defaults and tag styles
 *   font    -> every label/button font family (same places)
 *   dataKey -> every key/value data entry
 * Gradients and images have no editable name; use setRegistryLabel for those.
 */
export function renameRegistryEntry(draft: Draft<Project>, kind: RegistryKind, from: string, to: string): void {
  if (from === to || to.trim() === '') return;
  const wanted = kind === 'color' ? normalizeColor(from) : from;

  const renameSlot: SlotVisitor = (slot) => {
    if (slot.kind !== kind || slot.kind === 'gradient') return;
    const matches = kind === 'color' ? normalizeColor(slot.value) === wanted : slot.value === from;
    if (matches) slot.set(to);
  };

  for (const view of Object.values(draft.views)) {
    for (const object of [...Object.values(view.nodes), ...Object.values(view.edges)]) {
      if (kind === 'tag') {
        if (object.tags.includes(from)) {
          const withoutOld = object.tags.filter((t) => t !== from);
          object.tags = withoutOld.includes(to) ? withoutOld : object.tags.map((t) => (t === from ? to : t));
        }
      } else if (kind === 'dataKey') {
        for (const entry of object.data) {
          if (entry.kind === 'keyValue' && Object.hasOwn(entry.pairs, from) && !Object.hasOwn(entry.pairs, to)) {
            const rebuilt: typeof entry.pairs = {};
            for (const [k, v] of Object.entries(entry.pairs)) rebuilt[k === from ? to : k] = v;
            entry.pairs = rebuilt;
          }
        }
      } else if (kind === 'color' || kind === 'font') {
        visitStyleSlots(object, renameSlot);
      }
    }
  }

  if (kind === 'color' || kind === 'font') {
    visitAppearanceSlots('node', draft.settings.defaultNodeAppearance, renameSlot);
    visitAppearanceSlots('edge', draft.settings.defaultEdgeAppearance, renameSlot);
    for (const entry of Object.values(draft.registry.tag)) {
      visitAppearanceSlots('node', entry.style?.node, renameSlot);
      visitAppearanceSlots('edge', entry.style?.edge, renameSlot);
    }
  }

  if (kind === 'tag') {
    const moved = own(draft.registry.tag, from);
    if (moved) {
      const target = own(draft.registry.tag, to);
      if (!target) draft.registry.tag[to] = { ...cloneData(moved), key: to };
      else if (moved.style && !target.style) target.style = cloneData(moved.style);
      delete draft.registry.tag[from]; // otherwise a styled old tag would linger at zero usage
    }
  }
}

export function setRegistryLabel(draft: Draft<Project>, kind: RegistryKind, key: string, label: string | undefined): void {
  const entry = own(draft.registry[kind], key);
  if (entry) entry.label = label;
}

export function setRegistryPinned(draft: Draft<Project>, kind: RegistryKind, key: string, pinned: boolean): void {
  const entry = own(draft.registry[kind], key);
  if (entry) entry.pinned = pinned;
}

/**
 * Sets the shared style of a tag: objects carrying it inherit these values (below their own
 * appearance, above project defaults; see core/appearance/resolve.ts). Creates the entry if the
 * tag is not used anywhere yet.
 */
export function setTagStyle(draft: Draft<Project>, tag: string, style: NonNullable<RegistryEntry['style']>): void {
  const existing = own(draft.registry.tag, tag);
  if (existing) existing.style = cloneData(style);
  else draft.registry.tag[tag] = { key: tag, kind: 'tag', usageCount: 0, pinned: false, style: cloneData(style) };
}
