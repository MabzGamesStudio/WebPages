import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Project } from '../../types';
import * as fileDialog from '../../platform/fileDialog';
import { ModelError } from '../model/errors';
import { validateProject } from '../model/validation';
import { createHarness, portalsOf } from '../testing/harness';
import { createRichProject } from '../testing/richProject';
import { ProjectFileError } from './errors';
import {
  exportProjectFile,
  exportViewFile,
  extractViewProject,
  importAsSubgraph,
  importProjectFile,
  projectFileName,
  remapIdsForMerge,
  safeFileName,
} from './importExport';
import { deserializeProject, serializeProject } from './serialize';

vi.mock('../../platform/fileDialog', () => ({
  downloadTextFile: vi.fn(),
  pickTextFile: vi.fn(),
}));

const download = vi.mocked(fileDialog.downloadTextFile);
const pick = vi.mocked(fileDialog.pickTextFile);

beforeEach(() => {
  download.mockReset();
  pick.mockReset();
});

const allIds = (project: Project): string[] =>
  Object.values(project.views).flatMap((v) => [v.id, ...Object.keys(v.nodes), ...Object.keys(v.edges)]);

describe('file names', () => {
  it('keeps ordinary names', () => {
    expect(safeFileName('My graph')).toBe('My graph');
    expect(safeFileName('Größe & Ärger')).toBe('Größe & Ärger');
    expect(projectFileName('My graph')).toBe('My graph.hypergraph.json');
  });

  it('replaces separators and characters Windows rejects', () => {
    expect(safeFileName('a/b\\c:d*e?f"g<h>i|j')).toBe('a-b-c-d-e-f-g-h-i-j');
    expect(safeFileName('x\u0000y\u001fz\u007fw')).toBe('x-y-z-w');
    expect(safeFileName('../../etc/passwd')).toBe('etc-passwd');
  });

  it('trims dots, dashes and whitespace at the ends, and squeezes inner whitespace', () => {
    expect(safeFileName('  ..name..  ')).toBe('name');
    expect(safeFileName('--name--')).toBe('name');
    expect(safeFileName('a    b\t\nc')).toBe('a b c');
  });

  it('falls back when nothing is left, and limits the length', () => {
    expect(safeFileName('')).toBe('hypergraph');
    expect(safeFileName('   ')).toBe('hypergraph');
    expect(safeFileName('///')).toBe('hypergraph');
    expect(safeFileName('...', 'fallback')).toBe('fallback');
    expect(safeFileName('x'.repeat(200))).toHaveLength(80);
    expect(safeFileName(`${'x'.repeat(79)} y`)).toBe('x'.repeat(79));
  });
});

describe('exporting', () => {
  it('downloads the whole project under its name', async () => {
    const { project } = createRichProject();
    await exportProjectFile({ ...project, name: 'Rich: demo' });
    expect(download).toHaveBeenCalledTimes(1);
    const [fileName, text] = download.mock.calls[0];
    expect(fileName).toBe('Rich- demo.hypergraph.json');
    expect(deserializeProject(text)).toEqual({ ...project, name: 'Rich: demo' });
  });

  it('downloads one view as a standalone project', async () => {
    const { project, insideA } = createRichProject();
    await exportViewFile(project, insideA);
    const [fileName, text] = download.mock.calls[0];
    expect(fileName).toBe(`${safeFileName(`${project.name}: Inside A`)}.hypergraph.json`);
    expect(deserializeProject(text).rootViewId).toBe(insideA);
  });

  it('exporting an unknown view fails with a readable error and downloads nothing', async () => {
    const { project } = createRichProject();
    await expect(exportViewFile(project, 'view_nope')).rejects.toThrow('View "view_nope" does not exist.');
    expect(download).not.toHaveBeenCalled();
  });
});

describe('extractViewProject', () => {
  it('exporting the root keeps every reachable view and drops unreachable ones', () => {
    const { project, rootId, insideA, insideBC, insideInner } = createRichProject();
    const withOrphan: Project = {
      ...project,
      views: { ...project.views, view_orphan: { id: 'view_orphan', name: 'Orphan', nodes: {}, edges: {}, zOrder: [], initialViewport: { x: 0, y: 0, zoom: 1 } } },
    };
    const extracted = extractViewProject(withOrphan, rootId);
    expect(Object.keys(extracted.views).sort()).toEqual([rootId, insideA, insideBC, insideInner].sort());
    expect(extracted.rootViewId).toBe(rootId);
    expect(extracted.name).toBe(project.name);
    expect(validateProject(extracted)).toEqual([]);
  });

  it('a subgraph becomes the root: its own subgraphs come along, everything else stays behind', () => {
    const { project, rootId, insideA, insideBC, insideInner } = createRichProject();
    const extracted = extractViewProject(project, insideA);
    expect(extracted.rootViewId).toBe(insideA);
    expect(Object.keys(extracted.views).sort()).toEqual([insideA, insideInner].sort());
    expect(extracted.views[rootId]).toBeUndefined();
    expect(extracted.views[insideBC]).toBeUndefined();
    expect(extracted.name).toBe(`${project.name}: Inside A`);
    expect(validateProject(extracted)).toEqual([]);
  });

  it('turns the exported view\'s portals into ordinary nodes, keeping names, positions and edges', () => {
    const { project, insideA } = createRichProject();
    const before = project.views[insideA];
    const portalsBefore = Object.values(before.nodes).filter((n) => n.portal !== null);
    expect(portalsBefore.length).toBeGreaterThan(0);

    const view = extractViewProject(project, insideA).views[insideA];
    expect(Object.keys(view.nodes)).toEqual(Object.keys(before.nodes));
    expect(Object.values(view.nodes).every((n) => n.portal === null)).toBe(true);
    for (const portal of portalsBefore) {
      expect(view.nodes[portal.id]).toMatchObject({ name: portal.name, position: portal.position });
    }
    expect(Object.keys(view.edges)).toEqual(Object.keys(before.edges));
  });

  it('keeps the portals of views nested inside the export', () => {
    const { project, insideA, insideInner } = createRichProject();
    const extracted = extractViewProject(project, insideA);
    expect(portalsOf(extracted, insideInner).map((n) => n.id)).toEqual(portalsOf(project, insideInner).map((n) => n.id));
    expect(portalsOf(extracted, insideInner).length).toBeGreaterThan(0);
  });

  it('gives the export its own identity and leaves the source untouched', () => {
    const { project, insideA } = createRichProject();
    const before = JSON.stringify(project);
    const extracted = extractViewProject(project, insideA);
    expect(extracted.id).not.toBe(project.id);
    expect(extracted.id).toMatch(/^proj_/);
    expect(extracted.createdAt).toBe(extracted.updatedAt);
    expect(extracted.schemaVersion).toBe(project.schemaVersion);
    expect(extracted.settings).toEqual(project.settings);
    expect(JSON.stringify(project)).toBe(before);
  });

  it('recounts the registry for what is left in the export', () => {
    const { project, insideBC } = createRichProject();
    expect(project.registry.tag.hot.usageCount).toBe(1); // node A in the root view
    const extracted = extractViewProject(project, insideBC);
    expect(extracted.registry.tag.hot?.usageCount ?? 0).toBe(0);
    expect(extracted.registry.tag.hot?.style).toBeDefined(); // the shared style travels with it
  });

  it('survives a save and load without any repair', async () => {
    const { project, insideA } = createRichProject();
    const extracted = extractViewProject(project, insideA);
    const loaded = deserializeProject(serializeProject(extracted));
    expect(loaded).toEqual(extracted);
  });

  it('throws a readable error for an unknown view', () => {
    const { project } = createRichProject();
    expect(() => extractViewProject(project, 'view_nope')).toThrow(ProjectFileError);
    expect(() => extractViewProject(project, 'view_nope')).toThrow('View "view_nope" does not exist.');
  });
});

describe('importProjectFile', () => {
  it('resolves null when the picker is cancelled', async () => {
    pick.mockResolvedValue(null);
    expect(await importProjectFile()).toBeNull();
    expect(pick).toHaveBeenCalledWith('.json,application/json');
  });

  it('loads and validates the chosen file', async () => {
    const { project } = createRichProject();
    pick.mockResolvedValue({ name: 'x.json', text: serializeProject(project) });
    const result = await importProjectFile();
    expect(result?.project).toEqual(project);
    expect(result?.issues).toEqual([]);
  });

  it('reports the repairs it had to make', async () => {
    const { project, rootId, AB } = createRichProject();
    const raw = JSON.parse(serializeProject(project));
    raw.views[rootId].edges[AB.id].tail = 'node_gone';
    pick.mockResolvedValue({ name: 'x.json', text: JSON.stringify(raw) });
    const result = await importProjectFile();
    expect(result?.issues.map((i) => i.code)).toEqual(['dangling-edge-endpoint']);
  });

  it('rejects with a readable error for a file that is not a project', async () => {
    pick.mockResolvedValue({ name: 'x.json', text: '{ nope' });
    await expect(importProjectFile()).rejects.toThrow(/^The file is not valid JSON/);
  });
});

describe('remapIdsForMerge', () => {
  it('returns the very same project when nothing collides', () => {
    const existing = createRichProject().project;
    const incoming = createRichProject().project; // random ids: no overlap
    expect(remapIdsForMerge(existing, incoming)).toBe(incoming);
  });

  it('gives every colliding id a fresh one and never reuses an id of either project', () => {
    const { project } = createRichProject();
    const remapped = remapIdsForMerge(project, project);
    const before = new Set(allIds(project));
    const after = allIds(remapped);
    expect(after).toHaveLength(before.size);
    expect(new Set(after).size).toBe(after.length);
    expect(after.some((id) => before.has(id))).toBe(false);
  });

  it('rewrites every reference so the result is a consistent project', () => {
    const { project } = createRichProject();
    const remapped = remapIdsForMerge(project, project);
    expect(validateProject(remapped)).toEqual([]);
    expect(remapped.rootViewId).not.toBe(project.rootViewId);
    expect(remapped.views[remapped.rootViewId]).toBeDefined();
  });

  it('keeps names, structure and creation order', () => {
    const { project, rootId } = createRichProject();
    const remapped = remapIdsForMerge(project, project);
    const names = (p: Project, viewId: string) => Object.values(p.views[viewId].nodes).map((n) => n.name);
    expect(names(remapped, remapped.rootViewId)).toEqual(names(project, rootId));
    expect(Object.values(remapped.views[remapped.rootViewId].edges).map((e) => e.name)).toEqual(Object.values(project.views[rootId].edges).map((e) => e.name));
    expect(Object.keys(remapped.views)).toHaveLength(Object.keys(project.views).length);
    // zOrder follows the new ids
    const root = remapped.views[remapped.rootViewId];
    expect([...root.zOrder].sort()).toEqual([...Object.keys(root.nodes), ...Object.keys(root.edges)].sort());
  });

  it('rewrites edge endpoints, subgraph links and portal references', () => {
    const { project, insideA } = createRichProject();
    const remapped = remapIdsForMerge(project, project);
    const root = remapped.views[remapped.rootViewId];
    for (const edge of Object.values(root.edges)) {
      expect(root.nodes[edge.tail]).toBeDefined();
      expect(root.nodes[edge.head]).toBeDefined();
    }
    const holder = Object.values(root.nodes).find((n) => n.subgraph !== null);
    expect(holder?.subgraph).not.toBe(insideA);
    expect(remapped.views[holder?.subgraph ?? '']).toBeDefined();
    const newInsideA = remapped.views[holder?.subgraph ?? ''];
    const portal = Object.values(newInsideA.nodes).find((n) => n.portal?.role === 'outgoing');
    expect(root.edges[portal?.portal?.represents ?? '']).toBeDefined();
  });

  it('renames only what collides', () => {
    const existing = createRichProject();
    const incoming = createRichProject();
    // make exactly one node id of the incoming project collide with the existing project
    const clash = existing.A.id;
    const raw = JSON.parse(JSON.stringify(incoming.project).replaceAll(incoming.A.id, clash)) as Project;
    const remapped = remapIdsForMerge(existing.project, raw);

    const ids = allIds(remapped);
    expect(ids).not.toContain(clash);
    const unchanged = allIds(raw).filter((id) => id !== clash);
    for (const id of unchanged) expect(ids).toContain(id);
    expect(ids).toHaveLength(allIds(raw).length);
    expect(validateProject(remapped)).toEqual([]);
  });

  it('renames a colliding view and the root view reference', () => {
    const { project, rootId } = createRichProject();
    const incoming = createRichProject();
    const raw = JSON.parse(JSON.stringify(incoming.project).replaceAll(incoming.rootId, rootId)) as Project;
    const remapped = remapIdsForMerge(project, raw);
    expect(remapped.rootViewId).not.toBe(rootId);
    expect(remapped.views[remapped.rootViewId].id).toBe(remapped.rootViewId);
    expect(Object.keys(remapped.views)).not.toContain(rootId);
  });

  it('uses prefixed ids and does not change its inputs', () => {
    const { project, rootId } = createRichProject();
    const before = JSON.stringify(project);
    const remapped = remapIdsForMerge(project, project);
    expect(JSON.stringify(project)).toBe(before);
    expect(remapped.rootViewId).toMatch(/^view_/);
    expect(Object.keys(remapped.views[remapped.rootViewId].nodes)[0]).toMatch(/^node_/);
    expect(Object.keys(remapped.views[remapped.rootViewId].edges)[0]).toMatch(/^edge_/);
    expect(rootId).toBeDefined();
  });
});

describe('importAsSubgraph', () => {
  function setup() {
    const h = createHarness();
    const X = h.node('X', 0, 0);
    const Y = h.node('Y', 200, 0);
    const XY = h.edge(X, Y, 'XY');
    return { h, X, Y, XY };
  }

  it('adds the imported views and makes its root the subgraph of the chosen node', () => {
    const { h, X } = setup();
    const incoming = createRichProject().project;
    let newView = '';
    h.run('Import', (d) => {
      newView = importAsSubgraph(d, h.rootId, { kind: 'node', id: X.id }, incoming);
    });
    expect(h.view().nodes[X.id].subgraph).toBe(newView);
    expect(newView).toBe(incoming.rootViewId); // no collision: ids are kept
    expect(Object.keys(h.project.views)).toHaveLength(1 + Object.keys(incoming.views).length);
    expect(validateProject(h.project)).toEqual([]);
  });

  it('creates the portals for the new subgraph in the same undo step', () => {
    const { h, X, XY } = setup();
    const incoming = createRichProject().project;
    let newView = '';
    h.run('Import', (d) => {
      newView = importAsSubgraph(d, h.rootId, { kind: 'node', id: X.id }, incoming);
    });
    const portals = portalsOf(h.project, newView);
    expect(portals.map((n) => n.portal)).toEqual([{ role: 'outgoing', represents: XY.id }]);

    h.undo();
    expect(h.project.views[newView]).toBeUndefined();
    expect(h.view().nodes[X.id].subgraph).toBeNull();
  });

  it('works for an edge as the owner', () => {
    const { h, XY } = setup();
    let newView = '';
    h.run('Import', (d) => {
      newView = importAsSubgraph(d, h.rootId, { kind: 'edge', id: XY.id }, createRichProject().project);
    });
    expect(h.view().edges[XY.id].subgraph).toBe(newView);
    expect(portalsOf(h.project, newView).map((n) => n.portal?.role).sort()).toEqual(['edgeHead', 'edgeTail']);
  });

  it('regenerates colliding ids, so the same file can be imported twice', () => {
    const { h, X, Y } = setup();
    const incoming = createRichProject().project;
    let first = '';
    let second = '';
    h.run('Import 1', (d) => {
      first = importAsSubgraph(d, h.rootId, { kind: 'node', id: X.id }, incoming);
    });
    h.run('Import 2', (d) => {
      second = importAsSubgraph(d, h.rootId, { kind: 'node', id: Y.id }, incoming);
    });
    expect(second).not.toBe(first);
    expect(h.view().nodes[Y.id].subgraph).toBe(second);
    const ids = allIds(h.project);
    expect(new Set(ids).size).toBe(ids.length);
    expect(validateProject(h.project)).toEqual([]);
  });

  it('copies shared tag styles the project does not have yet, and keeps its own', () => {
    const { h, X } = setup();
    const incoming = createRichProject().project;
    h.run('Own style', (d) => {
      d.registry.tag.hot = { key: 'hot', kind: 'tag', usageCount: 0, pinned: false, style: { node: { opacity: 0.1 } } };
    });
    h.run('Import', (d) => {
      importAsSubgraph(d, h.rootId, { kind: 'node', id: X.id }, incoming);
    });
    expect(h.project.registry.tag.hot.style).toEqual({ node: { opacity: 0.1 } }); // not overwritten
    expect(h.project.registry.tag.portal).toBeDefined();
  });

  it('copies a tag style the project lacks', () => {
    const { h, X } = setup();
    const incoming = createRichProject().project;
    h.run('Import', (d) => {
      importAsSubgraph(d, h.rootId, { kind: 'node', id: X.id }, incoming);
    });
    expect(h.project.registry.tag.hot.style).toEqual(incoming.registry.tag.hot.style);
  });

  it('ignores the imported settings', () => {
    const { h, X } = setup();
    const incoming = createRichProject().project;
    const settingsBefore = h.project.settings;
    h.run('Import', (d) => {
      importAsSubgraph(d, h.rootId, { kind: 'node', id: X.id }, { ...incoming, settings: { ...incoming.settings, gridSize: 7 } });
    });
    expect(h.project.settings).toEqual(settingsBefore);
  });

  it('does not share objects with the imported project', () => {
    const { h, X } = setup();
    const incoming = createRichProject().project;
    h.run('Import', (d) => {
      importAsSubgraph(d, h.rootId, { kind: 'node', id: X.id }, incoming);
    });
    const importedRoot = h.project.views[incoming.rootViewId];
    expect(importedRoot).not.toBe(incoming.views[incoming.rootViewId]);
    const [key, original] = Object.entries(incoming.views[incoming.rootViewId].nodes)[0];
    expect(importedRoot.nodes[key]).toEqual(original);
    expect(importedRoot.nodes[key]).not.toBe(original);
  });

  it('refuses an owner that does not exist or already has a subgraph', () => {
    const { h, X } = setup();
    const incoming = createRichProject().project;
    h.run('Import', (d) => {
      importAsSubgraph(d, h.rootId, { kind: 'node', id: X.id }, incoming);
    });
    const before = h.project;
    expect(() => h.run('Again', (d) => importAsSubgraph(d, h.rootId, { kind: 'node', id: X.id }, createRichProject().project))).toThrow(new ModelError('"X" already has a subgraph.'));
    expect(() => h.run('Missing', (d) => importAsSubgraph(d, h.rootId, { kind: 'node', id: 'node_nope' }, incoming))).toThrow(ModelError);
    expect(() => h.run('Missing view', (d) => importAsSubgraph(d, 'view_nope', { kind: 'node', id: X.id }, incoming))).toThrow(/does not exist in view "view_nope"/);
    expect(h.project).toBe(before);
  });
});
