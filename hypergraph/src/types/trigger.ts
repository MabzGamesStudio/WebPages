import type { Id, JsonValue, ObjectKind } from './common';

/**
 * What causes a binding to fire. Matching rules live in core/triggers/triggerResolver.ts.
 *
 *  - global:       a named project-wide event (e.g. "reset", "tick")
 *  - adjacentNode: a node connected to this object emitted `event`
 *  - adjacentEdge: an edge connected to this object emitted `event`
 *  - button:       one of this object's buttons was clicked
 *  - click:        the user clicked this object
 *  - viewEnter:    the graph view containing this object became active
 */
export type TriggerSource =
  | { kind: 'global'; event: string }
  | { kind: 'adjacentNode'; event: string; tags?: string[] }
  | { kind: 'adjacentEdge'; event: string; tags?: string[] }
  | { kind: 'button'; buttonId: Id }
  | { kind: 'click' }
  | { kind: 'viewEnter' };

export type TriggerAction =
  | { kind: 'runScript'; scriptEntryId: Id; args?: Record<string, JsonValue> }
  | { kind: 'emit'; event: string; scope: 'global' | 'self' | 'adjacent'; payload?: JsonValue }
  | { kind: 'playAnimation'; animationId: Id }
  | { kind: 'enterSubgraph' };

export interface TriggerBinding {
  source: TriggerSource;
  action: TriggerAction;
  enabled: boolean;
}

export type TriggerOriginKind = 'user' | 'button' | 'script' | 'system';

/** A single dispatched event travelling through the TriggerEngine. */
export interface TriggerEvent {
  name: string;
  origin: {
    kind: TriggerOriginKind;
    objectKind?: ObjectKind;
    objectId?: Id;
  };
  /** The graph view in which the event was raised. */
  viewId: Id;
  /**
   * Who may receive the event (see core/triggers/triggerResolver.ts). Absent means 'global'.
   *  - global:   every `global` binding with this event name in the view
   *  - self:     only `global` bindings owned by the emitting object
   *  - adjacent: only `adjacentNode` / `adjacentEdge` bindings of objects next to the emitter
   * `click`, `button` and `viewEnter` bindings ignore the scope.
   */
  scope?: 'global' | 'self' | 'adjacent';
  payload?: JsonValue;
  /** Chain depth, used to stop infinite trigger loops (ProjectSettings.maxTriggerDepth). */
  depth: number;
}
