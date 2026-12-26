/**
 * ONE traversal that knows where an object stores colors, gradients, fonts and images. The
 * registry (collect / rename / apply) is built on it so the three can never disagree about which
 * fields count. Add a new styled field here and the registry picks it up automatically.
 *
 * Appearances are SPARSE (they only hold explicit overrides), and tag styles are partial too, so
 * every visitor tolerates missing branches. Slots work on plain objects (read) and Immer drafts
 * (read + `set`).
 */
import type {
  ButtonConfig,
  DeepPartial,
  GradientSpec,
  GradientStop,
  GraphEdge,
  GraphNode,
  LinePaint,
  Paint,
  PartialEdgeAppearance,
  PartialNodeAppearance,
  ShapeAppearance,
} from '../../types';
import { normalizeColor } from '../../utils/color';

export type StyleSlot =
  | { kind: 'color'; value: string; set(next: string): void }
  | { kind: 'font'; value: string; set(next: string): void }
  | { kind: 'image'; value: string; set(next: string): void }
  /** Read-only: `value` is the canonical gradient key (see gradientKey). */
  | { kind: 'gradient'; value: string };

export type SlotVisitor = (slot: StyleSlot) => void;

type AlongPath = { kind: 'alongPath'; stops: GradientStop[] };

function stopsKey(stops: GradientStop[]): unknown[] {
  return stops.map((s) => [s.offset, normalizeColor(s.color)]);
}

/** Canonical, order-stable string for a gradient; equal gradients (colors normalized) share a key. */
export function gradientKey(gradient: GradientSpec | AlongPath): string {
  if (gradient.kind === 'linear') return JSON.stringify(['linear', gradient.angleDeg, stopsKey(gradient.stops)]);
  if (gradient.kind === 'radial') {
    return JSON.stringify(['radial', gradient.center.x, gradient.center.y, gradient.radius, stopsKey(gradient.stops)]);
  }
  return JSON.stringify(['alongPath', stopsKey(gradient.stops)]);
}

/** Inverse of gradientKey for linear/radial gradients (used when applying a registry gradient). */
export function parseGradientKey(key: string): GradientSpec | null {
  try {
    const parsed = JSON.parse(key) as unknown[];
    const toStops = (raw: unknown): GradientStop[] => (raw as Array<[number, string]>).map(([offset, color]) => ({ offset, color }));
    if (parsed[0] === 'linear') return { kind: 'linear', angleDeg: parsed[1] as number, stops: toStops(parsed[2]) };
    if (parsed[0] === 'radial') {
      return { kind: 'radial', center: { x: parsed[1] as number, y: parsed[2] as number }, radius: parsed[3] as number, stops: toStops(parsed[4]) };
    }
  } catch {
    /* fall through */
  }
  return null;
}

/* ------------------------------------------------------------------ helpers */

/** Visits `holder[key]` when it is a non-empty string. */
function stringSlot(kind: 'color' | 'font' | 'image', holder: object | undefined, key: string, visit: SlotVisitor): void {
  if (!holder) return;
  const record = holder as Record<string, unknown>;
  const value = record[key];
  if (typeof value !== 'string' || value === '') return;
  visit({ kind, value, set: (next) => { record[key] = next; } });
}

type PartialStops = Array<DeepPartial<GradientStop>> | undefined;

function completeStops(stops: PartialStops): stops is GradientStop[] {
  return Array.isArray(stops) && stops.every((s) => typeof s?.offset === 'number' && typeof s.color === 'string');
}

function visitStops(stops: PartialStops, visit: SlotVisitor): void {
  if (!Array.isArray(stops)) return;
  for (const stop of stops) stringSlot('color', stop, 'color', visit);
}

/** Registers a gradient only when it is complete (tag styles may hold partial ones). */
function visitGradient(gradient: DeepPartial<GradientSpec> | undefined, visit: SlotVisitor): void {
  if (!gradient || !completeStops(gradient.stops)) return;
  if (gradient.kind === 'linear' && typeof gradient.angleDeg === 'number') {
    visit({ kind: 'gradient', value: gradientKey(gradient as GradientSpec) });
  } else if (
    gradient.kind === 'radial' &&
    typeof gradient.radius === 'number' &&
    typeof gradient.center?.x === 'number' &&
    typeof gradient.center.y === 'number'
  ) {
    visit({ kind: 'gradient', value: gradientKey(gradient as GradientSpec) });
  }
}

function visitPaint(paint: DeepPartial<Paint | LinePaint> | undefined, visit: SlotVisitor): void {
  if (!paint) return;
  if (paint.kind === 'solid') {
    stringSlot('color', paint, 'color', visit);
  } else if (paint.kind === 'gradient') {
    visitGradient((paint as { gradient?: DeepPartial<GradientSpec> }).gradient, visit);
    visitStops((paint as { gradient?: { stops?: PartialStops } }).gradient?.stops, visit);
  } else if (paint.kind === 'alongPath') {
    const stops = (paint as { stops?: PartialStops }).stops;
    if (completeStops(stops)) visit({ kind: 'gradient', value: gradientKey({ kind: 'alongPath', stops }) });
    visitStops(stops, visit);
  }
}

function visitShape(shape: DeepPartial<ShapeAppearance> | undefined, visit: SlotVisitor): void {
  if (!shape) return;
  visitPaint(shape.fill, visit);
  visitPaint(shape.stroke?.paint, visit);
  stringSlot('color', shape.shadow, 'color', visit);
  stringSlot('color', shape.label?.style, 'color', visit);
  stringSlot('font', shape.label?.style, 'fontFamily', visit);
  stringSlot('image', shape.image, 'src', visit);
}

function visitButton(button: ButtonConfig, visit: SlotVisitor): void {
  visitPaint(button.fill, visit);
  stringSlot('color', button.textStyle, 'color', visit);
  stringSlot('font', button.textStyle, 'fontFamily', visit);
}

/* ------------------------------------------------------------------ public */

/**
 * Calls `visit` for every style slot of an appearance. Used for stored object appearances,
 * shared tag styles and the project defaults alike (all of them may be partial).
 */
export function visitAppearanceSlots(
  kind: 'node' | 'edge',
  appearance: PartialNodeAppearance | PartialEdgeAppearance | undefined,
  visit: SlotVisitor,
): void {
  if (!appearance) return;
  if (kind === 'node') {
    visitShape(appearance as PartialNodeAppearance, visit);
    return;
  }
  const edge = appearance as PartialEdgeAppearance;
  visitPaint(edge.line?.paint, visit);
  stringSlot('color', edge.line?.shadow, 'color', visit);
  visitPaint(edge.tailHead?.fill, visit);
  visitPaint(edge.headHead?.fill, visit);
  visitShape(edge.badge, visit);
}

/** Calls `visit` for every style slot on a node or edge (its stored appearance + buttons). */
export function visitStyleSlots(object: GraphNode | GraphEdge, visit: SlotVisitor): void {
  visitAppearanceSlots(object.kind, object.appearance, visit);
  for (const button of object.buttons) visitButton(button, visit);
}
