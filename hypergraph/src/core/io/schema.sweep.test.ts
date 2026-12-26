import { describe, expect, it } from 'vitest';
import type { AnimationDef } from '../../types';
import { createDefaultSettings } from '../appearance/defaults';
import { createEmptyProject } from '../model/factories';
import { createRichProject } from '../testing/richProject';
import { explainAppearanceProblems, explainShapeProblems } from './schema';

/**
 * Exhaustive checks of the persisted shape. Instead of hand-writing one assertion per field, every
 * path of a complete sample is damaged in turn (wrong type, missing key) and the validator must
 * notice at exactly that path. A field that is dropped from, or loosened in, schema.ts therefore
 * fails here with the path in the message.
 */

type Path = Array<string | number>;

const clone = (value: unknown): any => JSON.parse(JSON.stringify(value));

const fmt = (path: Path): string =>
  path.reduce<string>((acc, key) => (typeof key === 'number' ? `${acc}[${key}]` : acc === '' ? key : `${acc}.${key}`), '');

/** Every path below the root (parents before their children). */
function allPaths(value: unknown, prefix: Path = []): Path[] {
  const out: Path[] = [];
  if (Array.isArray(value)) {
    value.forEach((item, index) => out.push([...prefix, index], ...allPaths(item, [...prefix, index])));
  } else if (typeof value === 'object' && value !== null) {
    for (const [key, item] of Object.entries(value)) out.push([...prefix, key], ...allPaths(item, [...prefix, key]));
  }
  return out;
}

const getAt = (root: any, path: Path): any => path.reduce((node, key) => node[key], root);

const JSON_KEYS = new Set(['value', 'pairs', 'args', 'payload', 'default', 'options']);
/** True for paths INSIDE a free-form JSON value (the key that holds the value is still checked). */
const insideJson = (path: Path): boolean => path.slice(0, -1).some((segment) => typeof segment === 'string' && JSON_KEYS.has(segment));

/** Free-form JSON values: they accept anything JSON, so damaging them is (rightly) not an error. */
const JSON_REGION = /(^|\.)(value|pairs|args|payload|default|options)(\.|\[|$)/;


/** Problems of an otherwise valid project whose first node carries exactly this data entry. */
function withDataEntry(entry: unknown): string[] {
  const project = clone(createEmptyProject());
  const { project: rich } = createRichProject();
  const node = clone(Object.values(rich.views[rich.rootViewId].nodes)[0]);
  node.data = [entry];
  project.views[project.rootViewId].nodes[node.id] = node;
  return explainShapeProblems(project);
}

/** Replaces the value at every path by something of the wrong type; returns the paths that still validated. */
function typeSweep(root: unknown, explain: (value: any) => string[]): string[] {
  const accepted: string[] = [];
  for (const path of allPaths(root)) {
    const copy = clone(root);
    const parent = getAt(copy, path.slice(0, -1));
    const key = path[path.length - 1];
    parent[key] = Array.isArray(parent[key]) ? 'wrong' : [];
    if (explain(copy).length === 0) accepted.push(fmt(path));
  }
  return accepted;
}

/**
 * Deletes every object key in turn (the sample itself is valid, so any problem comes from the
 * deletion). Keys whose absence is NOT an error are returned, by normalized path.
 */
function requiredSweep(
  root: unknown,
  explain: (value: any) => string[],
  skip: (path: Path) => boolean,
  normalize: (path: Path) => string = fmt,
): string[] {
  const optional: string[] = [];
  for (const path of allPaths(root)) {
    if (skip(path) || Array.isArray(getAt(root, path.slice(0, -1)))) continue;
    const copy = clone(root);
    delete getAt(copy, path.slice(0, -1))[path[path.length - 1]];
    if (explain(copy).length === 0) optional.push(normalize(path));
  }
  return [...new Set(optional)].sort();
}

/* ------------------------------------------------------------ appearances */

const settings = createDefaultSettings();
const STOPS = [
  { offset: 0, color: '#ffffff' },
  { offset: 1, color: '#000000' },
];
const ANIMATION: AnimationDef = {
  id: 'a1',
  name: 'Fade',
  durationMs: 200,
  delayMs: 10,
  loop: 'loop',
  iterations: 2,
  start: { kind: 'onTrigger', event: 'go' },
  tracks: [
    {
      id: 't1',
      property: 'opacity',
      keyframes: [
        { time: 0, value: 0, easing: 'linear' },
        { time: 1, value: 1, easing: 'bounce' },
      ],
    },
  ],
};

interface Sample {
  appearance: any;
  /** Keys that may be left out of the COMPLETE appearance (the optional shape parameters). */
  optional: string[];
}

const PARAMS = ['shapeParams.cornerRadius', 'shapeParams.innerRadiusRatio', 'shapeParams.sides'];

const NODE_SAMPLES: Record<string, Sample> = {
  'the defaults': { appearance: settings.defaultNodeAppearance, optional: [] },
  'gradients, patterns, params, animations': { optional: PARAMS, appearance: {
    ...clone(settings.defaultNodeAppearance),
    shape: 'star',
    shapeParams: { cornerRadius: 4, sides: 5, innerRadiusRatio: 0.4 },
    fill: { kind: 'gradient', gradient: { kind: 'linear', angleDeg: 45, stops: STOPS } },
    stroke: { paint: { kind: 'gradient', gradient: { kind: 'radial', center: { x: 0.5, y: 0.5 }, radius: 0.7, stops: STOPS } }, width: 2, dash: { pattern: [4, 2] } },
    image: { src: 'data:image/png;base64,AAAA', fit: 'contain', opacity: 0.5 },
    label: { ...settings.defaultNodeAppearance.label, style: { ...settings.defaultNodeAppearance.label.style, fontWeight: 700, maxWidth: 120 } },
    animations: [ANIMATION],
  } },
  'no fill': { optional: [], appearance: { ...clone(settings.defaultNodeAppearance), fill: { kind: 'none' }, stroke: { paint: { kind: 'none' }, width: 0, dash: 'dotted' } } },
};

const EDGE_SAMPLES: Record<string, Sample> = {
  'the defaults': { appearance: settings.defaultEdgeAppearance, optional: [] },
  'along-path gradient, dashes, gradient arrowheads, animations': { optional: [], appearance: {
    ...clone(settings.defaultEdgeAppearance),
    line: { ...clone(settings.defaultEdgeAppearance.line), paint: { kind: 'alongPath', stops: STOPS }, dash: 'dashed' },
    badge: { ...clone(settings.defaultEdgeAppearance.badge), fill: { kind: 'gradient', gradient: { kind: 'linear', angleDeg: 0, stops: STOPS } } },
    tailHead: { shape: 'open', size: 10, filled: false, fill: { kind: 'gradient', gradient: { kind: 'linear', angleDeg: 0, stops: STOPS } }, strokeWidth: 2 },
    animations: [ANIMATION],
  } },
  'gradient line, pattern dash, badge shape parameters': {
    optional: ['badge.shapeParams.cornerRadius'],
    appearance: {
      ...clone(settings.defaultEdgeAppearance),
      line: { ...clone(settings.defaultEdgeAppearance.line), paint: { kind: 'gradient', gradient: { kind: 'radial', center: { x: 0, y: 0 }, radius: 1, stops: STOPS } }, dash: { pattern: [1, 2, 3] } },
      badge: { ...clone(settings.defaultEdgeAppearance.badge), shapeParams: { cornerRadius: 2 } },
    },
  },
};

describe.each([
  ['node', NODE_SAMPLES],
  ['edge', EDGE_SAMPLES],
] as const)('every field of a %s appearance is checked', (kind, samples) => {
  for (const [label, { appearance, optional }] of Object.entries(samples)) {
    it(`accepts a complete appearance (${label})`, () => {
      expect(explainAppearanceProblems(kind, appearance, false)).toEqual([]);
      expect(explainAppearanceProblems(kind, appearance, true)).toEqual([]);
    });

    it(`notices a wrong type at every path (${label})`, () => {
      for (const partial of [false, true]) {
        const accepted = typeSweep(appearance, (value) => explainAppearanceProblems(kind, value, partial));
        expect(accepted.filter((at) => !JSON_REGION.test(at))).toEqual([]);
      }
    });

    it(`notices a missing key at every path of a complete appearance (${label})`, () => {
      const found = requiredSweep(appearance, (value) => explainAppearanceProblems(kind, value, false), insideJson);
      expect(found).toEqual([...optional].sort());
    });

    it(`accepts a sparse appearance that leaves out any key (${label})`, () => {
      for (const path of allPaths(appearance)) {
        // keys inside array elements (gradient stops, animation definitions) stay required even in a sparse overlay
        if (path.some((segment) => typeof segment === 'number') || Array.isArray(getAt(appearance, path.slice(0, -1)))) continue;
        const copy = clone(appearance);
        delete getAt(copy, path.slice(0, -1))[path[path.length - 1]];
        expect(explainAppearanceProblems(kind, copy, true), `without ${fmt(path)}`).toEqual([]);
      }
    });
  }
});

describe('keys inside array elements stay required in a sparse appearance', () => {
  it('requires every key of stops and animation definitions', () => {
    const sample = NODE_SAMPLES['gradients, patterns, params, animations'].appearance;
    const optional = requiredSweep(
      { fill: sample.fill, animations: sample.animations },
      (value) => explainAppearanceProblems('node', value, true),
      (path) => insideJson(path) || !path.some((segment) => typeof segment === 'number'),
    );
    expect(optional).toEqual([]);
  });
});

/* -------------------------------------------------------- allowed values */

describe('allowed values', () => {
  const accepts = (kind: 'node' | 'edge', patch: unknown): string[] => explainAppearanceProblems(kind, patch);

  it('accepts every node shape, image fit, alignment and font weight', () => {
    for (const shape of ['circle', 'ellipse', 'rect', 'roundRect', 'diamond', 'triangle', 'hexagon', 'star', 'polygon', 'none']) {
      expect(accepts('node', { shape }), shape).toEqual([]);
      expect(accepts('edge', { badge: { shape } }), shape).toEqual([]);
    }
    for (const fit of ['cover', 'contain', 'stretch']) expect(accepts('node', { image: { fit } }), fit).toEqual([]);
    for (const align of ['left', 'center', 'right']) expect(accepts('node', { label: { style: { align } } }), align).toEqual([]);
    for (const verticalAlign of ['top', 'middle', 'bottom']) expect(accepts('node', { label: { style: { verticalAlign } } }), verticalAlign).toEqual([]);
    for (const fontWeight of ['normal', 'bold', 400, 900]) expect(accepts('node', { label: { style: { fontWeight } } }), String(fontWeight)).toEqual([]);
    for (const dash of ['solid', 'dashed', 'dotted', { pattern: [] }, { pattern: [5] }]) expect(accepts('node', { stroke: { dash } }), JSON.stringify(dash)).toEqual([]);
  });

  it('accepts every arrowhead shape, line cap and line join', () => {
    for (const shape of ['none', 'triangle', 'open', 'diamond', 'circle', 'bar', 'curved']) {
      expect(accepts('edge', { tailHead: { shape } }), shape).toEqual([]);
      expect(accepts('edge', { headHead: { shape } }), shape).toEqual([]);
    }
    for (const cap of ['butt', 'round', 'square']) expect(accepts('edge', { line: { cap } }), cap).toEqual([]);
    for (const join of ['miter', 'round', 'bevel']) expect(accepts('edge', { line: { join } }), join).toEqual([]);
  });

  it('rejects look-alikes of those values', () => {
    expect(accepts('node', { shape: 'Circle' })).toHaveLength(1);
    expect(accepts('node', { image: { fit: 'fill' } })).toHaveLength(1);
    expect(accepts('node', { label: { style: { align: 'justify' } } })).toHaveLength(1);
    expect(accepts('node', { label: { style: { verticalAlign: 'center' } } })).toHaveLength(1);
    expect(accepts('node', { label: { style: { fontWeight: 'heavy' } } })).toHaveLength(1);
    expect(accepts('node', { stroke: { dash: [] } })).toHaveLength(1);
    expect(accepts('edge', { line: { join: 'sharp' } })).toHaveLength(1);
  });

  it('accepts every animation loop, start and easing', () => {
    const animation = (change: Record<string, unknown>) => ({ animations: [{ ...ANIMATION, ...change }] });
    for (const loop of ['once', 'loop', 'pingPong']) expect(accepts('node', animation({ loop })), loop).toEqual([]);
    for (const start of [{ kind: 'manual' }, { kind: 'onViewEnter' }, { kind: 'onTrigger', event: 'x' }]) expect(accepts('node', animation({ start })), start.kind).toEqual([]);
    for (const easing of ['linear', 'easeIn', 'easeOut', 'easeInOut', 'step', 'bounce']) {
      const tracks = [{ id: 't', property: 'opacity', keyframes: [{ time: 0, value: 1, easing }] }];
      expect(accepts('node', animation({ tracks })), easing).toEqual([]);
    }
  });

  it('accepts every animatable property', () => {
    const properties = [
      'opacity', 'size', 'offset', 'fill', 'stroke.paint', 'stroke.width', 'shadow.color', 'shadow.blur', 'image.src', 'image.opacity', 'label.template',
      'label.style.color', 'label.style.fontSize', 'line.paint', 'line.width', 'line.dashOffset', 'tailHead.size', 'headHead.size', 'badge.fill', 'badge.size',
      'badge.label.template', 'badge.image.src',
    ];
    for (const property of properties) {
      const tracks = [{ id: 't', property, keyframes: [] }];
      expect(accepts('node', { animations: [{ ...ANIMATION, tracks }] }), property).toEqual([]);
    }
  });
});

/* ----------------------------------------------------- whole-project sweep */

/** Project paths with ids replaced by `*` and indexes by `[]`, so they can be listed in a test. */
function normalizeProjectPath(path: Path): string {
  const copy: Path = path.map((segment) => (typeof segment === 'number' ? '[]' : segment));
  if (copy[0] === 'views' && copy.length > 1) {
    copy[1] = '*';
    if ((copy[2] === 'nodes' || copy[2] === 'edges') && copy.length > 3) copy[3] = '*';
  }
  if (copy[0] === 'registry' && copy.length > 2) copy[2] = '*';
  return copy.join('.').replace(/\.\[\]/g, '[]');
}

/** Stored appearances (and tag styles) are sparse: any key may be absent there, except inside array elements. */
function isSparsePath(path: Path): boolean {
  const marker = path.findIndex(
    (segment, index) =>
      segment === 'appearance' ||
      (path[0] === 'registry' && index === 3 && segment === 'style') ||
      (path[0] === 'settings' && path[1] === 'globalButtons' && index === 3 && segment === 'textStyle'),
  );
  return marker !== -1 && path.length > marker + 1 && !path.slice(marker + 1).some((segment) => typeof segment === 'number');
}

describe('the whole project', () => {
  const rich = (): any => {
    const { project } = createRichProject();
    // the rich fixture, plus the persisted fields it does not use by itself
    const copy = clone(project);
    const view = copy.views[copy.rootViewId];
    view.description = 'about this view';
    const tag = Object.values<any>(copy.registry.tag)[0];
    tag.label = 'Hot things';
    copy.settings.globalButtons = [{ id: 'g1', label: 'Reset', event: 'reset', corner: 'top-left', textStyle: { fontSize: 12, color: '#fff' } }];
    copy.settings.globalTriggers = [{ id: 'gt1', event: 'reset', label: 'Reset', description: 'resets everything' }];
    const node = Object.values<any>(view.nodes)[0];
    node.data.push(
      { id: 'd-raw2', name: 'blob', kind: 'raw', valueType: 'binary', value: 'AAAA', mimeType: 'image/png' },
      { id: 'd-input2', name: 'mode', kind: 'input', inputType: 'select', value: 'a', options: ['a', 'b'] },
      { id: 'd-trigger3', name: 'tick', kind: 'trigger', binding: { source: { kind: 'global', event: 'tick' }, action: { kind: 'playAnimation', animationId: 'pulse' }, enabled: true } },
      { id: 'd-trigger4', name: 'edge pinged', kind: 'trigger', binding: { source: { kind: 'adjacentEdge', event: 'ping' }, action: { kind: 'enterSubgraph' }, enabled: true } },
      { id: 'd-trigger5', name: 'button', kind: 'trigger', binding: { source: { kind: 'button', buttonId: 'btn-go' }, action: { kind: 'emit', event: 'go', scope: 'global' }, enabled: true } },
      { id: 'd-trigger6', name: 'entered', kind: 'trigger', binding: { source: { kind: 'viewEnter' }, action: { kind: 'emit', event: 'hi', scope: 'adjacent' }, enabled: true } },
    );
    return copy;
  };

  it('accepts the extended sample', () => {
    expect(explainShapeProblems(rich())).toEqual([]);
  });

  it('notices a wrong type at every path', () => {
    const accepted = typeSweep(rich(), explainShapeProblems);
    expect(accepted.filter((at) => !JSON_REGION.test(at))).toEqual([]);
    expect(accepted.length).toBeGreaterThan(0); // the JSON regions really are free-form
  });

  it('notices a missing key at every path (only the optional ones may be absent)', () => {
    const optional = requiredSweep(rich(), explainShapeProblems, (path) => insideJson(path) || isSparsePath(path) || normalizeProjectPath(path).endsWith('*'), normalizeProjectPath);
    expect(optional).toEqual(
      [
        'registry.tag.*.label',
        'registry.tag.*.style',
        'settings.globalButtons[].textStyle',
        'settings.globalTriggers[].description',
        'views.*.description',
        'views.*.nodes.*.data[].binding.action.args',
        'views.*.nodes.*.data[].binding.action.payload',
        'views.*.nodes.*.data[].binding.source.tags',
        'views.*.nodes.*.data[].description',
        'views.*.nodes.*.data[].max',
        'views.*.nodes.*.data[].mimeType',
        'views.*.nodes.*.data[].min',
        'views.*.nodes.*.data[].options',
        'views.*.nodes.*.data[].params[].default',
      ].sort(),
    );
  });
});

/* ------------------------------------------------------------- other fields */

describe('optional fields have the right type when present', () => {
  const entry = withDataEntry;
  const base = { id: 'x', name: 'x' };

  it('descriptions', () => {
    expect(entry({ ...base, kind: 'raw', valueType: 'text', value: '', description: 'd' })).toEqual([]);
    expect(entry({ ...base, kind: 'raw', valueType: 'text', value: '', description: 5 })).toEqual([expect.stringMatching(/data\[0\]\.description: expected a string/)]);
    expect(entry({ ...base, kind: 'keyValue', pairs: {}, description: [] })).toEqual([expect.stringMatching(/data\[0\]\.description: expected a string/)]);
  });

  it('raw and input extras', () => {
    expect(entry({ ...base, kind: 'raw', valueType: 'binary', value: 'AA', mimeType: 'image/png' })).toEqual([]);
    expect(entry({ ...base, kind: 'raw', valueType: 'binary', value: 'AA', mimeType: 5 })).toEqual([expect.stringMatching(/mimeType: expected a string/)]);
    expect(entry({ ...base, kind: 'input', inputType: 'select', value: 1, options: [1, 'b', null] })).toEqual([]);
    expect(entry({ ...base, kind: 'input', inputType: 'select', value: 1, options: 'ab' })).toEqual([expect.stringMatching(/options: expected an array/)]);
    expect(entry({ ...base, kind: 'input', inputType: 'select', value: 1, options: [Number.POSITIVE_INFINITY] })).toEqual([expect.stringMatching(/options\[0\]: expected a finite number/)]);
    expect(entry({ ...base, kind: 'input', inputType: 'number', value: 1, min: 0, max: 5 })).toEqual([]);
    expect(entry({ ...base, kind: 'input', inputType: 'number', value: 1, max: 'x' })).toEqual([expect.stringMatching(/max: expected a finite number/)]);
    expect(entry({ ...base, kind: 'input', inputType: 'number', value: 1, min: 'x' })).toEqual([expect.stringMatching(/min: expected a finite number/)]);
  });

  it('script parameters', () => {
    const script = (params: unknown) => ({ ...base, kind: 'script', language: 'javascript', source: '', params });
    expect(entry(script([{ name: 'a', type: 'string' }]))).toEqual([]);
    expect(entry(script([{ name: 'a', type: 'json', default: { k: [1] } }]))).toEqual([]);
    expect(entry(script([{ name: 'a', type: 'number', default: Number.NaN }]))).toEqual([expect.stringMatching(/params\[0\]\.default: expected a finite number/)]);
    expect(entry(script({ name: 'a', type: 'string' }))).toEqual([expect.stringMatching(/params: expected an array/)]);
    for (const type of ['string', 'number', 'boolean', 'json']) expect(entry(script([{ name: 'a', type }])), type).toEqual([]);
    expect(entry(script([{ type: 'string' }]))).toEqual([expect.stringMatching(/params\[0\]\.name: is required/)]);
    expect(entry(script([{ name: 'a' }]))).toEqual([expect.stringMatching(/params\[0\]\.type: is required/)]);
  });

  it('trigger sources and actions', () => {
    const trigger = (source: unknown, action: unknown) => ({ ...base, kind: 'trigger', binding: { source, action, enabled: true } });
    const done = { kind: 'enterSubgraph' };
    for (const kind of ['adjacentNode', 'adjacentEdge']) {
      expect(entry(trigger({ kind, event: 'e' }, done)), kind).toEqual([]);
      expect(entry(trigger({ kind, event: 'e', tags: [] }, done)), kind).toEqual([]);
      expect(entry(trigger({ kind, event: 'e', tags: [1] }, done)), kind).toEqual([expect.stringMatching(/source\.tags\[0\]: expected a string/)]);
      expect(entry(trigger({ kind, tags: [] }, done)), kind).toEqual([expect.stringMatching(/source\.event: is required/)]);
    }
    expect(entry(trigger({ kind: 'button' }, done))).toEqual([expect.stringMatching(/source\.buttonId: is required/)]);
    expect(entry(trigger({ kind: 'button', buttonId: '' }, done))).toEqual([expect.stringMatching(/source\.buttonId: expected a non-empty string id/)]);
    expect(entry(trigger({ kind: 'click' }, { kind: 'runScript' }))).toEqual([expect.stringMatching(/action\.scriptEntryId: is required/)]);
    expect(entry(trigger({ kind: 'click' }, { kind: 'runScript', scriptEntryId: 's', args: [] }))).toEqual([expect.stringMatching(/action\.args: expected an object, got an array/)]);
    expect(entry(trigger({ kind: 'click' }, { kind: 'runScript', scriptEntryId: 's', args: { a: [1, { b: 2 }] } }))).toEqual([]);
    expect(entry(trigger({ kind: 'click' }, { kind: 'playAnimation' }))).toEqual([expect.stringMatching(/action\.animationId: is required/)]);
    expect(entry(trigger({ kind: 'click' }, { kind: 'emit', scope: 'self' }))).toEqual([expect.stringMatching(/action\.event: is required/)]);
    expect(entry(trigger({ kind: 'click' }, { kind: 'emit', event: 'e' }))).toEqual([expect.stringMatching(/action\.scope: is required/)]);
    for (const scope of ['global', 'self', 'adjacent']) expect(entry(trigger({ kind: 'click' }, { kind: 'emit', event: 'e', scope })), scope).toEqual([]);
    expect(entry(trigger({ kind: 'click' }, { kind: 'emit', event: 'e', scope: 'self', payload: [1, 'a', null, { x: true }] }))).toEqual([]);
    expect(entry(trigger({ kind: 'click' }, { kind: 'emit', event: 'e', scope: 'self', payload: Number.NaN }))).toEqual([expect.stringMatching(/action\.payload: expected a finite number/)]);
    for (const kind of ['global', 'click', 'viewEnter']) {
      expect(entry(trigger({ kind, ...(kind === 'global' ? { event: 'e' } : {}) }, done)), kind).toEqual([]);
    }
  });

  it('raw value types and input types', () => {
    for (const valueType of ['text', 'number', 'boolean', 'json', 'binary']) expect(entry({ ...base, kind: 'raw', valueType, value: 1 }), valueType).toEqual([]);
    for (const inputType of ['number', 'text', 'boolean', 'select']) expect(entry({ ...base, kind: 'input', inputType, value: 1 }), inputType).toEqual([]);
  });
});

describe('objects, views, registry and settings', () => {
  const project = (change: (p: any, view: any, node: any, edge: any) => void): string[] => {
    const copy = clone(createRichProject().project);
    const view = copy.views[copy.rootViewId];
    change(copy, view, Object.values(view.nodes)[0], Object.values(view.edges)[0]);
    return explainShapeProblems(copy);
  };

  it('accepts every button visibility, portal role, info field and badge placement', () => {
    for (const visibleIn of ['view', 'edit', 'both']) expect(project((_p, _v, n) => (n.buttons[0].visibleIn = visibleIn)), visibleIn).toEqual([]);
    for (const role of ['edgeTail', 'edgeHead', 'outgoing', 'incoming']) expect(project((_p, _v, n) => (n.portal = { role, represents: 'x' })), role).toEqual([]);
    const fields = ['id', 'name', 'tags', 'subgraph', 'position', 'adjacency', 'data'];
    expect(project((_p, _v, n) => (n.info = { fields, dataEntryIds: ['a'] }))).toEqual([]);
    for (const placement of ['auto', 'manual']) expect(project((_p, _v, _n, e) => (e.badgePlacement = placement)), placement).toEqual([]);
    for (const shape of ['circle', 'rect', 'none']) expect(project((_p, _v, n) => (n.buttons[0].shape = shape)), shape).toEqual([]);
    for (const geometry of [{ kind: 'straight' }, { kind: 'bezier', c1: { x: 0, y: 0 }, c2: { x: 1, y: 1 } }, { kind: 'piecewise', segments: [] }]) {
      expect(project((_p, _v, _n, e) => (e.geometry = geometry)), geometry.kind).toEqual([]);
    }
  });

  it('accepts every registry kind and global button corner', () => {
    for (const kind of ['tag', 'color', 'gradient', 'font', 'image', 'dataKey']) {
      expect(project((p) => (p.registry[kind].k = { key: 'k', kind, usageCount: 1, pinned: true })), kind).toEqual([]);
    }
    for (const corner of ['top-left', 'top-right', 'bottom-left', 'bottom-right']) {
      expect(project((p) => (p.settings.globalButtons = [{ id: 'g', label: 'G', event: 'e', corner }])), corner).toEqual([]);
    }
  });

  it('checks a registry entry\'s label, key and style', () => {
    expect(project((p) => (p.registry.color.c = { key: 'c', kind: 'color', usageCount: 0, pinned: false, label: 5 }))).toEqual([expect.stringMatching(/registry\.color\.c\.label: expected a string/)]);
    expect(project((p) => (p.registry.color.c = { kind: 'color', usageCount: 0, pinned: false }))).toEqual(['registry.color.c.key: is required']);
    expect(project((p) => (p.registry.tag.hot.style = { node: { opacity: 1 }, edge: { badgeAnchor: 0.2 } }))).toEqual([]);
    expect(project((p) => (p.registry.tag.hot.style = { edge: { badgeAnchor: 'x' } }))).toEqual(['registry.tag.hot.style.edge.badgeAnchor: expected a finite number, got a string']);
    expect(project((p) => (p.registry.tag.hot.style = { node: { badgeAnchor: 'x' } }))).toEqual([]); // node styles ignore edge-only keys
    expect(project((p) => (p.registry.tag.hot.style = { edge: { opacity: 'x' } }))).toEqual([]); // ...and vice versa
  });

  it('checks view fields', () => {
    expect(project((_p, v) => (v.description = 5))).toEqual([expect.stringMatching(/description: expected a string, got a number/)]);
    expect(project((_p, v) => (v.zOrder = [1]))).toEqual([expect.stringMatching(/zOrder\[0\]: expected a string/)]);
    expect(project((_p, v) => (v.initialViewport.zoom = 0))).toEqual([expect.stringMatching(/initialViewport\.zoom: expected a number greater than 0/)]);
    expect(project((_p, v) => (v.initialViewport.zoom = 0.001))).toEqual([]);
    expect(project((_p, v) => (v.initialViewport.x = -1e6))).toEqual([]);
  });

  it('checks settings', () => {
    expect(project((p) => (p.settings.gridSize = 0.5))).toEqual([]);
    expect(project((p) => (p.settings.gridSize = 0))).toEqual([expect.stringMatching(/settings\.gridSize: expected a number greater than 0/)]);
    expect(project((p) => (p.settings.zoomLimits.max = 0))).toEqual([expect.stringMatching(/zoomLimits\.max: expected a number greater than 0/)]);
    expect(project((p) => (p.settings.zoomLimits.min = -1))).toEqual([expect.stringMatching(/zoomLimits\.min: expected a number greater than 0/)]);
    expect(project((p) => (p.settings.maxTriggerDepth = 0))).toEqual([]);
    expect(project((p) => (p.settings.maxTriggerDepth = '3'))).toEqual([expect.stringMatching(/maxTriggerDepth: expected a finite number/)]);
    expect(project((p) => (p.settings.globalButtons = [{ id: 'g', label: 'G', event: 'e', corner: 'top-left', textStyle: { fontSize: 'big' } }]))).toEqual([expect.stringMatching(/textStyle\.fontSize: expected a finite number/)]);
    expect(project((p) => (p.settings.infoPanelDefaults.node.fields = ['colour']))[0]).toMatch(/infoPanelDefaults\.node\.fields\[0\]/);
    expect(project((p) => (p.settings.infoPanelDefaults.edge.dataEntryIds = [3]))[0]).toMatch(/infoPanelDefaults\.edge\.dataEntryIds\[0\]: expected a string/);
  });

  it('checks the project header', () => {
    expect(project((p) => (p.schemaVersion = 0))).toEqual([]); // the version RULES live in migrate.ts, the shape only wants an integer
    expect(project((p) => (p.schemaVersion = '1'))).toEqual([expect.stringMatching(/schemaVersion: expected an integer, got a string/)]);
    expect(project((p) => (p.createdAt = 5))).toEqual([expect.stringMatching(/createdAt: expected a string/)]);
    expect(project((p) => (p.updatedAt = null))).toEqual([expect.stringMatching(/updatedAt: expected a string, got null/)]);
    expect(project((p) => (p.name = ''))).toEqual([]);
    expect(project((p) => (p.rootViewId = ''))).toEqual([expect.stringMatching(/rootViewId: expected a non-empty string id/)]);
  });
});

/* -------------------------------------------------------- machinery edges */

describe('validator machinery', () => {
  const rawEntry = (value: unknown): string[] => withDataEntry({ id: 'x', name: 'x', kind: 'raw', valueType: 'json', value });
  const nested = (levels: number, wrap: (inner: unknown) => unknown): unknown => {
    let value: unknown = 1;
    for (let i = 0; i < levels; i += 1) value = wrap(value);
    return value;
  };

  it('allows JSON values nested 64 levels deep, not 65 (arrays and objects alike)', () => {
    expect(rawEntry(nested(64, (inner) => [inner]))).toEqual([]);
    expect(rawEntry(nested(64, (inner) => ({ k: inner })))).toEqual([]);
    expect(rawEntry(nested(65, (inner) => [inner]))).toEqual([expect.stringMatching(/is nested deeper than 64 levels$/)]);
    expect(rawEntry(nested(65, (inner) => ({ k: inner })))).toEqual([expect.stringMatching(/is nested deeper than 64 levels$/)]);
  });

  it('reports JSON problems at the path of the offending element', () => {
    expect(rawEntry([1, [2, Number.POSITIVE_INFINITY]])).toEqual([expect.stringMatching(/\.value\[1\]\[1\]: expected a finite number, got Infinity$/)]);
    expect(rawEntry({ a: { b: Number.NEGATIVE_INFINITY } })).toEqual([expect.stringMatching(/\.value\.a\.b: expected a finite number, got -Infinity$/)]);
    expect(rawEntry([Number.NaN])).toEqual([expect.stringMatching(/\.value\[0\]: expected a finite number, got NaN$/)]);
    expect(rawEntry([() => 1])).toEqual([expect.stringMatching(/\.value\[0\]: expected JSON data, got function$/)]);
    expect(rawEntry({ a: new Date(0) })).toEqual([expect.stringMatching(/\.value\.a: expected JSON data, got an object$/)]);
    expect(rawEntry([true, false, null, 'text', 0, -1.5, [], {}])).toEqual([]);
  });

  it('describes values in plain words', () => {
    const project = (value: unknown) => explainShapeProblems({ ...clone(createEmptyProject()), name: value })[0];
    expect(project(null)).toBe('name: expected a string, got null');
    expect(project(1)).toBe('name: expected a string, got a number');
    expect(project(true)).toBe('name: expected a string, got a boolean');
    expect(project([])).toBe('name: expected a string, got an array');
    expect(project({})).toBe('name: expected a string, got an object');
    expect(project(Number.POSITIVE_INFINITY)).toBe('name: expected a string, got Infinity');
    expect(project(undefined)).toBe('name: expected a string, got undefined');
    expect(project(() => 1)).toBe('name: expected a string, got function');
    expect(project(Symbol('s'))).toBe('name: expected a string, got symbol');
    const wrongBool = clone(createEmptyProject());
    wrongBool.settings.animationsEnabled = {};
    expect(explainShapeProblems(wrongBool)).toEqual(['settings.animationsEnabled: expected true or false, got an object']);
    wrongBool.settings.animationsEnabled = 'x';
    expect(explainShapeProblems(wrongBool)).toEqual(['settings.animationsEnabled: expected true or false, got a string']);
    wrongBool.settings.animationsEnabled = null;
    expect(explainShapeProblems(wrongBool)).toEqual(['settings.animationsEnabled: expected true or false, got null']);
    const wrongNumber = clone(createEmptyProject());
    wrongNumber.settings.maxTriggerDepth = true;
    expect(explainShapeProblems(wrongNumber)).toEqual(['settings.maxTriggerDepth: expected a finite number, got a boolean']);
    wrongNumber.settings.maxTriggerDepth = [];
    expect(explainShapeProblems(wrongNumber)).toEqual(['settings.maxTriggerDepth: expected a finite number, got an array']);
  });

  it('forbids prototype-related record keys everywhere a record is used', () => {
    for (const key of ['__proto__', 'constructor', 'prototype']) {
      const views = clone(createEmptyProject());
      views.views = JSON.parse(`{"${key}":{}}`);
      expect(explainShapeProblems(views), key).toContain(`views: the key "${key}" is not allowed`);

      const registry = clone(createEmptyProject());
      registry.registry.tag = JSON.parse(`{"${key}":{}}`);
      expect(explainShapeProblems(registry), key).toContain(`registry.tag: the key "${key}" is not allowed`);

      const pairs = withDataEntry({ id: 'x', name: 'x', kind: 'keyValue', pairs: JSON.parse(`{"${key}":1}`) });
      expect(pairs, key).toEqual([expect.stringMatching(new RegExp(`\\.data\\[0\\]\\.pairs: the key "${key}" is not allowed$`))]);
    }
  });

  it('ignores unknown keys inside a sparse overlay that has no "kind"', () => {
    expect(explainAppearanceProblems('node', { fill: { color: '#fff', somethingNew: 1 } })).toEqual([]);
    expect(explainAppearanceProblems('node', { fill: { somethingNew: 1 } })).toEqual([]);
    expect(explainAppearanceProblems('node', { fill: { gradient: { stops: [{ offset: 0, color: '#fff' }], note: 'x' } } })).toEqual([]);
    expect(explainAppearanceProblems('edge', { line: { paint: { stops: [{ offset: 0, color: '#fff' }] } } })).toEqual([]);
    expect(explainAppearanceProblems('edge', { line: { paint: { color: '#fff', gradient: { kind: 'linear', angleDeg: 1, stops: [] } } } })).toEqual([]);
  });

  it('checks a kind-less overlay key against the variants that declare it', () => {
    const gradient = (inner: unknown) => ({ fill: { kind: 'gradient', gradient: inner } });
    expect(explainAppearanceProblems('node', gradient({ angleDeg: 'x' }))).toEqual(['fill.gradient.angleDeg: does not fit any "linear" / "radial" variant']);
    expect(explainAppearanceProblems('node', gradient({ angleDeg: 45 }))).toEqual([]);
    expect(explainAppearanceProblems('node', gradient({ radius: 'x' }))).toEqual(['fill.gradient.radius: does not fit any "linear" / "radial" variant']);
    expect(explainAppearanceProblems('node', gradient({ radius: 2 }))).toEqual([]);
    expect(explainAppearanceProblems('node', gradient({ center: { x: 'a' } }))).toEqual(['fill.gradient.center: does not fit any "linear" / "radial" variant']);
    expect(explainAppearanceProblems('node', gradient({ center: { x: 1 } }))).toEqual([]);
    expect(explainAppearanceProblems('node', gradient({ stops: 'x' }))).toEqual(['fill.gradient.stops: does not fit any "linear" / "radial" variant']);
    expect(explainAppearanceProblems('node', gradient({ stops: [{ offset: 0 }] }))).toEqual(['fill.gradient.stops: does not fit any "linear" / "radial" variant']);
    expect(explainAppearanceProblems('node', { fill: { gradient: { kind: 'linear', angleDeg: 'x' } } })).toEqual(['fill.gradient: does not fit any "none" / "solid" / "gradient" variant']);
    expect(explainAppearanceProblems('edge', { line: { paint: { stops: 'x' } } })).toEqual([expect.stringMatching(/^line\.paint\.stops: does not fit any "none" \/ "solid" \/ "gradient" \/ "alongPath" variant$/)]);
  });
});

describe('ids and the problem cap', () => {
  const edit = (change: (p: any, node: any, edge: any) => void): string[] => {
    const copy = clone(createRichProject().project);
    const view = copy.views[copy.rootViewId];
    change(copy, Object.values(view.nodes)[0], Object.values(view.edges)[0]);
    return explainShapeProblems(copy);
  };

  it('requires a non-empty id wherever a link to another object is stored', () => {
    expect(edit((_p, n) => (n.subgraph = ''))).toEqual([expect.stringMatching(/\.subgraph: expected a non-empty string id, got an empty string$/)]);
    expect(edit((_p, _n, e) => (e.subgraph = ''))).toEqual([expect.stringMatching(/\.subgraph: expected a non-empty string id, got an empty string$/)]);
    expect(edit((_p, n) => (n.subgraph = 'view_x'))).toEqual([]);
    expect(edit((_p, n) => (n.portal = { role: 'outgoing', represents: '' }))).toEqual([expect.stringMatching(/\.portal\.represents: expected a non-empty string id/)]);
    expect(edit((_p, _n, e) => (e.tail = ''))).toEqual([expect.stringMatching(/\.tail: expected a non-empty string id/)]);
    expect(edit((_p, _n, e) => (e.head = ''))).toEqual([expect.stringMatching(/\.head: expected a non-empty string id/)]);
    expect(edit((_p, n) => (n.id = ''))).toEqual([expect.stringMatching(/\.id: expected a non-empty string id/)]);
  });

  it('caps the list for a single appearance too, and counts what it dropped', () => {
    const perAnimation = explainAppearanceProblems('node', { animations: [{}] }).length;
    expect(perAnimation).toBeGreaterThan(1);
    const many = 50;
    const problems = explainAppearanceProblems('node', { animations: Array.from({ length: many }, () => ({})) });
    expect(problems).toHaveLength(41);
    expect(problems[40]).toBe(`...and ${many * perAnimation - 40} more problem(s)`);
    expect(problems[0]).toMatch(/^animations\[0\]\./);
  });

  it('lists exactly 40 problems without a summary line when there are exactly 40', () => {
    const perAnimation = explainAppearanceProblems('node', { animations: [{}] }).length;
    const wholeAnimations = Math.floor(40 / perAnimation);
    const problems = explainAppearanceProblems('node', { animations: Array.from({ length: wholeAnimations }, () => ({})) });
    expect(problems).toHaveLength(wholeAnimations * perAnimation);
    expect(problems.some((p) => p.startsWith('...and'))).toBe(false);
  });
});
