import type { ObjectRef, Project, TriggerEvent, JsonValue } from '../../types';
import { Emitter } from '../../utils/events';
import { createChildEvent, type EmitScope } from './triggerEvents';
import { resolveBindings, type ResolvedBinding } from './triggerResolver';

export interface TriggerLogEntry {
  timestamp: number;
  event: TriggerEvent;
  /** Every binding that was run for this event (including ones that failed). */
  fired: ResolvedBinding[];
  error?: string;
}

/** Everything the engine needs from the outside world; keeps it testable and mode-agnostic. */
export interface TriggerEngineDeps {
  /** The project to resolve bindings against (real project in edit mode, sandbox in view mode). */
  getProject(): Project;
  /** Executes one resolved binding (runs the script / emits / plays animation / navigates). May throw. */
  execute(binding: ResolvedBinding, event: TriggerEvent): void;
  /** Wraps a whole trigger cascade in one undo step on the active history. */
  runInTransaction<T>(label: string, fn: () => T): T;
  /**
   * Called once for every event that is delivered (not for one dropped by a limit), before its
   * bindings run: the app starts `onTrigger` animations here. A throw is logged and does not stop
   * the bindings.
   */
  onEvent?(event: TriggerEvent, project: Project): void;
  /** Injectable clock (tests). */
  now?: () => number;
}

/** Hard stop for one cascade, however wide it fans out (depth alone does not bound a wide tree). */
export const MAX_EVENTS_PER_CASCADE = 1000;

const FALLBACK_MAX_DEPTH = 32;

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/**
 * Dispatches TriggerEvents. Flow:
 *   dispatch(event) -> resolveBindings -> execute each binding. Events raised while handling an
 *   event (scripts, emit actions) are queued and handled after the current event, in order, so
 *   the cascade is breadth-first and never nests deeper than one call.
 *
 * - The outermost dispatch opens one history transaction: the entire cascade is one undo step.
 * - An event more than settings.maxTriggerDepth hops away from the first one is not delivered
 *   (0 means: only the first event runs, nothing cascades). At most MAX_EVENTS_PER_CASCADE
 *   events are handled per cascade.
 * - A binding that throws is recorded in the log and does not stop the other bindings or events.
 */
export class TriggerEngine {
  readonly log = new Emitter<TriggerLogEntry>();

  private queue: TriggerEvent[] = [];
  private running = false;
  private currentDepth = 0;

  constructor(private deps: TriggerEngineDeps) {}

  setDeps(deps: TriggerEngineDeps): void {
    this.deps = deps;
  }

  dispatch(event: TriggerEvent): void {
    if (this.running) {
      // Raised from inside a handler: never restart the chain at depth 0 (viewEnter -> enter -> viewEnter...).
      this.queue.push({ ...event, depth: Math.max(event.depth, this.currentDepth + 1) });
      return;
    }
    this.runCascade(event);
  }

  /** Raised by scripts and `emit` actions while `parent` is being handled (depth + 1, same view). */
  emitFrom(parent: TriggerEvent, name: string, scope: EmitScope, emitter: ObjectRef, payload?: JsonValue): void {
    this.dispatch(createChildEvent(parent, name, scope, emitter, payload));
  }

  private runCascade(first: TriggerEvent): void {
    this.running = true;
    this.queue = [first];
    try {
      this.deps.runInTransaction(`Trigger: ${first.name}`, () => {
        let handled = 0;
        while (this.queue.length > 0) {
          const event = this.queue.shift()!;
          handled += 1;
          if (handled > MAX_EVENTS_PER_CASCADE) {
            this.record(event, [], `Too many events in one cascade (limit ${MAX_EVENTS_PER_CASCADE}); the rest were dropped`);
            this.queue = [];
            break;
          }
          this.currentDepth = event.depth;
          this.handle(event);
        }
      });
    } finally {
      this.running = false;
      this.queue = [];
      this.currentDepth = 0;
    }
  }

  private handle(event: TriggerEvent): void {
    const project = this.deps.getProject();
    const limit = Number.isFinite(project.settings.maxTriggerDepth) ? project.settings.maxTriggerDepth : FALLBACK_MAX_DEPTH;
    if (event.depth > limit) {
      this.record(event, [], `Trigger depth limit (${limit}) reached; "${event.name}" was not delivered`);
      return;
    }

    let bindings: ResolvedBinding[];
    try {
      bindings = resolveBindings(project, event);
    } catch (error) {
      this.record(event, [], messageOf(error));
      return;
    }

    const fired: ResolvedBinding[] = [];
    const errors: string[] = [];
    try {
      this.deps.onEvent?.(event, project);
    } catch (error) {
      errors.push(messageOf(error));
    }
    for (const binding of bindings) {
      fired.push(binding);
      try {
        this.deps.execute(binding, event);
      } catch (error) {
        errors.push(messageOf(error));
      }
    }
    this.record(event, fired, errors.length > 0 ? errors.join('; ') : undefined);
  }

  private record(event: TriggerEvent, fired: ResolvedBinding[], error?: string): void {
    const entry: TriggerLogEntry = { timestamp: this.deps.now?.() ?? Date.now(), event, fired };
    if (error !== undefined) entry.error = error;
    try {
      this.log.emit(entry);
    } catch {
      // A broken log listener must not break the cascade.
    }
  }
}
