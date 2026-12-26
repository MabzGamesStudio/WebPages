import type { Id } from './common';

export type EasingName =
  | 'linear'
  | 'easeIn'
  | 'easeOut'
  | 'easeInOut'
  | 'step' // hold previous keyframe value until the next one (use for text / image swaps)
  | 'bounce';

/**
 * Appearance property paths an animation track may drive.
 * Node paths are relative to NodeAppearance, edge paths to EdgeAppearance
 * (the edge badge is addressed as "badge.<path>").
 */
export type AnimatableProperty =
  | 'opacity'
  | 'size'
  | 'offset'
  | 'fill' // solid color or gradient (interpolated stop-by-stop)
  | 'stroke.paint'
  | 'stroke.width'
  | 'shadow.color'
  | 'shadow.blur'
  | 'image.src' // crossfade or step
  | 'image.opacity'
  | 'label.template' // text swaps
  | 'label.style.color'
  | 'label.style.fontSize'
  | 'line.paint' // edge only; includes along-path gradients
  | 'line.width'
  | 'line.dashOffset'
  | 'tailHead.size'
  | 'headHead.size'
  | 'badge.fill'
  | 'badge.size'
  | 'badge.label.template'
  | 'badge.image.src';

export interface Keyframe {
  /** Normalized time in [0, 1] within one iteration. */
  time: number;
  value: unknown;
  /** Easing used when interpolating from this keyframe to the next. */
  easing: EasingName;
}

export interface AnimationTrack {
  id: Id;
  property: AnimatableProperty;
  keyframes: Keyframe[];
}

export type AnimationLoop = 'once' | 'loop' | 'pingPong';

export type AnimationStart =
  | { kind: 'manual' } // only via script / UI
  | { kind: 'onViewEnter' } // when the graph view containing the object is shown
  | { kind: 'onTrigger'; event: string }; // when a TriggerEvent with this name reaches the object

export interface AnimationDef {
  id: Id;
  name: string;
  durationMs: number;
  delayMs: number;
  loop: AnimationLoop;
  /** Number of iterations, or 'infinite'. Ignored when loop === 'once'. */
  iterations: number | 'infinite';
  start: AnimationStart;
  tracks: AnimationTrack[];
}

/** Sampled output of running animations: property path -> value. Never persisted. */
export type AnimationOverrides = Record<string, unknown>;

/** Runtime-only playback record. Never persisted. */
export interface ActiveAnimation {
  objectId: Id;
  animationId: Id;
  /** Clock value (ms) at which playback began; shifted forward by the paused time on resume. */
  startedAtMs: number;
  /** Clock value at which playback was paused; null while playing. */
  pausedAtMs: number | null;
}
