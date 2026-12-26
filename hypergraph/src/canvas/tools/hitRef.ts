import type { ObjectRef } from '../../types';
import type { Hit } from '../../core/geometry/hitTest';

/** Screen pixels the pointer may move between press and release and still count as a click. */
export const CLICK_SLOP_PX = 4;

/** The object a hit belongs to: itself for a node or edge, the owner for a button; null for empty space. */
export function hitToRef(hit: Hit): ObjectRef | null {
  if (!hit) return null;
  if (hit.kind === 'button') return { kind: hit.ownerKind, id: hit.ownerId };
  return { kind: hit.kind, id: hit.id };
}

/** "Node 3": the lowest number above every existing "<base> <n>" name, so new objects get names that tell them apart. */
export function nextName(existing: readonly string[], base: string): string {
  let highest = 0;
  const pattern = new RegExp(`^${base.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?: (\\d+))?$`);
  for (const name of existing) {
    const match = pattern.exec(name);
    if (match) highest = Math.max(highest, match[1] ? Number(match[1]) : 1);
  }
  return `${base} ${highest + 1}`;
}
