/**
 * Primitive shared types. Files in src/types use RELATIVE imports only
 * (no "@/" alias) because the server also type-checks them.
 */

/** Globally unique within a project (across ALL graph views, nodes and edges). */
export type Id = string;

export interface Vec2 {
  x: number;
  y: number;
}

export interface Size2 {
  w: number;
  h: number;
}

export interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

/** Any CSS color string: "#rrggbb", "rgba(...)", "hsl(...)", named colors. */
export type ColorString = string;

export type JsonPrimitive = string | number | boolean | null;
export type JsonValue = JsonPrimitive | JsonValue[] | { [key: string]: JsonValue };

export type DeepPartial<T> = T extends (infer U)[]
  ? U[]
  : T extends object
    ? { [K in keyof T]?: DeepPartial<T[K]> }
    : T;

export type ObjectKind = 'node' | 'edge';

export interface ObjectRef {
  kind: ObjectKind;
  id: Id;
}
