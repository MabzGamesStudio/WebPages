import type { ColorString, DeepPartial, Size2, Vec2 } from './common';
import type { AnimationDef } from './animation';

/* ------------------------------------------------------------------ paint */

export interface GradientStop {
  /** 0..1 */
  offset: number;
  color: ColorString;
}

export interface LinearGradient {
  kind: 'linear';
  angleDeg: number;
  stops: GradientStop[];
}

export interface RadialGradient {
  kind: 'radial';
  /** Center in normalized shape space (0..1). */
  center: Vec2;
  /** Normalized radius (0..1). */
  radius: number;
  stops: GradientStop[];
}

export type GradientSpec = LinearGradient | RadialGradient;

export type Paint =
  | { kind: 'none' }
  | { kind: 'solid'; color: ColorString }
  | { kind: 'gradient'; gradient: GradientSpec };

/** Edge line paint: any Paint, or a gradient that runs along the arc length of the path. */
export type LinePaint = Paint | { kind: 'alongPath'; stops: GradientStop[] };

/* ----------------------------------------------------------------- strokes */

export type DashStyle = 'solid' | 'dashed' | 'dotted' | { pattern: number[] };

export interface StrokeStyle {
  paint: Paint;
  width: number;
  dash: DashStyle;
}

export interface ShadowStyle {
  enabled: boolean;
  color: ColorString;
  blur: number;
  offset: Vec2;
}

/* ------------------------------------------------------------------- image */

export interface ImageBackground {
  /** data: URI or URL. null = no image. */
  src: string | null;
  fit: 'cover' | 'contain' | 'stretch';
  opacity: number;
}

/* -------------------------------------------------------------------- text */

export interface TextStyle {
  fontFamily: string;
  fontSize: number;
  fontWeight: 'normal' | 'bold' | number;
  italic: boolean;
  color: ColorString;
  align: 'left' | 'center' | 'right';
  verticalAlign: 'top' | 'middle' | 'bottom';
  lineHeight: number;
  /** Wrap width in world units; null = no wrapping. */
  maxWidth: number | null;
  offset: Vec2;
}

export interface LabelSpec {
  visible: boolean;
  /**
   * Text with {{placeholders}}: {{name}}, {{id}}, {{tags}}, {{data.<entryName>.<key>}}.
   * Rendered by core/appearance/template.ts.
   */
  template: string;
  style: TextStyle;
}

/* ------------------------------------------------------------------ shapes */

export type NodeShape =
  | 'circle'
  | 'ellipse'
  | 'rect'
  | 'roundRect'
  | 'diamond'
  | 'triangle'
  | 'hexagon'
  | 'star'
  | 'polygon'
  | 'none';

export interface ShapeParams {
  cornerRadius?: number; // roundRect
  sides?: number; // polygon
  innerRadiusRatio?: number; // star
}

/**
 * Which visual parts scale with the zoom level.
 * Default: all true. When false, the part keeps a constant on-screen size.
 */
export interface ZoomScaling {
  shape: boolean;
  text: boolean;
  image: boolean;
  line: boolean;
}

/** Everything that draws a filled shape + image + label (node body, edge badge, buttons). */
export interface ShapeAppearance {
  shape: NodeShape;
  shapeParams: ShapeParams;
  size: Size2;
  /** Offset from the object's position, in world units. */
  offset: Vec2;
  fill: Paint;
  stroke: StrokeStyle;
  shadow: ShadowStyle;
  image: ImageBackground;
  label: LabelSpec;
  opacity: number;
}

export interface NodeAppearance extends ShapeAppearance {
  zoomScaling: ZoomScaling;
  animations: AnimationDef[];
}

/* ------------------------------------------------------------------- edges */

export type ArrowHeadShape = 'none' | 'triangle' | 'open' | 'diamond' | 'circle' | 'bar' | 'curved';

export interface ArrowHeadStyle {
  shape: ArrowHeadShape;
  /** Length in world units (scaled with line width when zoomScaling.line). */
  size: number;
  filled: boolean;
  fill: Paint;
  strokeWidth: number;
}

export interface LineStyle {
  width: number;
  paint: LinePaint;
  dash: DashStyle;
  dashOffset: number;
  cap: 'butt' | 'round' | 'square';
  join: 'miter' | 'round' | 'bevel';
  opacity: number;
  shadow: ShadowStyle;
}

export interface EdgeAppearance {
  line: LineStyle;
  /** Shape + image + label drawn on the edge (its text/image holder). Animatable via "badge.*" tracks. */
  badge: ShapeAppearance;
  /** Where the badge sits along the route, 0..1 from tail to head. Ignored when manually placed. */
  badgeAnchor: number;
  tailHead: ArrowHeadStyle;
  headHead: ArrowHeadStyle;
  /** Extra clickable width (world units) added around the line for easier picking. */
  hitPadding: number;
  zoomScaling: ZoomScaling;
  animations: AnimationDef[];
}

/* ------------------------------------------------------- stored (sparse) form */

/**
 * What a node/edge STORES: only the values it sets explicitly. Everything missing is inherited
 * (project defaults, then shared tag styles) by core/appearance/resolve.ts, which returns the
 * complete NodeAppearance / EdgeAppearance that the renderer draws.
 * Arrays (e.g. `animations`) and union-typed leaves (paints, dash styles) are replaced as a whole.
 */
export type PartialNodeAppearance = DeepPartial<NodeAppearance>;
export type PartialEdgeAppearance = DeepPartial<EdgeAppearance>;
