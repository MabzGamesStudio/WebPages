import type {
  ActiveAnimation,
  AnimatableProperty,
  AnimationDef,
  AnimationOverrides,
  AnimationStart,
  GraphObject,
  Id,
  Project,
} from '../../types';
import { resolveEdgeAppearance, resolveNodeAppearance } from '../appearance/resolve';
import { findObjectById, getView, own } from '../model/queries';
import { isAnimatableProperty, sampleTrack } from './interpolators';

/**
 * Runtime-only animation player. Never writes to the project; it outputs per-object
 * AnimationOverrides each frame, which core/appearance/resolve.ts layers on top of
 * the stored appearance. Play state is NOT part of undo history.
 *
 * Playback rules:
 *  - During `delayMs` the object shows the animation's first pose (so a staggered fade-in does not
 *    flash at full opacity before it starts).
 *  - When an animation finishes it is removed and the object returns to its stored appearance
 *    (no "fill forwards"): the project, not a leftover animation, is the source of truth.
 *  - When several animations drive the same property, the one started last wins.
 *  - `settings.animationsEnabled = false` drops everything and produces no overrides.
 *  - A script can also set a property directly (setProperty). That value stays until stop(object) /
 *    clear(), the object is deleted, or animations are disabled, and any running animation that
 *    drives the same property wins over it.
 */

/* ------------------------------------------------------------ pure sampling */

const nonNegative = (n: number): number => (n > 0 ? n : 0);

/** Iterations that actually run: `once` is always 1; fractional counts end mid-cycle; Infinity = endless. */
function iterationsOf(def: AnimationDef): number {
  if (def.loop === 'once') return 1;
  if (def.iterations === 'infinite') return Infinity;
  return Number.isNaN(def.iterations) ? 1 : Math.max(0, def.iterations);
}

/** Total wall-clock duration including delay and iterations (Infinity when infinite). */
export function totalDurationMs(def: AnimationDef): number {
  const duration = nonNegative(def.durationMs);
  const iterations = iterationsOf(def);
  const running = duration === 0 ? 0 : iterations * duration; // (Infinity x 0 would be NaN)
  return nonNegative(def.delayMs) + running;
}

/**
 * Pure: the property values an animation produces `elapsedMs` after it started, or null once it
 * has finished (or can never run: zero duration / zero iterations). Also used by editor previews
 * to scrub the timeline without touching the engine.
 */
export function sampleAnimation(def: AnimationDef, elapsedMs: number): AnimationOverrides | null {
  const duration = nonNegative(def.durationMs);
  if (duration === 0) return null;
  const iterations = iterationsOf(def); // 0 iterations finish immediately below (cycles >= 0)

  const local = elapsedMs - nonNegative(def.delayMs);
  const cycles = local > 0 ? local / duration : 0; // inside the delay: hold the first pose
  if (cycles >= iterations) return null;

  const iteration = Math.floor(cycles);
  const fraction = cycles - iteration;
  const time = def.loop === 'pingPong' && iteration % 2 === 1 ? 1 - fraction : fraction;

  const out: AnimationOverrides = {};
  for (const track of def.tracks) {
    if (!isAnimatableProperty(track.property)) continue; // hand-edited files can hold anything
    const value = sampleTrack(track.property, track.keyframes, time);
    if (value !== undefined) out[track.property] = value;
  }
  return out;
}

/* ------------------------------------------------------------------- engine */

type StartTrigger = { kind: 'onViewEnter' } | { kind: 'onTrigger'; event: string };

function matchesStart(start: AnimationStart, trigger: StartTrigger): boolean {
  if (start.kind === 'onViewEnter') return trigger.kind === 'onViewEnter';
  if (start.kind === 'onTrigger') return trigger.kind === 'onTrigger' && trigger.event === start.event;
  return false; // 'manual' only starts through play()
}

/** Animations the object ends up with after the cascade (tag styles can define shared ones). */
function animationsOf(object: GraphObject, project: Project): AnimationDef[] {
  return object.kind === 'node'
    ? resolveNodeAppearance(object, project).animations
    : resolveEdgeAppearance(object, project).animations;
}

export class AnimationEngine {
  private active: ActiveAnimation[] = [];
  /** Values set directly by scripts: object id -> property path -> value. Runtime only. */
  private direct = new Map<Id, AnimationOverrides>();

  /** Starts (or restarts) an animation on an object. A restart counts as the latest start. */
  play(objectId: Id, animationId: Id, nowMs: number): void {
    this.active = this.active.filter((a) => !(a.objectId === objectId && a.animationId === animationId));
    this.active.push({ objectId, animationId, startedAtMs: nowMs, pausedAtMs: null });
  }

  /**
   * Stops one animation of an object, or (without an animation id) all of them and every value a
   * script set with setProperty. The object snaps back to its stored look.
   */
  stop(objectId: Id, animationId?: Id): void {
    this.active = this.active.filter((a) => !this.matches(a, objectId, animationId));
    if (animationId === undefined) this.direct.delete(objectId);
  }

  /**
   * Shows `value` for one appearance property of an object until it is stopped (see class notes).
   * The value is checked when it is applied, so one of the wrong type is simply ignored.
   */
  setProperty(objectId: Id, property: AnimatableProperty, value: unknown): void {
    this.direct.set(objectId, { ...this.direct.get(objectId), [property]: value });
  }

  /** Freezes the current pose. No effect on animations that are already paused. */
  pause(objectId: Id, nowMs: number, animationId?: Id): void {
    this.active = this.active.map((a) =>
      this.matches(a, objectId, animationId) && a.pausedAtMs === null ? { ...a, pausedAtMs: nowMs } : a,
    );
  }

  /** Continues from the frozen pose: the paused time does not count towards the animation. */
  resume(objectId: Id, nowMs: number, animationId?: Id): void {
    this.active = this.active.map((a) =>
      this.matches(a, objectId, animationId) && a.pausedAtMs !== null
        ? { ...a, startedAtMs: a.startedAtMs + (nowMs - a.pausedAtMs), pausedAtMs: null }
        : a,
    );
  }

  /**
   * Starts every animation whose `start` matches (onViewEnter, onTrigger:<event>) on the objects of
   * one view. `objectIds` limits it to those objects (the trigger wiring passes the objects the
   * event reaches); omit it to consider every object in the view.
   */
  startMatching(
    project: Project,
    viewId: Id,
    trigger: StartTrigger,
    nowMs: number,
    objectIds?: ReadonlySet<Id>,
  ): void {
    if (!project.settings.animationsEnabled) return;
    const view = getView(project, viewId);
    if (!view) return;
    for (const object of [...Object.values(view.nodes), ...Object.values(view.edges)]) {
      if (objectIds && !objectIds.has(object.id)) continue;
      for (const def of animationsOf(object, project)) {
        if (matchesStart(def.start, trigger)) this.play(object.id, def.id, nowMs);
      }
    }
  }

  /** Drops everything playing on the objects of a view, and the values scripts set on them (called when the user navigates away). */
  stopInView(project: Project, viewId: Id): void {
    const view = getView(project, viewId);
    if (!view) return;
    const inView = (id: Id): boolean => own(view.nodes, id) !== undefined || own(view.edges, id) !== undefined;
    this.active = this.active.filter((a) => !inView(a.objectId));
    for (const id of [...this.direct.keys()]) if (inView(id)) this.direct.delete(id);
  }

  /**
   * Advances all playing animations and returns overrides keyed by object id. Finished animations,
   * and animations whose object or definition no longer exists, are removed here.
   */
  tick(project: Project, nowMs: number): Map<Id, AnimationOverrides> {
    const result = new Map<Id, AnimationOverrides>();
    if (!project.settings.animationsEnabled) {
      this.active = [];
      this.direct.clear();
      return result;
    }

    for (const [objectId, values] of [...this.direct]) {
      if (findObjectById(project, objectId)) result.set(objectId, { ...values });
      else this.direct.delete(objectId);
    }

    const stillActive: ActiveAnimation[] = [];
    for (const animation of this.active) {
      const found = findObjectById(project, animation.objectId);
      const def = found && animationsOf(found.object, project).find((d) => d.id === animation.animationId);
      if (!def) continue;

      const clock = animation.pausedAtMs ?? nowMs;
      const sampled = sampleAnimation(def, clock - animation.startedAtMs); // negative = not started yet
      if (sampled === null) continue;

      stillActive.push(animation);
      if (Object.keys(sampled).length > 0) {
        result.set(animation.objectId, { ...result.get(animation.objectId), ...sampled });
      }
    }
    this.active = stillActive;
    return result;
  }

  /** True while anything is playing; lets the render loop go idle when static. */
  isAnimating(): boolean {
    return this.active.some((a) => a.pausedAtMs === null);
  }

  clear(): void {
    this.active = [];
    this.direct.clear();
  }

  private matches(a: ActiveAnimation, objectId: Id, animationId?: Id): boolean {
    return a.objectId === objectId && (animationId === undefined || a.animationId === animationId);
  }
}
