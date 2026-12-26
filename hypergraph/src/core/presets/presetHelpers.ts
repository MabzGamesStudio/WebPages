import type { EdgeGeometry, GraphEdge, GraphNode, PresetConfig, PresetFieldSchema, Vec2 } from '../../types';
import { createEdgeBetween, createNode } from '../model/factories';

/**
 * Building blocks shared by the presets. Everything here is pure: it returns brand-new objects
 * (fresh ids, no shared arrays or appearance objects between two nodes) and never mutates input.
 */

/* ------------------------------------------------------------ node and edge */

/** A new node at `position` named `name`. `init` overrides any other field (tags, appearance, data...). */
export function presetNode(position: Vec2, name: string, init: Partial<GraphNode> = {}): GraphNode {
  return createNode({ x: position.x, y: position.y }, { name, ...init });
}

/**
 * A new directed edge `tail -> head`, named "<tail> → <head>" unless `init.name` says otherwise.
 * Its badge position is the midpoint of the two nodes AS THEY ARE NOW, so build edges after the
 * final node positions are known.
 */
export function presetEdge(tail: GraphNode, head: GraphNode, init: Partial<GraphEdge> = {}): GraphEdge {
  return createEdgeBetween(tail, head, { name: `${tail.name} → ${head.name}`, ...init });
}

/* ------------------------------------------------------------------- layout */

/** Shifts `points` so the CENTER of their bounding box sits at `origin`. Returns new points. */
export function centeredPositions(points: readonly Vec2[], origin: Vec2): Vec2[] {
  if (points.length === 0) return [];
  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;
  for (const { x, y } of points) {
    minX = Math.min(minX, x);
    maxX = Math.max(maxX, x);
    minY = Math.min(minY, y);
    maxY = Math.max(maxY, y);
  }
  const dx = origin.x - (minX + maxX) / 2;
  const dy = origin.y - (minY + maxY) / 2;
  return points.map(({ x, y }) => ({ x: x + dx, y: y + dy }));
}

const lerp = (a: Vec2, b: Vec2, t: number): Vec2 => ({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t });

/**
 * A bezier edge whose control points sit at fraction `t1` / `t2` of the way from `from` to `to`,
 * both pushed by `offset` (world units, screen axes: +y is down). The defaults (0 and 1) give a
 * U-shaped arc that leaves and arrives perpendicular to the chord; (1/3, 2/3) a gentle bow.
 */
export function bezierVia(from: Vec2, to: Vec2, offset: Vec2, t1 = 0, t2 = 1): Extract<EdgeGeometry, { kind: 'bezier' }> {
  const a = lerp(from, to, t1);
  const b = lerp(from, to, t2);
  return { kind: 'bezier', c1: { x: a.x + offset.x, y: a.y + offset.y }, c2: { x: b.x + offset.x, y: b.y + offset.y } };
}

/* ------------------------------------------------------------ configuration */

/** The default value of every field, as a config. */
export function defaultsOf(fields: readonly PresetFieldSchema[]): PresetConfig {
  const config: PresetConfig = {};
  for (const field of fields) config[field.key] = field.default;
  return config;
}

/** Rounds to 12 significant digits, so 0.1 * 3 is 0.3 and not 0.30000000000000004. */
const tidy = (value: number): number => Number(value.toPrecision(12));

function resolveNumber(field: Extract<PresetFieldSchema, { type: 'number' }>, raw: unknown): number {
  let value = typeof raw === 'number' && Number.isFinite(raw) ? raw : field.default;
  if (field.step !== undefined && field.step > 0) {
    const base = field.min ?? 0;
    value = tidy(base + Math.round((value - base) / field.step) * field.step);
  }
  if (field.min !== undefined) value = Math.max(field.min, value);
  if (field.max !== undefined) value = Math.min(field.max, value);
  return value;
}

/**
 * Turns whatever a form, a script or a file supplied into a complete, usable config: every field
 * is present, numbers are finite, rounded to the field's step and clamped to its range, selects hold
 * one of their options. A value of the wrong type falls back to the field's default (an emptied
 * number input is NaN). Keys that are not fields are dropped.
 */
export function resolveFields(fields: readonly PresetFieldSchema[], config: PresetConfig): PresetConfig {
  const resolved: PresetConfig = {};
  for (const field of fields) {
    const raw: unknown = Object.hasOwn(config, field.key) ? config[field.key] : undefined;
    switch (field.type) {
      case 'number':
        resolved[field.key] = resolveNumber(field, raw);
        break;
      case 'boolean':
        resolved[field.key] = typeof raw === 'boolean' ? raw : field.default;
        break;
      case 'string':
      case 'file':
        resolved[field.key] = typeof raw === 'string' ? raw : field.default;
        break;
      case 'select':
        resolved[field.key] = typeof raw === 'string' && field.options.some((option) => option.value === raw) ? raw : field.default;
        break;
    }
  }
  return resolved;
}

/* Typed reads of a RESOLVED config (resolveFields guarantees the types; these fail loudly if a preset asks for the wrong key). */

export function numberField(config: PresetConfig, key: string): number {
  const value = config[key];
  if (typeof value !== 'number') throw new TypeError(`Preset field "${key}" is not a number.`);
  return value;
}

export function booleanField(config: PresetConfig, key: string): boolean {
  const value = config[key];
  if (typeof value !== 'boolean') throw new TypeError(`Preset field "${key}" is not a boolean.`);
  return value;
}

export function stringField(config: PresetConfig, key: string): string {
  const value = config[key];
  if (typeof value !== 'string') throw new TypeError(`Preset field "${key}" is not a string.`);
  return value;
}
