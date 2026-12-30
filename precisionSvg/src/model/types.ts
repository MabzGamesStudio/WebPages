import type { Vec } from '../geom/vec';
import type { SubPath } from '../geom/segment';

export interface Stop { offset: number; color: string; opacity: number }

/** Paint layers stack bottom to top, so several gradients can be blended on one shape. */
export type Paint =
  | { type: 'solid'; color: string; opacity: number }
  | { type: 'linear'; angle: number; stops: Stop[]; opacity: number; spread: Spread }
  | { type: 'radial'; cx: number; cy: number; r: number; fx: number; fy: number; stops: Stop[]; opacity: number; spread: Spread };
export type Spread = 'pad' | 'reflect' | 'repeat';

export interface Stroke {
  enabled: boolean;
  color: string;
  width: number;
  opacity: number;
  cap: 'butt' | 'round' | 'square';
  join: 'miter' | 'round' | 'bevel';
  dash: string;
}

export interface Base {
  id: string;
  name: string;
  visible: boolean;
  locked: boolean;
  /** Construction geometry is snappable but never exported. */
  construction: boolean;
  opacity: number;
  fills: Paint[];
  stroke: Stroke;
  /** Panel values that no edit may change. */
  fieldLocks?: string[];
}

/** Ties a filled region to the objects that bound it, so it can be recomputed. */
export interface FillLink {
  ids: string[];
  /** Whether the region lies inside each closed boundary object. */
  inside: Record<string, boolean>;
  area: number;
  centre: Vec;
}

export type FunctionMode = 'cartesian' | 'polar' | 'parametric';

/** All angles stored in degrees, measured clockwise from +X (SVG's y-down convention). */
export type Geometry =
  | { type: 'line'; p1: Vec; p2: Vec }
  | { type: 'xline'; p: Vec; angle: number }
  | { type: 'circle'; c: Vec; r: number }
  | { type: 'arc'; c: Vec; r: number; start: number; sweep: number }
  | { type: 'ellipse'; c: Vec; rx: number; ry: number; rotation: number }
  | { type: 'rect'; c: Vec; w: number; h: number; radius: number; rotation: number }
  | { type: 'polygon'; c: Vec; r: number; sides: number; rotation: number; star: boolean; inner: number; corner: number }
  | { type: 'path'; paths: SubPath[]; link?: FillLink }
  | {
      type: 'function'; mode: FunctionMode; exprX: string; exprY: string; t0: number; t1: number;
      origin: Vec; scale: number; samples: number; closed: boolean;
    }
  | {
      type: 'text'; p: Vec; text: string; font: string; size: number; weight: number; italic: boolean;
      spacing: number; anchor: 'start' | 'middle' | 'end'; rotation: number;
      /** Line pitch as a multiple of size. */
      lineHeight?: number;
      /** Extra letter spacing for each line. */
      tracking?: number[];
      /** Extra space per letter gap: pairs[line][i] sits between characters i and i+1. */
      pairs?: number[][];
      /** The font's own kerning; on unless false. */
      kerning?: boolean;
    };

export type Shape = Base & Geometry;
export type ShapeType = Shape['type'];

export interface Artboard { width: number; height: number; background: string; transparent: boolean }
export interface Doc { artboard: Artboard; shapes: Shape[]; locks?: string[] }
