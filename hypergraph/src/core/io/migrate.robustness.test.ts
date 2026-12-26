import { describe, expect, it } from 'vitest';
import { createDefaultSettings } from '../appearance/defaults';
import { createEmptyProject } from '../model/factories';
import { ProjectFileError } from './errors';
import { type Migration, migrateProject, migrateProjectData } from './migrate';

const copy = <T,>(value: T): any => JSON.parse(JSON.stringify(value));

function failureOf(run: () => unknown): ProjectFileError {
  try {
    run();
  } catch (error) {
    expect(error, 'a damaged file must produce a ProjectFileError, never a crash').toBeInstanceOf(ProjectFileError);
    return error as ProjectFileError;
  }
  throw new Error('expected a ProjectFileError');
}

describe('hydration: defaults are private to each object', () => {
  const raw = () => ({
    rootViewId: 'v',
    views: {
      v: {
        nodes: { a: {}, b: {} },
        edges: { e1: { tail: 'a', head: 'b' }, e2: { tail: 'a', head: 'b' } },
      },
      w: {},
    },
    registry: { tag: { hot: {}, cold: {} } },
  });

  it('nodes, edges, views and registry entries do not share default objects', () => {
    const project: any = migrateProject(raw());
    const view = project.views.v;
    view.nodes.a.position.x = 99;
    view.nodes.a.tags.push('t');
    view.nodes.a.data.push({});
    view.nodes.a.appearance.opacity = 0.5;
    view.edges.e1.geometry.kind = 'bezier';
    view.edges.e1.tags.push('t');
    view.initialViewport.zoom = 5;
    project.registry.tag.hot.kind = 'color';
    expect(view.nodes.b.position).toEqual({ x: 0, y: 0 });
    expect(view.nodes.b.tags).toEqual([]);
    expect(view.nodes.b.data).toEqual([]);
    expect(view.nodes.b.appearance).toEqual({});
    expect(view.edges.e2.geometry).toEqual({ kind: 'straight' });
    expect(view.edges.e2.tags).toEqual([]);
    expect(project.views.w.initialViewport).toEqual({ x: 0, y: 0, zoom: 1 });
    expect(project.registry.tag.cold.kind).toBe('tag');
  });

  it('a second load starts from pristine defaults (nothing leaks between loads)', () => {
    const first: any = migrateProject(raw());
    first.views.v.nodes.a.position.x = 99;
    first.views.v.nodes.a.tags.push('leak');
    first.views.v.edges.e1.geometry.kind = 'bezier';
    first.views.v.initialViewport.x = 7;
    const second: any = migrateProject(raw());
    expect(second.views.v.nodes.a.position).toEqual({ x: 0, y: 0 });
    expect(second.views.v.nodes.a.tags).toEqual([]);
    expect(second.views.v.edges.e1.geometry).toEqual({ kind: 'straight' });
    expect(second.views.v.initialViewport).toEqual({ x: 0, y: 0, zoom: 1 });
  });

  it('fills every default object field with its documented value', () => {
    const { views } = migrateProject(raw()) as any;
    expect(views.v.nodes.a).toEqual({
      id: 'a', kind: 'node', name: 'Node', tags: [], subgraph: null, position: { x: 0, y: 0 }, data: [], buttons: [],
      info: null, locked: false, hidden: false, appearance: {}, portal: null,
    });
    expect(views.v.edges.e1).toEqual({
      id: 'e1', kind: 'edge', name: 'Edge', tags: [], subgraph: null, position: { x: 0, y: 0 }, data: [], buttons: [],
      info: null, locked: false, hidden: false, appearance: {}, tail: 'a', head: 'b', geometry: { kind: 'straight' }, badgePlacement: 'auto',
    });
    expect(views.w).toMatchObject({ id: 'w', name: 'View', nodes: {}, edges: {}, zOrder: [], initialViewport: { x: 0, y: 0, zoom: 1 } });
    expect(views.v.zOrder).toEqual(['a', 'b', 'e1', 'e2']);
  });

  it('fills a registry entry with its key, kind, count and pin state, keeping what is present', () => {
    const { registry } = migrateProject({ ...raw(), registry: { tag: { hot: {}, set: { usageCount: 3, pinned: true, label: 'L' } }, color: { c: {} } } }) as any;
    expect(registry.tag.hot).toEqual({ key: 'hot', kind: 'tag', usageCount: 0, pinned: false });
    expect(registry.tag.set).toEqual({ key: 'set', kind: 'tag', usageCount: 3, pinned: true, label: 'L' });
    expect(registry.color.c).toEqual({ key: 'c', kind: 'color', usageCount: 0, pinned: false });
    for (const kind of ['tag', 'color', 'gradient', 'font', 'image', 'dataKey']) expect(registry[kind], kind).toBeTypeOf('object');
  });

  it('an absent registry becomes an empty one with every bucket', () => {
    const { registry } = migrateProject({ rootViewId: 'v', views: { v: {} } }) as any;
    expect(registry).toEqual({ tag: {}, color: {}, gradient: {}, font: {}, image: {}, dataKey: {} });
    expect((migrateProject({ rootViewId: 'v', views: { v: {} }, registry: { tag: {} } }) as any).registry.font).toEqual({});
  });

  it('keeps a zOrder that is present, even in a different order', () => {
    const data: any = raw();
    data.views.v.zOrder = ['e2', 'b', 'e1', 'a'];
    expect((migrateProject(data) as any).views.v.zOrder).toEqual(['e2', 'b', 'e1', 'a']);
    data.views.v.zOrder = [];
    expect((migrateProject(data) as any).views.v.zOrder).toEqual([]);
  });

  it('builds a zOrder only when nodes and edges are both objects', () => {
    for (const bad of [null, 5, 'x', []]) {
      for (const field of ['nodes', 'edges']) {
        const data: any = { rootViewId: 'v', views: { v: { nodes: {}, edges: {} } } };
        data.views.v[field] = bad;
        expect(failureOf(() => migrateProject(data)).problems, `${field}: ${JSON.stringify(bad)}`).toContain('views.v.zOrder: is required');
      }
    }
  });

  it('defaults the root view to the FIRST view, and reports a file without views and root', () => {
    const { rootViewId } = migrateProject({ views: { first: {}, second: {}, third: {} } }) as any;
    expect(rootViewId).toBe('first');
    expect(failureOf(() => migrateProject({ views: {} })).problems).toContain('rootViewId: is required');
    expect(migrateProject({ views: { a: {}, b: {} }, rootViewId: 'b' }).rootViewId).toBe('b');
  });

  it('a file without views gets one empty root view', () => {
    const project: any = migrateProject({});
    const ids = Object.keys(project.views);
    expect(ids).toHaveLength(1);
    expect(project.rootViewId).toBe(ids[0]);
    expect(project.views[ids[0]].name).toBe('Root');
    expect(project.views[ids[0]].nodes).toEqual({});
  });

  it('a given rootViewId is kept even when the file has no views block', () => {
    expect(migrateProject({ rootViewId: 'mine' }).rootViewId).toBe('mine');
  });
});

describe('hydration: damaged structures give a readable error, never a crash', () => {
  const view = (extra: Record<string, unknown>) => ({ rootViewId: 'v', views: { v: extra } });
  const cases: Record<string, unknown> = {
    'nodes is null': view({ nodes: null }),
    'edges is null': view({ edges: null }),
    'nodes is a number': view({ nodes: 5 }),
    'a node is null': view({ nodes: { a: null } }),
    'a node is a number': view({ nodes: { a: 5 } }),
    'a node is an array': view({ nodes: { a: [] } }),
    'an edge is a string': view({ edges: { e: 'x' } }),
    'a view is null': { rootViewId: 'v', views: { v: null } },
    'views is null': { rootViewId: 'v', views: null },
    'views is a number': { rootViewId: 'v', views: 5 },
    'registry is null': { rootViewId: 'v', views: { v: {} }, registry: null },
    'registry is a number': { rootViewId: 'v', views: { v: {} }, registry: 5 },
    'registry is a string': { rootViewId: 'v', views: { v: {} }, registry: 'x' },
    'a registry bucket is null': { rootViewId: 'v', views: { v: {} }, registry: { tag: null } },
    'a registry bucket is a number': { rootViewId: 'v', views: { v: {} }, registry: { font: 5 } },
    'a registry entry is null': { rootViewId: 'v', views: { v: {} }, registry: { tag: { hot: null } } },
    'a registry entry is a string': { rootViewId: 'v', views: { v: {} }, registry: { color: { c: 'red' } } },
    'settings is a number': { rootViewId: 'v', views: { v: {} }, settings: 5 },
    'settings is an array': { rootViewId: 'v', views: { v: {} }, settings: [] },
  };

  for (const [name, data] of Object.entries(cases)) {
    it(name, () => {
      const error = failureOf(() => migrateProject(data));
      expect(error.message).toMatch(/^The project file is not valid \(\d+ problems?\)\. First: /);
      expect(error.problems.length).toBeGreaterThan(0);
    });
  }

  it('a null settings block counts as absent and gets the defaults; a partial one is completed', () => {
    const base = { rootViewId: 'v', views: { v: {} } };
    expect(migrateProject({ ...base, settings: null }).settings).toEqual(createDefaultSettings());
    const partial = migrateProject({ ...base, settings: { gridSize: 40, zoomLimits: { max: 9 } } }).settings;
    expect(partial.gridSize).toBe(40);
    expect(partial.zoomLimits).toEqual({ ...createDefaultSettings().zoomLimits, max: 9 });
    expect(partial.backgroundColor).toBe(createDefaultSettings().backgroundColor);
  });

  it('does not touch the caller\'s object while hydrating', () => {
    const data = { rootViewId: 'v', views: { v: { nodes: { a: {} } } } };
    const before = JSON.stringify(data);
    migrateProject(data);
    expect(JSON.stringify(data)).toBe(before);
  });
});

describe('version handling with an injected migration table', () => {
  const stamp: Migration = (p) => ({ ...p, name: `${String(p.name)}+` });

  it('treats a file without schemaVersion as current: no migration runs, nothing is reported', () => {
    const data = copy(createEmptyProject());
    delete data.schemaVersion;
    let calls = 0;
    const result = migrateProjectData(data, { 1: (p) => (calls += 1, p) }, 2);
    expect(calls).toBe(0);
    expect(result.migratedFrom).toBeNull();
    expect(result.project.schemaVersion).toBe(2);
  });

  it('runs every step from the file\'s version up to the current one, in order, once each', () => {
    const calls: number[] = [];
    const table = {
      1: (p: Record<string, unknown>) => (calls.push(1), { ...p, name: `${String(p.name)}1` }),
      2: (p: Record<string, unknown>) => (calls.push(2), { ...p, name: `${String(p.name)}2` }),
      3: (p: Record<string, unknown>) => (calls.push(3), { ...p, name: `${String(p.name)}3` }),
    };
    const old = { ...copy(createEmptyProject()), schemaVersion: 2, name: 'n' };
    const result = migrateProjectData(old, table, 4);
    expect(calls).toEqual([2, 3]);
    expect(result.project.name).toBe('n23');
    expect(result.project.schemaVersion).toBe(4);
    expect(result.migratedFrom).toBe(2);
  });

  it('sets the version after each step, so a step cannot see (or fake) the target version', () => {
    const seen: unknown[] = [];
    const table = {
      1: (p: Record<string, unknown>) => (seen.push(p.schemaVersion), { ...p, schemaVersion: 99 }),
      2: (p: Record<string, unknown>) => (seen.push(p.schemaVersion), p),
    };
    const result = migrateProjectData({ ...copy(createEmptyProject()), schemaVersion: 1 }, table, 3);
    expect(seen).toEqual([1, 2]);
    expect(result.project.schemaVersion).toBe(3);
  });

  it('a migration step sees the RAW file: hydration and the shape check come after it', () => {
    let keys: string[] = [];
    const result = migrateProjectData({ schemaVersion: 1, rootViewId: 'v', views: { v: {} } }, { 1: (p) => ((keys = Object.keys(p)), p) }, 2);
    expect(keys.sort()).toEqual(['rootViewId', 'schemaVersion', 'views']);
    expect(result.project.settings).toBeDefined();
    expect(result.project.views.v.initialViewport).toBeDefined();
  });

  it('can repair data the new shape would reject, because the shape check runs afterwards', () => {
    const fixName: Migration = (p) => ({ ...p, name: String(p.title), title: undefined });
    const old = { ...copy(createEmptyProject()), schemaVersion: 1, title: 'Old title', name: 5 };
    expect(migrateProjectData(old, { 1: fixName }, 2).project.name).toBe('Old title');
    expect(failureOf(() => migrateProjectData(old, {}, 1)).problems).toContain('name: expected a string, got a number');
  });

  it('a missing step is an error that names both versions', () => {
    const old = { ...copy(createEmptyProject()), schemaVersion: 1 };
    expect(failureOf(() => migrateProjectData(old, { 2: stamp }, 3)).message).toBe(
      'This project uses schema 1, which this editor can no longer upgrade (no migration to 2).',
    );
    expect(failureOf(() => migrateProjectData(old, { 1: stamp }, 3)).message).toBe(
      'This project uses schema 2, which this editor can no longer upgrade (no migration to 3).',
    );
  });

  it('only looks at the table\'s own entries (inherited keys are not migrations)', () => {
    const old = { ...copy(createEmptyProject()), schemaVersion: 1 };
    const inherited = Object.create({ 1: stamp }) as Record<number, Migration>;
    expect(failureOf(() => migrateProjectData(old, inherited, 2)).message).toMatch(/no migration to 2/);
  });

  it('a newer version is refused, the current one is accepted, an older one is upgraded', () => {
    const at = (schemaVersion: number) => ({ ...copy(createEmptyProject()), schemaVersion });
    expect(failureOf(() => migrateProjectData(at(3), {}, 2)).message).toContain('schema 3; this editor understands up to 2');
    expect(migrateProjectData(at(2), {}, 2).migratedFrom).toBeNull();
    expect(migrateProjectData(at(1), { 1: (p) => p }, 2).migratedFrom).toBe(1);
  });

  it('does not touch the caller\'s object when a step mutates its argument', () => {
    const old = { ...copy(createEmptyProject()), schemaVersion: 1, name: 'orig' };
    const before = JSON.stringify(old);
    migrateProjectData(old, { 1: (p) => ((p.name = 'changed'), p) }, 2);
    expect(JSON.stringify(old)).toBe(before);
  });

  it('refuses versions that are not whole numbers of 1 or more', () => {
    for (const schemaVersion of [0, -3, 1.5, '2', null, true, [], {}]) {
      expect(failureOf(() => migrateProjectData({ ...copy(createEmptyProject()), schemaVersion }, {}, 2)).message).toContain('invalid "schemaVersion"');
    }
    expect(migrateProjectData({ ...copy(createEmptyProject()), schemaVersion: 1 }, { 1: (p) => p }, 2).project.schemaVersion).toBe(2);
  });
});
