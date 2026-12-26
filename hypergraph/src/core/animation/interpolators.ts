import type {
  AnimatableProperty,
  ColorString,
  GradientSpec,
  GradientStop,
  Keyframe,
  LinePaint,
} from '../../types';
import { formatColor, lerpColor, parseColor } from '../../utils/color';
import { isPlainObject } from '../../utils/deepMerge';
import { lerp } from '../../utils/math';
import { applyEasing } from './easing';

/**
 * How each animatable property is blended. Typed as a full Record so adding a property to
 * AnimatableProperty fails to compile until it is classified here.
 *   number   -> numeric lerp
 *   size     -> {w,h} component-wise lerp
 *   vec      -> {x,y} component-wise lerp
 *   color    -> lerp in RGBA
 *   paint    -> solid / gradient / alongPath (see interpolatePaint)
 *   discrete -> no meaningful in-between (text, image sources): flips halfway through the segment
 *               (the `step` easing holds the old value until the next keyframe instead)
 */
type ValueKind = 'number' | 'size' | 'vec' | 'color' | 'paint' | 'discrete';

const VALUE_KIND: Record<AnimatableProperty, ValueKind> = {
  opacity: 'number',
  size: 'size',
  offset: 'vec',
  fill: 'paint',
  'stroke.paint': 'paint',
  'stroke.width': 'number',
  'shadow.color': 'color',
  'shadow.blur': 'number',
  'image.src': 'discrete',
  'image.opacity': 'number',
  'label.template': 'discrete',
  'label.style.color': 'color',
  'label.style.fontSize': 'number',
  'line.paint': 'paint',
  'line.width': 'number',
  'line.dashOffset': 'number',
  'tailHead.size': 'number',
  'headHead.size': 'number',
  'badge.fill': 'paint',
  'badge.size': 'size',
  'badge.label.template': 'discrete',
  'badge.image.src': 'discrete',
};

/** True for the closed set of properties a track may drive (project files can contain anything). */
export function isAnimatableProperty(property: string): property is AnimatableProperty {
  return Object.hasOwn(VALUE_KIND, property);
}

/* ------------------------------------------------------------------ helpers */

function isFiniteNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value);
}

function discrete(from: unknown, to: unknown, t: number): unknown {
  return t < 0.5 ? from : to;
}

function readPair<K extends string>(value: unknown, a: K, b: K): Record<K, number> | null {
  if (!isPlainObject(value) || !isFiniteNumber(value[a]) || !isFiniteNumber(value[b])) return null;
  return { [a]: value[a], [b]: value[b] } as Record<K, number>;
}

/* -------------------------------------------------------------------- paints */

function isStops(value: unknown): value is GradientStop[] {
  return (
    Array.isArray(value) &&
    value.length > 0 &&
    value.every((s) => isPlainObject(s) && isFiniteNumber(s.offset) && typeof s.color === 'string')
  );
}

function readGradient(value: unknown): GradientSpec | null {
  if (!isPlainObject(value) || !isStops(value.stops)) return null;
  if (value.kind === 'linear') {
    return isFiniteNumber(value.angleDeg) ? { kind: 'linear', angleDeg: value.angleDeg, stops: value.stops } : null;
  }
  if (value.kind === 'radial') {
    const center = readPair(value.center, 'x', 'y');
    return center && isFiniteNumber(value.radius) ? { kind: 'radial', center, radius: value.radius, stops: value.stops } : null;
  }
  return null;
}

/** Validates an untrusted paint value; null when it is not a well-formed Paint / LinePaint. */
function readPaint(value: unknown): LinePaint | null {
  if (!isPlainObject(value)) return null;
  switch (value.kind) {
    case 'none':
      return { kind: 'none' };
    case 'solid':
      return typeof value.color === 'string' ? { kind: 'solid', color: value.color } : null;
    case 'alongPath':
      return isStops(value.stops) ? { kind: 'alongPath', stops: value.stops } : null;
    case 'gradient': {
      const gradient = readGradient(value.gradient);
      return gradient ? { kind: 'gradient', gradient } : null;
    }
    default:
      return null;
  }
}

function transparent(color: ColorString): ColorString {
  const parsed = parseColor(color);
  return parsed ? formatColor({ ...parsed, a: 0 }) : color;
}

/** Color of a gradient at `offset` (stops need not be sorted; ends are clamped). */
function colorAt(stops: GradientStop[], offset: number): ColorString {
  const sorted = [...stops].sort((a, b) => a.offset - b.offset);
  const index = sorted.findIndex((s) => offset <= s.offset);
  if (index === -1) return sorted[sorted.length - 1].color;
  if (index === 0) return sorted[0].color;
  const prev = sorted[index - 1];
  const next = sorted[index];
  return lerpColor(prev.color, next.color, (offset - prev.offset) / (next.offset - prev.offset));
}

/**
 * Blends two stop lists. Equal lengths pair up by index. Otherwise the shorter list is
 * resampled at the longer list's offsets first, so a 2-stop gradient can grow into a 4-stop one.
 */
function lerpStops(a: GradientStop[], b: GradientStop[], t: number): GradientStop[] {
  const count = Math.max(a.length, b.length);
  const from = a.length === count ? a : b.map((s) => ({ offset: s.offset, color: colorAt(a, s.offset) }));
  const to = b.length === count ? b : a.map((s) => ({ offset: s.offset, color: colorAt(b, s.offset) }));
  return from.map((s, i) => ({ offset: lerp(s.offset, to[i].offset, t), color: lerpColor(s.color, to[i].color, t) }));
}

function lerpGradient(a: GradientSpec, b: GradientSpec, t: number): GradientSpec | null {
  if (a.kind === 'linear' && b.kind === 'linear') {
    // Plain lerp (no shortest-arc wrap): 0 -> 360 is one full turn, which authors can rely on.
    return { kind: 'linear', angleDeg: lerp(a.angleDeg, b.angleDeg, t), stops: lerpStops(a.stops, b.stops, t) };
  }
  if (a.kind === 'radial' && b.kind === 'radial') {
    return {
      kind: 'radial',
      center: { x: lerp(a.center.x, b.center.x, t), y: lerp(a.center.y, b.center.y, t) },
      radius: lerp(a.radius, b.radius, t),
      stops: lerpStops(a.stops, b.stops, t),
    };
  }
  return null;
}

type FlatPaint = { kind: 'none' } | { kind: 'solid'; color: ColorString };
type StopPaint = Extract<LinePaint, { kind: 'gradient' | 'alongPath' }>;

/** Rewrites `none` / `solid` as a gradient shaped like `target`, so the two can be blended stop by stop. */
function lift(flat: FlatPaint, target: StopPaint): StopPaint {
  const recolor = (stops: GradientStop[]): GradientStop[] =>
    stops.map((s) => ({ offset: s.offset, color: flat.kind === 'solid' ? flat.color : transparent(s.color) }));
  if (target.kind === 'alongPath') return { kind: 'alongPath', stops: recolor(target.stops) };
  return { kind: 'gradient', gradient: { ...target.gradient, stops: recolor(target.gradient.stops) } };
}

/**
 * none <-> solid fades through transparency; solid/none <-> gradient fades by lifting the flat paint
 * to the same gradient; two gradients of the same kind blend stop by stop. Anything else (linear vs
 * radial, gradient vs alongPath) has no sensible in-between: null = caller flips instead.
 */
function interpolatePaint(from: LinePaint, to: LinePaint, t: number): LinePaint | null {
  if (from.kind === 'none' && to.kind === 'none') return from;
  if (from.kind === 'solid' && to.kind === 'solid') return { kind: 'solid', color: lerpColor(from.color, to.color, t) };
  if (from.kind === 'alongPath' && to.kind === 'alongPath') return { kind: 'alongPath', stops: lerpStops(from.stops, to.stops, t) };
  if (from.kind === 'gradient' && to.kind === 'gradient') {
    const gradient = lerpGradient(from.gradient, to.gradient, t);
    return gradient ? { kind: 'gradient', gradient } : null;
  }

  const fromFlat = from.kind === 'none' || from.kind === 'solid';
  const toFlat = to.kind === 'none' || to.kind === 'solid';
  if (fromFlat && toFlat) {
    // none <-> solid (the equal-kind pairs returned above)
    const color = from.kind === 'solid' ? from.color : (to as { color: ColorString }).color;
    return { kind: 'solid', color: from.kind === 'none' ? lerpColor(transparent(color), color, t) : lerpColor(color, transparent(color), t) };
  }
  if (fromFlat && !toFlat) return interpolatePaint(lift(from, to), to, t);
  if (!fromFlat && toFlat) return interpolatePaint(from, lift(to, from), t);
  return null;
}

/* --------------------------------------------------------------- public API */

/**
 * Interpolates between two keyframe values depending on the property's value type (see VALUE_KIND).
 * `t` is eased progress in [0,1]: <= 0 returns `from` and >= 1 returns `to` untouched, so keyframe
 * values pass through exactly as authored. Values that do not fit the property (wrong type,
 * malformed paint) flip halfway instead of throwing, so a bad keyframe cannot break a frame.
 */
export function interpolateValue(property: AnimatableProperty, from: unknown, to: unknown, t: number): unknown {
  if (!(t > 0)) return from;
  if (t >= 1) return to;

  switch (VALUE_KIND[property]) {
    case 'number':
      return isFiniteNumber(from) && isFiniteNumber(to) ? lerp(from, to, t) : discrete(from, to, t);
    case 'size': {
      const a = readPair(from, 'w', 'h');
      const b = readPair(to, 'w', 'h');
      return a && b ? { w: lerp(a.w, b.w, t), h: lerp(a.h, b.h, t) } : discrete(from, to, t);
    }
    case 'vec': {
      const a = readPair(from, 'x', 'y');
      const b = readPair(to, 'x', 'y');
      return a && b ? { x: lerp(a.x, b.x, t), y: lerp(a.y, b.y, t) } : discrete(from, to, t);
    }
    case 'color':
      return typeof from === 'string' && typeof to === 'string' ? lerpColor(from, to, t) : discrete(from, to, t);
    case 'paint': {
      const a = readPaint(from);
      const b = readPaint(to);
      return (a && b && interpolatePaint(a, b, t)) || discrete(from, to, t);
    }
    default:
      return discrete(from, to, t);
  }
}

/**
 * Samples one track at normalized iteration time `time`. Keyframes may come in any order; before
 * the first and after the last the end values hold. Each segment is eased with the EARLIER
 * keyframe's easing. Two keyframes at the same time make a hard jump (the later one wins).
 * Returns undefined for a track without usable keyframes.
 */
export function sampleTrack(property: AnimatableProperty, keyframes: Keyframe[], time: number): unknown {
  const frames = keyframes.filter((k) => Number.isFinite(k.time)).sort((a, b) => a.time - b.time);
  if (frames.length === 0) return undefined;

  const x = Number.isNaN(time) ? 0 : time;
  if (x <= frames[0].time) return frames[0].value;

  let index = frames.length - 1; // last keyframe at or before x
  while (frames[index].time > x) index -= 1;
  const prev = frames[index];
  if (index === frames.length - 1) return prev.value;

  const next = frames[index + 1];
  const local = (x - prev.time) / (next.time - prev.time);
  return interpolateValue(property, prev.value, next.value, applyEasing(prev.easing, local));
}
