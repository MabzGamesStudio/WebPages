import type { GraphObject, Id, ObjectRef, Project, TriggerAction, TriggerEvent, TriggerSource } from '../../types';
import { getAdjacentEdges, getAdjacentNodes, getEdgesOfNode, getObject, getView, own } from '../model/queries';
import { buttonEventName, SystemEvents } from './triggerEvents';

export interface ResolvedBinding {
  /** The object that owns the binding (and will be `api.self` for scripts). */
  owner: ObjectRef;
  /** The id of the TriggerDataEntry holding the binding. */
  entryId: Id;
  action: TriggerAction;
}

/** Objects that count as "adjacent" to `ref` (symmetric, never includes `ref` itself). */
export function getAdjacentObjects(project: Project, viewId: Id, ref: ObjectRef): GraphObject[] {
  const view = getView(project, viewId);
  if (!view) return [];
  if (ref.kind === 'node') return [...getAdjacentNodes(view, ref.id), ...getEdgesOfNode(view, ref.id)];

  const edge = own(view.edges, ref.id);
  if (!edge) return [];
  const ends = [...new Set([edge.tail, edge.head])]
    .map((id) => own(view.nodes, id))
    .filter((node): node is NonNullable<typeof node> => node !== undefined);
  return [...ends, ...getAdjacentEdges(view, ref.id)];
}

/**
 * Finds every enabled binding in the event's graph view that should react to `event`, in a
 * stable order (nodes, then edges, each in creation order; entries in their stored order):
 *   global        -> name matches and the event is global (any owner) or self (the emitter only)
 *   click         -> name === "click" and the owner is the clicked object
 *   button        -> name === "button:<buttonId>" and the owner is the object that was clicked
 *   adjacentNode  -> adjacent-scoped event with this name, raised by a node next to the owner
 *   adjacentEdge  -> adjacent-scoped event with this name, raised by an edge next to the owner
 *   viewEnter     -> name === "viewEnter" (every owner in the view)
 * `tags` on an adjacent source narrows it to emitters that carry at least one of those tags.
 */
export function resolveBindings(project: Project, event: TriggerEvent): ResolvedBinding[] {
  const view = getView(project, event.viewId);
  if (!view) return [];

  const scope = event.scope ?? 'global';
  const { objectKind, objectId } = event.origin;
  const origin: ObjectRef | null = objectKind !== undefined && objectId !== undefined ? { kind: objectKind, id: objectId } : null;

  // Adjacency is symmetric, so one lookup around the emitter answers it for every owner.
  let adjacentToOrigin: Set<Id> | null = null;
  const isAdjacentToOrigin = (owner: GraphObject): boolean => {
    if (!origin) return false;
    adjacentToOrigin ??= new Set(getAdjacentObjects(project, view.id, origin).map((o) => o.id));
    return adjacentToOrigin.has(owner.id);
  };
  const isOrigin = (owner: GraphObject): boolean => origin !== null && origin.kind === owner.kind && origin.id === owner.id;

  const matches = (source: TriggerSource, owner: GraphObject): boolean => {
    switch (source.kind) {
      case 'global':
        return event.name === source.event && (scope === 'global' || (scope === 'self' && isOrigin(owner)));
      case 'click':
        return event.name === SystemEvents.click && isOrigin(owner);
      case 'button':
        return event.name === buttonEventName(source.buttonId) && isOrigin(owner);
      case 'viewEnter':
        return event.name === SystemEvents.viewEnter;
      case 'adjacentNode':
      case 'adjacentEdge': {
        if (scope !== 'adjacent' || event.name !== source.event || !origin) return false;
        if (origin.kind !== (source.kind === 'adjacentNode' ? 'node' : 'edge')) return false;
        if (!isAdjacentToOrigin(owner)) return false;
        if (source.tags && source.tags.length > 0) {
          const emitter = getObject(view, origin);
          return emitter !== undefined && emitter.tags.some((tag) => source.tags!.includes(tag));
        }
        return true;
      }
      default:
        return false;
    }
  };

  const resolved: ResolvedBinding[] = [];
  for (const owner of [...Object.values(view.nodes), ...Object.values(view.edges)]) {
    for (const entry of owner.data) {
      if (entry.kind !== 'trigger' || !entry.binding.enabled) continue;
      if (matches(entry.binding.source, owner)) {
        resolved.push({ owner: { kind: owner.kind, id: owner.id }, entryId: entry.id, action: entry.binding.action });
      }
    }
  }
  return resolved;
}

/**
 * Ids of the objects an event reaches, whether or not they have a binding for it. Animations that
 * start `onTrigger` use this (see store/engines.ts):
 *   click / "button:<id>"  -> only the clicked object
 *   viewEnter / viewExit   -> every object of the view
 *   scope self             -> only the emitter
 *   scope adjacent         -> the objects next to the emitter (not the emitter)
 *   scope global (default) -> every object of the view
 * An event whose view is gone, or that is scoped to an emitter which is not in the view, reaches nothing.
 */
export function getEventRecipients(project: Project, event: TriggerEvent): Set<Id> {
  const view = getView(project, event.viewId);
  const recipients = new Set<Id>();
  if (!view) return recipients;

  const everything = (): Set<Id> => new Set([...Object.keys(view.nodes), ...Object.keys(view.edges)]);
  const { objectKind, objectId } = event.origin;
  const emitter = objectKind !== undefined && objectId !== undefined ? getObject(view, { kind: objectKind, id: objectId }) : undefined;

  if (event.name === SystemEvents.viewEnter || event.name === SystemEvents.viewExit) return everything();
  if (event.name === SystemEvents.click || event.name.startsWith(SystemEvents.buttonPrefix)) {
    if (emitter) recipients.add(emitter.id);
    return recipients;
  }

  switch (event.scope) {
    case 'self':
      if (emitter) recipients.add(emitter.id);
      return recipients;
    case 'adjacent':
      if (emitter) for (const object of getAdjacentObjects(project, view.id, { kind: emitter.kind, id: emitter.id })) recipients.add(object.id);
      return recipients;
    default:
      return everything();
  }
}
