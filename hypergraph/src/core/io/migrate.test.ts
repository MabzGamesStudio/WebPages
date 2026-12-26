import { describe, expect, it } from 'vitest';
import { createDefaultSettings } from '../appearance/defaults';
import { CURRENT_SCHEMA_VERSION, createEmptyProject } from '../model/factories';
import { createRichProject } from '../testing/richProject';
import { ProjectFileError } from './errors';
import { type Migration, hydrateDefaults, migrateProject, migrateProjectData } from './migrate';

const copy = <T,>(value: T): any => JSON.parse(JSON.stringify(value));

function failureOf(run: () => unknown): ProjectFileError {
  try {
    run();
  } catch (error) {
    expect(error).toBeInstanceOf(ProjectFileError);
    return error as ProjectFileError;
  }
  throw new Error('expected a ProjectFileError');
}

describe('migrateProject: version handling', () => {
  it('rejects things that are not a JSON object', () => {
    for (const value of [null, 7, 'text', [], undefined]) {
      expect(failureOf(() => migrateProject(value)).message).toBe('This file is not a hypergraph project (the top level must be a JSON object).');
    }
  });

  it('rejects invalid schema versions', () => {
    for (const schemaVersion of [0, -1, 1.5, '1', null, Number.NaN, true]) {
      expect(failureOf(() => migrateProject({ ...copy(createEmptyProject()), schemaVersion })).message).toBe(
        'The project file has an invalid "schemaVersion" (it must be a whole number, 1 or higher).',
      );
    }
  });

  it('refuses a file from a newer editor and says which versions are involved', () => {
    const error = failureOf(() => migrateProject({ ...copy(createEmptyProject()), schemaVersion: CURRENT_SCHEMA_VERSION + 1 }));
    expect(error.message).toBe(
      `This project was saved by a newer version of the editor (schema ${CURRENT_SCHEMA_VERSION + 1}; this editor understands up to ${CURRENT_SCHEMA_VERSION}). Update the editor to open it.`,
    );
  });

  it('takes a current file as it is and never touches the input', () => {
    const { project } = createRichProject();
    const raw = copy(project);
    const before = JSON.stringify(raw);
    const result = migrateProjectData(raw);
    expect(result.project).toEqual(raw);
    expect(result.project).not.toBe(raw);
    expect(result.migratedFrom).toBeNull();
    expect(JSON.stringify(raw)).toBe(before);
  });

  it('treats a missing schemaVersion as current', () => {
    const raw = copy(createEmptyProject());
    delete raw.schemaVersion;
    const result = migrateProjectData(raw);
    expect(result.project.schemaVersion).toBe(CURRENT_SCHEMA_VERSION);
    expect(result.migratedFrom).toBeNull();
  });

  it('strips prototype-polluting keys while copying', () => {
    const raw = JSON.parse(JSON.stringify(createEmptyProject()).replace('"name":"Untitled hypergraph"', '"name":"x","__proto__":{"polluted":true},"constructor":{"a":1}'));
    const out = migrateProject(raw) as unknown as Record<string, unknown>;
    expect(Object.hasOwn(out, '__proto__')).toBe(false);
    expect(Object.hasOwn(out, 'constructor')).toBe(false);
    expect(({} as Record<string, unknown>).polluted).toBeUndefined();
  });
});

describe('migrateProjectData: chaining', () => {
  /** A "version 1" file as the pretend future schema 3 would find it. */
  const v1 = (): any => ({ ...copy(createEmptyProject()), schemaVersion: 1 });

  it('applies the steps in order, one version at a time', () => {
    const seen: number[] = [];
    const migrations: Record<number, Migration> = {
      1: (p) => {
        seen.push(1);
        p.name = `${String(p.name)}+1`;
        return p;
      },
      2: (p) => {
        seen.push(2);
        p.name = `${String(p.name)}+2`;
        expect(p.schemaVersion).toBe(2); // the runner already stamped the new version
        return p;
      },
    };
    const result = migrateProjectData(v1(), migrations, 3);
    expect(seen).toEqual([1, 2]);
    expect(result.project.name).toBe('Untitled hypergraph+1+2');
    expect(result.project.schemaVersion).toBe(3);
    expect(result.migratedFrom).toBe(1);
  });

  it('starts at the file\'s own version', () => {
    const seen: number[] = [];
    const migrations: Record<number, Migration> = {
      1: (p) => (seen.push(1), p),
      2: (p) => (seen.push(2), p),
    };
    const raw = { ...v1(), schemaVersion: 2 };
    const result = migrateProjectData(raw, migrations, 3);
    expect(seen).toEqual([2]);
    expect(result.migratedFrom).toBe(2);
  });

  it('lets a step rename fields, and checks the shape AFTER the last step', () => {
    const migrations: Record<number, Migration> = {
      1: (p) => {
        p.name = p.title; // pretend v1 called it "title"
        delete p.title;
        return p;
      },
    };
    const raw = { ...v1(), title: 'Old name' };
    delete raw.name;
    expect(migrateProjectData(raw, migrations, 2).project.name).toBe('Old name');

    const broken: Record<number, Migration> = { 1: (p) => ({ ...p, views: 'oops' }) };
    expect(failureOf(() => migrateProjectData(v1(), broken, 2)).message).toMatch(/^The project file is not valid \(\d+ problems?\)\. First: views: expected an object, got a string$/);
  });

  it('ignores a schemaVersion written by a step', () => {
    const migrations: Record<number, Migration> = { 1: (p) => ({ ...p, schemaVersion: 99 }) };
    expect(migrateProjectData(v1(), migrations, 2).project.schemaVersion).toBe(2);
  });

  it('does not let a step change the caller\'s data', () => {
    const raw = v1();
    const before = JSON.stringify(raw);
    migrateProjectData(raw, { 1: (p) => ((p.name = 'changed'), p) }, 2);
    expect(JSON.stringify(raw)).toBe(before);
  });

  it('explains when a step is missing', () => {
    expect(failureOf(() => migrateProjectData(v1(), {}, 2)).message).toBe(
      'This project uses schema 1, which this editor can no longer upgrade (no migration to 2).',
    );
    // inherited keys do not count as steps
    expect(failureOf(() => migrateProjectData(v1(), Object.create({ 1: (p: any) => p }), 2)).message).toMatch(/no migration to 2/);
  });
});

describe('hydrateDefaults', () => {
  it('turns a bare object into a valid empty project', () => {
    const project = migrateProject({ schemaVersion: 1 });
    expect(project.name).toBe('Untitled hypergraph');
    expect(project.id).toMatch(/^proj_/);
    expect(project.createdAt).toBe(project.updatedAt);
    expect(Object.keys(project.views)).toHaveLength(1);
    expect(project.views[project.rootViewId].name).toBe('Root');
    expect(project.settings).toEqual(createDefaultSettings());
    expect(Object.keys(project.registry).sort()).toEqual(['color', 'dataKey', 'font', 'gradient', 'image', 'tag']);
  });

  it('fills a hand-written graph: ids from keys, object and edge defaults, root view from the first view', () => {
    const project = migrateProject({
      views: {
        main: {
          nodes: { a: { position: { x: 1, y: 2 } }, b: { name: 'Bee', position: { x: 5, y: 6 }, tags: ['x'] } },
          edges: { e1: { tail: 'a', head: 'b' } },
        },
      },
    });
    const view = project.views.main;
    expect(project.rootViewId).toBe('main');
    expect(view).toMatchObject({ id: 'main', name: 'View', zOrder: ['a', 'b', 'e1'], initialViewport: { x: 0, y: 0, zoom: 1 } });
    expect(view.nodes.a).toEqual({
      id: 'a',
      kind: 'node',
      name: 'Node',
      tags: [],
      subgraph: null,
      position: { x: 1, y: 2 },
      data: [],
      buttons: [],
      info: null,
      locked: false,
      hidden: false,
      portal: null,
      appearance: {},
    });
    expect(view.nodes.b).toMatchObject({ name: 'Bee', tags: ['x'] });
    expect(view.edges.e1).toEqual({
      id: 'e1',
      kind: 'edge',
      name: 'Edge',
      tags: [],
      subgraph: null,
      position: { x: 0, y: 0 },
      data: [],
      buttons: [],
      info: null,
      locked: false,
      hidden: false,
      tail: 'a',
      head: 'b',
      geometry: { kind: 'straight' },
      badgePlacement: 'auto',
      appearance: {},
    });
  });

  it('keeps an explicit rootViewId and values that are present', () => {
    const project = migrateProject({
      id: 'mine',
      name: 'Mine',
      createdAt: '2020-01-01T00:00:00.000Z',
      updatedAt: '2021-01-01T00:00:00.000Z',
      rootViewId: 'second',
      views: { first: {}, second: {} },
    });
    expect(project).toMatchObject({ id: 'mine', name: 'Mine', createdAt: '2020-01-01T00:00:00.000Z', updatedAt: '2021-01-01T00:00:00.000Z', rootViewId: 'second' });
  });

  it('merges a partial settings block over the defaults', () => {
    const project = migrateProject({ settings: { gridSize: 10, zoomLimits: { max: 4 }, defaultNodeAppearance: { opacity: 0.5 } } });
    const defaults = createDefaultSettings();
    expect(project.settings.gridSize).toBe(10);
    expect(project.settings.zoomLimits).toEqual({ min: defaults.zoomLimits.min, max: 4 });
    expect(project.settings.defaultNodeAppearance.opacity).toBe(0.5);
    expect(project.settings.defaultNodeAppearance.shape).toBe(defaults.defaultNodeAppearance.shape);
    expect(project.settings.backgroundColor).toBe(defaults.backgroundColor);
  });

  it('fills registry kinds and entry fields', () => {
    const project = migrateProject({ registry: { tag: { hot: { style: { node: { opacity: 0.5 } } } } } });
    expect(project.registry.tag.hot).toEqual({ key: 'hot', kind: 'tag', usageCount: 0, pinned: false, style: { node: { opacity: 0.5 } } });
    expect(project.registry.color).toEqual({});
  });

  it('never "fixes" a wrong value: it is left in place and the shape check reports it', () => {
    const error = failureOf(() => migrateProject({ name: 5, settings: 'x', views: { a: { nodes: { n: { position: 'here' } } } } }));
    expect(error.problems).toEqual(
      expect.arrayContaining(['name: expected a string, got a number', 'settings: expected an object, got a string', 'views.a.nodes.n.position: expected an object, got a string']),
    );
    expect(error.message).toMatch(/^The project file is not valid \(3 problems\)\. First: /);
  });

  it('keeps a zOrder that is present, even an odd one (repair deals with it later)', () => {
    const project = migrateProject({ views: { v: { nodes: { a: {}, b: {} }, zOrder: ['b'] } } });
    expect(project.views.v.zOrder).toEqual(['b']);
    const empty = migrateProject({ views: { v: { nodes: { a: {} }, zOrder: [] } } });
    expect(empty.views.v.zOrder).toEqual([]);
  });

  it('skips containers that are not objects instead of crashing', () => {
    const error = failureOf(() => migrateProject({ views: { a: 5, b: { nodes: 3, edges: [] } }, registry: { tag: 4 } }));
    expect(error.problems.length).toBeGreaterThan(0);
  });

  it('is usable on its own and mutates only what it is given', () => {
    const data: Record<string, unknown> = {};
    expect(hydrateDefaults(data)).toBe(data);
    expect(Object.keys(data)).toEqual(expect.arrayContaining(['id', 'name', 'settings', 'registry', 'views', 'rootViewId']));
  });

  it('reports "1 problem" in the singular', () => {
    const raw = copy(createEmptyProject());
    raw.name = 4;
    expect(failureOf(() => migrateProject(raw)).message).toBe('The project file is not valid (1 problem). First: name: expected a string, got a number');
  });
});
