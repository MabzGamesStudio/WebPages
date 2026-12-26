import type { Id, JsonValue, ObjectRef, TriggerEvent } from '../../types';

/** Reserved event names raised by the editor itself. */
export const SystemEvents = {
  click: 'click',
  viewEnter: 'viewEnter',
  viewExit: 'viewExit',
  /** Raised on the clicked object; ButtonConfig ids are appended: "button:<id>". */
  buttonPrefix: 'button:',
} as const;

export type EmitScope = NonNullable<TriggerEvent['scope']>;

export function buttonEventName(buttonId: Id): string {
  return `${SystemEvents.buttonPrefix}${buttonId}`;
}

export function createUserEvent(name: string, viewId: Id, origin?: ObjectRef): TriggerEvent {
  return {
    name,
    viewId,
    depth: 0,
    origin: { kind: 'user', objectKind: origin?.kind, objectId: origin?.id },
  };
}

export function createSystemEvent(name: string, viewId: Id): TriggerEvent {
  return { name, viewId, depth: 0, origin: { kind: 'system' } };
}

/**
 * The event raised by a script or an `emit` action while `parent` is being handled. It stays in
 * the parent's view and is one step deeper in the chain (see ProjectSettings.maxTriggerDepth).
 */
export function createChildEvent(
  parent: TriggerEvent,
  name: string,
  scope: EmitScope,
  emitter: ObjectRef,
  payload?: JsonValue,
): TriggerEvent {
  const event: TriggerEvent = {
    name,
    viewId: parent.viewId,
    depth: parent.depth + 1,
    origin: { kind: 'script', objectKind: emitter.kind, objectId: emitter.id },
    scope,
  };
  if (payload !== undefined) event.payload = payload;
  return event;
}
