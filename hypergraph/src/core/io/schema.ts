import { isPlainObject } from '../../utils/deepMerge';
import { isAnimatableProperty } from '../animation/interpolators';

/**
 * Structural validation of parsed JSON before it is trusted as a Project.
 *
 * A small combinator library (no dependencies) describes the persisted shape. Every problem is
 * reported with its path, e.g. `views.view_1.nodes.node_2.position.x: expected a finite number, got a string`.
 *
 *  - Unknown keys are ignored (files from newer minor versions stay loadable).
 *  - Numbers must be finite (`1e999` parses to Infinity and would poison geometry).
 *  - Stored appearances are SPARSE (`DeepPartial`): validated with every struct key optional, but
 *    with the same types as the complete default appearances in `settings`.
 *  - This checks TYPES and presence only. Cross-references (dangling edge endpoints, subgraph
 *    cycles, duplicate ids) are `core/model/validation.ts`' job, which can also repair them.
 */

/* ------------------------------------------------------------- machinery */

const MAX_REPORTED = 40;
const MAX_JSON_DEPTH = 64;
const FORBIDDEN_KEYS: ReadonlySet<string> = new Set(['__proto__', 'constructor', 'prototype']);

class Problems {
  readonly list: string[] = [];
  private dropped = 0;

  add(path: string, message: string): void {
    if (this.list.length < MAX_REPORTED) this.list.push(`${path === '' ? '(root)' : path}: ${message}`);
    else this.dropped += 1;
  }

  /** Nothing was reported (also true when problems were only dropped: dropping starts after the first 40). */
  get isEmpty(): boolean {
    return this.list.length === 0;
  }

  toArray(): string[] {
    return this.dropped > 0 ? [...this.list, `...and ${this.dropped} more problem(s)`] : this.list;
  }
}

type Check = ((value: unknown, path: string, problems: Problems) => void) & { optional?: boolean };
type Shape = Record<string, Check>;

function describe(value: unknown): string {
  if (value === null) return 'null';
  if (Array.isArray(value)) return 'an array';
  switch (typeof value) {
    case 'string':
      return 'a string';
    case 'number':
      return Number.isFinite(value) ? 'a number' : String(value);
    case 'boolean':
      return 'a boolean';
    case 'object':
      return 'an object';
    default:
      return typeof value;
  }
}

const join = (path: string, key: string | number): string =>
  typeof key === 'number' ? `${path}[${key}]` : path === '' ? key : `${path}.${key}`;

const str: Check = (value, path, p) => {
  if (typeof value !== 'string') p.add(path, `expected a string, got ${describe(value)}`);
};

const id: Check = (value, path, p) => {
  if (typeof value !== 'string' || value === '') p.add(path, `expected a non-empty string id, got ${typeof value === 'string' ? 'an empty string' : describe(value)}`);
};

const num: Check = (value, path, p) => {
  if (!Number.isFinite(value)) p.add(path, `expected a finite number, got ${describe(value)}`);
};

const positive: Check = (value, path, p) => {
  if (typeof value !== 'number' || !Number.isFinite(value) || value <= 0) p.add(path, `expected a number greater than 0, got ${describe(value)}${typeof value === 'number' && Number.isFinite(value) ? ` (${value})` : ''}`);
};

const int: Check = (value, path, p) => {
  if (!Number.isInteger(value)) p.add(path, `expected an integer, got ${describe(value)}`);
};

const bool: Check = (value, path, p) => {
  if (typeof value !== 'boolean') p.add(path, `expected true or false, got ${describe(value)}`);
};

function lit(...allowed: string[]): Check {
  return (value, path, p) => {
    if (!(allowed as readonly unknown[]).includes(value)) {
      p.add(path, `expected one of ${allowed.map((a) => `"${a}"`).join(', ')}, got ${typeof value === 'string' ? `"${value}"` : describe(value)}`);
    }
  };
}

function opt(check: Check): Check {
  const optional: Check = (value, path, p) => check(value, path, p);
  optional.optional = true;
  return optional;
}

function nullable(check: Check): Check {
  return (value, path, p) => {
    if (value !== null) check(value, path, p);
  };
}

function arr(check: Check): Check {
  return (value, path, p) => {
    if (!Array.isArray(value)) return p.add(path, `expected an array, got ${describe(value)}`);
    value.forEach((item, index) => check(item, join(path, index), p));
  };
}

/** A string-keyed record of equally shaped values (views by id, nodes by id, registry entries by key...). */
function rec(check: Check): Check {
  return (value, path, p) => {
    if (!isPlainObject(value)) return p.add(path, `expected an object, got ${describe(value)}`);
    for (const key of Object.keys(value)) {
      if (FORBIDDEN_KEYS.has(key)) p.add(path, `the key "${key}" is not allowed`);
      else check(value[key], join(path, key), p);
    }
  };
}

/** Required keys must be present; `partial` makes every key optional (a sparse overlay). */
function obj(shape: Shape, partial = false): Check {
  return (value, path, p) => {
    if (!isPlainObject(value)) return p.add(path, `expected an object, got ${describe(value)}`);
    for (const [key, check] of Object.entries(shape)) {
      if (!Object.hasOwn(value, key)) {
        if (!partial && !check.optional) p.add(join(path, key), 'is required');
        continue;
      }
      check(value[key], join(path, key), p);
    }
  };
}

/** Passes when ANY alternative passes; otherwise reports `label`. */
function oneOf(label: string, ...alternatives: Check[]): Check {
  return (value, path, p) => {
    const passes = alternatives.some((check) => {
      const attempt = new Problems();
      check(value, path, attempt);
      return attempt.isEmpty;
    });
    if (!passes) p.add(path, `expected ${label}, got ${describe(value)}`);
  };
}

/**
 * Tagged union: `discriminant` picks the variant, whose `shape` (without the tag itself) is then
 * checked. In a sparse overlay the tag may be missing (the overlay patches a variant that comes
 * from the defaults); then every present key must fit at least one variant that declares it.
 */
function union(discriminant: string, variants: Record<string, Shape>, partial = false): Check {
  const names = Object.keys(variants);
  const checks = new Map(names.map((name) => [name, obj(variants[name], partial)]));
  return (value, path, p) => {
    if (!isPlainObject(value)) return p.add(path, `expected an object, got ${describe(value)}`);
    const tag = value[discriminant];
    if (tag === undefined && partial) {
      for (const [key, item] of Object.entries(value)) {
        const declaring = names.filter((name) => Object.hasOwn(variants[name], key));
        if (declaring.length === 0) continue;
        const fits = declaring.some((name) => {
          const attempt = new Problems();
          variants[name][key](item, '', attempt); // the attempt's messages are discarded
          return attempt.isEmpty;
        });
        if (!fits) p.add(join(path, key), `does not fit any "${names.join('" / "')}" variant`);
      }
      return;
    }
    const variant = checks.get(tag as string);
    if (!variant) {
      p.add(join(path, discriminant), `expected one of ${names.map((n) => `"${n}"`).join(', ')}, got ${typeof tag === 'string' ? `"${tag}"` : describe(tag)}`);
      return;
    }
    variant(value, path, p);
  };
}

/** Any JSON value (finite numbers, plain objects, arrays), nesting limited so hostile files cannot blow the stack. */
const json: Check = (value, path, p) => {
  const walk = (v: unknown, at: string, depth: number): void => {
    if (depth > MAX_JSON_DEPTH) return p.add(at, `is nested deeper than ${MAX_JSON_DEPTH} levels`);
    if (v === null || typeof v === 'string' || typeof v === 'boolean') return;
    if (typeof v === 'number') {
      if (!Number.isFinite(v)) p.add(at, `expected a finite number, got ${describe(v)}`);
      return;
    }
    if (Array.isArray(v)) return v.forEach((item, index) => walk(item, join(at, index), depth + 1));
    if (isPlainObject(v)) {
      for (const key of Object.keys(v)) walk(v[key], join(at, key), depth + 1);
      return;
    }
    p.add(at, `expected JSON data, got ${describe(v)}`);
  };
  walk(value, path, 0);
};

/* ---------------------------------------------------------------- shared */

const vec2: Check = obj({ x: num, y: num });
const size2: Check = obj({ w: num, h: num });

const NODE_SHAPES = ['circle', 'ellipse', 'rect', 'roundRect', 'diamond', 'triangle', 'hexagon', 'star', 'polygon', 'none'];
const ARROW_SHAPES = ['none', 'triangle', 'open', 'diamond', 'circle', 'bar', 'curved'];
const REGISTRY_KINDS = ['tag', 'color', 'gradient', 'font', 'image', 'dataKey'] as const;

const gradientStop: Check = obj({ offset: num, color: str });

/* ------------------------------------------------------------ appearance */

const animatableProperty: Check = (value, path, p) => {
  if (typeof value !== 'string' || !isAnimatableProperty(value)) {
    p.add(path, `expected an animatable property such as "opacity" or "line.width", got ${typeof value === 'string' ? `"${value}"` : describe(value)}`);
  }
};

const animationDef: Check = obj({
  id,
  name: str,
  durationMs: num,
  delayMs: num,
  loop: lit('once', 'loop', 'pingPong'),
  iterations: oneOf('a number or "infinite"', num, lit('infinite')),
  start: union('kind', { manual: {}, onViewEnter: {}, onTrigger: { event: str } }),
  tracks: arr(
    obj({
      id,
      property: animatableProperty,
      keyframes: arr(obj({ time: num, value: json, easing: lit('linear', 'easeIn', 'easeOut', 'easeInOut', 'step', 'bounce') })),
    }),
  ),
});

/**
 * Builds the appearance checks. `partial` = a stored (sparse) appearance: every struct key is
 * optional. Arrays keep complete elements (stops, animations), exactly like the DeepPartial type.
 */
function buildAppearance(partial: boolean) {
  const o = (shape: Shape): Check => obj(shape, partial);

  const gradient = union(
    'kind',
    {
      linear: { angleDeg: num, stops: arr(gradientStop) },
      radial: { center: o({ x: num, y: num }), radius: num, stops: arr(gradientStop) },
    },
    partial,
  );
  const paint = union('kind', { none: {}, solid: { color: str }, gradient: { gradient } }, partial);
  const linePaint = union(
    'kind',
    { none: {}, solid: { color: str }, gradient: { gradient }, alongPath: { stops: arr(gradientStop) } },
    partial,
  );
  const dash = oneOf('"solid", "dotted", "dashed" or { pattern: number[] }', lit('solid', 'dashed', 'dotted'), o({ pattern: arr(num) }));

  const shadow = o({ enabled: bool, color: str, blur: num, offset: o({ x: num, y: num }) });
  const textStyle = o({
    fontFamily: str,
    fontSize: num,
    fontWeight: oneOf('"normal", "bold" or a number', lit('normal', 'bold'), num),
    italic: bool,
    color: str,
    align: lit('left', 'center', 'right'),
    verticalAlign: lit('top', 'middle', 'bottom'),
    lineHeight: num,
    maxWidth: nullable(num),
    offset: o({ x: num, y: num }),
  });
  const zoomScaling = o({ shape: bool, text: bool, image: bool, line: bool });

  const shapeAppearance = (): Shape => ({
    shape: lit(...NODE_SHAPES),
    shapeParams: o({ cornerRadius: opt(num), sides: opt(num), innerRadiusRatio: opt(num) }),
    size: o({ w: num, h: num }),
    offset: o({ x: num, y: num }),
    fill: paint,
    stroke: o({ paint, width: num, dash }),
    shadow,
    image: o({ src: nullable(str), fit: lit('cover', 'contain', 'stretch'), opacity: num }),
    label: o({ visible: bool, template: str, style: textStyle }),
    opacity: num,
  });

  const arrowHead = o({ shape: lit(...ARROW_SHAPES), size: num, filled: bool, fill: paint, strokeWidth: num });

  return {
    paint,
    textStyle,
    node: o({ ...shapeAppearance(), zoomScaling, animations: arr(animationDef) }),
    edge: o({
      line: o({
        width: num,
        paint: linePaint,
        dash,
        dashOffset: num,
        cap: lit('butt', 'round', 'square'),
        join: lit('miter', 'round', 'bevel'),
        opacity: num,
        shadow,
      }),
      badge: o(shapeAppearance()),
      badgeAnchor: num,
      tailHead: arrowHead,
      headHead: arrowHead,
      hitPadding: num,
      zoomScaling,
      animations: arr(animationDef),
    }),
  };
}

const COMPLETE = buildAppearance(false);
const SPARSE = buildAppearance(true);

/* ------------------------------------------------------------- data + triggers */

const triggerSource = union('kind', {
  global: { event: str },
  adjacentNode: { event: str, tags: opt(arr(str)) },
  adjacentEdge: { event: str, tags: opt(arr(str)) },
  button: { buttonId: id },
  click: {},
  viewEnter: {},
});

const triggerAction = union('kind', {
  runScript: { scriptEntryId: id, args: opt(rec(json)) },
  emit: { event: str, scope: lit('global', 'self', 'adjacent'), payload: opt(json) },
  playAnimation: { animationId: id },
  enterSubgraph: {},
});

const entryBase: Shape = { id, name: str, description: opt(str) };

const dataEntry = union('kind', {
  raw: { ...entryBase, valueType: lit('text', 'number', 'boolean', 'json', 'binary'), value: json, mimeType: opt(str) },
  keyValue: { ...entryBase, pairs: rec(json) },
  script: {
    ...entryBase,
    language: lit('javascript'),
    source: str,
    params: arr(obj({ name: str, type: lit('string', 'number', 'boolean', 'json'), default: opt(json) })),
  },
  trigger: { ...entryBase, binding: obj({ source: triggerSource, action: triggerAction, enabled: bool }) },
  input: {
    ...entryBase,
    inputType: lit('number', 'text', 'boolean', 'select'),
    value: json,
    options: opt(arr(json)),
    min: opt(num),
    max: opt(num),
  },
});

/* --------------------------------------------------------------- graph */

const INFO_FIELDS = ['id', 'name', 'tags', 'subgraph', 'position', 'adjacency', 'data'];
const infoPanel = obj({ fields: arr(lit(...INFO_FIELDS)), dataEntryIds: arr(str) });

const button = obj({
  id,
  label: str,
  shape: lit(...NODE_SHAPES),
  size: size2,
  offset: vec2,
  fill: COMPLETE.paint,
  textStyle: COMPLETE.textStyle,
  visibleIn: lit('view', 'edit', 'both'),
  command: opt(lit('code', 'notes', 'deps', 'depsDeep', 'goto')),
});

const objectBase: Shape = {
  id,
  name: str,
  tags: arr(str),
  subgraph: nullable(id),
  position: vec2,
  data: arr(dataEntry),
  buttons: arr(button),
  info: nullable(infoPanel),
  locked: bool,
  hidden: bool,
};

const pathSegment = union('kind', { line: { to: vec2 }, bezier: { c1: vec2, c2: vec2, to: vec2 } });

const node = obj({
  ...objectBase,
  kind: lit('node'),
  portal: nullable(obj({ role: lit('edgeTail', 'edgeHead', 'outgoing', 'incoming'), represents: id })),
  appearance: SPARSE.node,
});

const edge = obj({
  ...objectBase,
  kind: lit('edge'),
  tail: id,
  head: id,
  geometry: union('kind', { straight: {}, bezier: { c1: vec2, c2: vec2 }, piecewise: { segments: arr(pathSegment) } }),
  badgePlacement: lit('auto', 'manual'),
  appearance: SPARSE.edge,
});

const view = obj({
  id,
  name: str,
  description: opt(str),
  nodes: rec(node),
  edges: rec(edge),
  zOrder: arr(str),
  initialViewport: obj({ x: num, y: num, zoom: positive }),
  noPortals: opt(bool),
});

const registryEntry = obj({
  key: str,
  kind: lit(...REGISTRY_KINDS),
  label: opt(str),
  usageCount: num,
  pinned: bool,
  style: opt(obj({ node: opt(SPARSE.node), edge: opt(SPARSE.edge) })),
});

const settings = obj({
  gridSize: positive,
  backgroundColor: str,
  gridColor: str,
  zoomLimits: obj({ min: positive, max: positive }),
  defaultNodeAppearance: COMPLETE.node,
  defaultEdgeAppearance: COMPLETE.edge,
  infoPanelDefaults: obj({ node: infoPanel, edge: infoPanel }),
  globalTriggers: arr(obj({ id, event: str, label: str, description: opt(str) })),
  globalButtons: arr(
    obj({
      id,
      label: str,
      event: str,
      corner: lit('top-left', 'top-right', 'bottom-left', 'bottom-right'),
      textStyle: opt(SPARSE.textStyle),
    }),
  ),
  animationsEnabled: bool,
  scriptingEnabled: bool,
  maxTriggerDepth: num,
  maxNodes: positive,
  dependencyDepth: positive,
});

const project = obj({
  schemaVersion: int,
  id,
  name: str,
  createdAt: str,
  updatedAt: str,
  rootViewId: id,
  views: rec(view),
  registry: obj(Object.fromEntries(REGISTRY_KINDS.map((kind) => [kind, rec(registryEntry)]))),
  settings,
});

/* ------------------------------------------------------------ public API */

/** Human-readable reasons the shape check failed (empty array = valid). At most 40 are listed. */
export function explainShapeProblems(value: unknown): string[] {
  const problems = new Problems();
  project(value, '', problems);
  return problems.toArray();
}

/** Structural validation of parsed JSON before it is trusted as a Project. */
export function isProjectShape(value: unknown): boolean {
  return explainShapeProblems(value).length === 0;
}

/**
 * Checks one stored (`partial`, default) or complete appearance. Scripts and the style editors can
 * use it to reject a bad value before it reaches the project.
 */
export function explainAppearanceProblems(kind: 'node' | 'edge', value: unknown, partial = true): string[] {
  const checks = partial ? SPARSE : COMPLETE;
  const problems = new Problems();
  checks[kind](value, '', problems);
  return problems.toArray();
}
