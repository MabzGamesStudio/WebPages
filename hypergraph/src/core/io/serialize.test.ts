import { describe, expect, it } from 'vitest';
import type { Project } from '../../types';
import { createEmptyProject } from '../model/factories';
import { validateProject } from '../model/validation';
import { createRichProject } from '../testing/richProject';
import { ProjectFileError } from './errors';
import { deserializeProject, loadProjectFromJson, serializeProject } from './serialize';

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

describe('serializeProject', () => {
  it('writes 2-space indented JSON with a trailing newline by default', () => {
    const project = createEmptyProject('Tiny');
    const text = serializeProject(project);
    expect(text.endsWith('}\n')).toBe(true);
    expect(text.startsWith('{\n  "schemaVersion": 1,\n  "id": ')).toBe(true);
    expect(JSON.parse(text)).toEqual(project);
  });

  it('can write one compact line', () => {
    const project = createEmptyProject();
    const text = serializeProject(project, { pretty: false });
    expect(text).not.toContain('\n');
    expect(JSON.parse(text)).toEqual(project);
    expect(serializeProject(project, { pretty: true })).toContain('\n');
  });

  it('keeps nodes and edges in creation order (the trigger resolver depends on it)', () => {
    const { project, rootId } = createRichProject();
    const text = serializeProject(project);
    const back = JSON.parse(text) as Project;
    expect(Object.keys(back.views[rootId].nodes)).toEqual(Object.keys(project.views[rootId].nodes));
    expect(Object.keys(back.views[rootId].edges)).toEqual(Object.keys(project.views[rootId].edges));
    expect(Object.keys(back.views)).toEqual(Object.keys(project.views));
  });

  it('refuses NaN and Infinity and names the field, instead of writing null', () => {
    const { project, rootId, A } = createRichProject();
    const broken = copy(project);
    broken.views[rootId].nodes[A.id].position.x = Number.NaN;
    expect(failureOf(() => serializeProject(broken)).message).toBe(`Cannot save: "views.${rootId}.nodes.${A.id}.position.x" is not a finite number.`);

    const inArray = copy(project);
    inArray.views[rootId].nodes[A.id].data[1].pairs.tags = [1, Number.POSITIVE_INFINITY];
    expect(failureOf(() => serializeProject(inArray)).message).toBe(`Cannot save: "views.${rootId}.nodes.${A.id}.data[1].pairs.tags[1]" is not a finite number.`);

    const atRoot = { ...createEmptyProject(), schemaVersion: Number.NaN } as Project;
    expect(failureOf(() => serializeProject(atRoot)).message).toBe('Cannot save: "schemaVersion" is not a finite number.');
  });

  it('refuses absurdly deep data instead of overflowing the stack', () => {
    const project = copy(createEmptyProject());
    let deep: unknown = 1;
    for (let i = 0; i < 300; i += 1) deep = [deep];
    project.name = deep;
    expect(failureOf(() => serializeProject(project)).message).toMatch(/^The project is nested too deeply to save \(at name/);
  });

  it('does not trip over null, strings and booleans', () => {
    const { project } = createRichProject();
    expect(() => serializeProject(project)).not.toThrow();
  });
});

describe('deserializeProject: round trip', () => {
  it('returns exactly what was saved, for a project that uses every feature', () => {
    const { project } = createRichProject();
    const result = loadProjectFromJson(serializeProject(project));
    expect(result.issues).toEqual([]);
    expect(result.migratedFrom).toBeNull();
    expect(result.project).toEqual(project);
    expect(validateProject(result.project)).toEqual([]);
  });

  it('is stable: saving a loaded project gives the same text', () => {
    const { project } = createRichProject();
    const once = serializeProject(project);
    expect(serializeProject(deserializeProject(once))).toBe(once);
  });

  it('keeps creation order and portals through a reload', () => {
    const { project, insideA } = createRichProject();
    const back = deserializeProject(serializeProject(project));
    expect(Object.values(back.views[insideA].nodes).map((n) => n.name)).toEqual(Object.values(project.views[insideA].nodes).map((n) => n.name));
    expect(Object.values(back.views[insideA].nodes).filter((n) => n.portal !== null)).toHaveLength(
      Object.values(project.views[insideA].nodes).filter((n) => n.portal !== null).length,
    );
  });

  it('deserializeProject returns the project of loadProjectFromJson', () => {
    const text = serializeProject(createRichProject().project);
    expect(deserializeProject(text)).toEqual(loadProjectFromJson(text).project);
  });
});

describe('loadProjectFromJson: unusable files', () => {
  it('explains invalid JSON', () => {
    expect(failureOf(() => loadProjectFromJson('{"a": ')).message).toMatch(/^The file is not valid JSON \(.+\)\.$/);
    expect(failureOf(() => loadProjectFromJson('')).message).toMatch(/^The file is not valid JSON/);
    expect(failureOf(() => loadProjectFromJson('not json')).message).toMatch(/^The file is not valid JSON/);
  });

  it('rejects JSON that is not a project', () => {
    expect(failureOf(() => loadProjectFromJson('[1,2]')).message).toMatch(/not a hypergraph project/);
    expect(failureOf(() => loadProjectFromJson('"hello"')).message).toMatch(/not a hypergraph project/);
    expect(failureOf(() => loadProjectFromJson('null')).message).toMatch(/not a hypergraph project/);
  });

  it('rejects a project from a newer editor', () => {
    const text = JSON.stringify({ ...copy(createEmptyProject()), schemaVersion: 99 });
    expect(failureOf(() => loadProjectFromJson(text)).message).toMatch(/newer version of the editor \(schema 99/);
  });

  it('rejects a project with wrong types and lists the problems', () => {
    const raw = copy(createEmptyProject());
    raw.views[raw.rootViewId].zOrder = 'front';
    const error = failureOf(() => loadProjectFromJson(JSON.stringify(raw)));
    expect(error.problems).toEqual([`views.${raw.rootViewId}.zOrder: expected an array, got a string`]);
  });

  it('accepts a leading byte order mark', () => {
    const text = `﻿${serializeProject(createEmptyProject('Bom'))}`;
    expect(loadProjectFromJson(text).project.name).toBe('Bom');
  });
});

describe('loadProjectFromJson: repair and report', () => {
  it('repairs structural damage and reports what it found', () => {
    const { project, rootId, AB, B } = createRichProject();
    const raw = copy(project);
    // edge pointing at a node that does not exist; a subgraph link to a missing view
    raw.views[rootId].edges[AB.id].head = 'node_gone';
    raw.views[rootId].nodes[B.id].subgraph = 'view_gone';

    const result = loadProjectFromJson(JSON.stringify(raw));
    expect(result.issues.map((i) => i.code).sort()).toEqual(['dangling-edge-endpoint', 'dangling-subgraph']);
    expect(result.project.views[rootId].edges[AB.id]).toBeUndefined();
    expect(result.project.views[rootId].nodes[B.id].subgraph).toBeNull();
    expect(validateProject(result.project)).toEqual([]);
  });

  it('gives duplicate ids fresh ones', () => {
    const { project, rootId, A, B } = createRichProject();
    const raw = copy(project);
    raw.views[rootId].nodes[B.id].id = A.id; // stored under B's key but claims A's id
    const result = loadProjectFromJson(JSON.stringify(raw));
    expect(result.issues.some((i) => i.code === 'id-key-mismatch' || i.code === 'duplicate-id')).toBe(true);
    expect(validateProject(result.project).filter((i) => i.severity === 'error')).toEqual([]);
  });

  it('creates the portals a hand-written file left out', () => {
    const file = {
      views: {
        root: { nodes: { x: { name: 'X', position: { x: 0, y: 0 }, subgraph: 'inner' }, y: { position: { x: 100, y: 0 } } }, edges: { e: { tail: 'x', head: 'y', name: 'out' } } },
        inner: { nodes: { z: { position: { x: 0, y: 0 } } } },
      },
      rootViewId: 'root',
    };
    const result = loadProjectFromJson(JSON.stringify(file));
    expect(result.issues.map((i) => i.code)).toEqual(['portal-mismatch']);
    const portals = Object.values(result.project.views.inner.nodes).filter((n) => n.portal !== null);
    expect(portals.map((n) => n.portal?.role)).toEqual(['outgoing']);
    expect(portals[0].portal?.represents).toBe('e');
  });

  it('rebuilds the registry usage counts from the objects', () => {
    const file = {
      views: { root: { nodes: { a: { tags: ['red', 'big'], position: { x: 0, y: 0 } }, b: { tags: ['red'], position: { x: 9, y: 0 } } } } },
      registry: { tag: { red: { usageCount: 99, pinned: true }, ghost: { usageCount: 3 } } },
    };
    const { project } = loadProjectFromJson(JSON.stringify(file));
    expect(project.registry.tag.red).toMatchObject({ usageCount: 2, pinned: true });
    expect(project.registry.tag.big).toMatchObject({ usageCount: 1, pinned: false });
    expect(project.registry.tag.ghost).toBeUndefined(); // unused and not pinned
  });

  it('reports migratedFrom only when a migration ran', () => {
    expect(loadProjectFromJson(serializeProject(createEmptyProject())).migratedFrom).toBeNull();
  });

  it('a healthy file produces no issues', () => {
    expect(loadProjectFromJson(serializeProject(createEmptyProject())).issues).toEqual([]);
  });
});
