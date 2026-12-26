import { describe, expect, it, vi } from 'vitest';
import { produce } from 'immer';

vi.mock('../../platform/fileDialog', () => ({ downloadTextFile: vi.fn(), pickTextFile: vi.fn() }));

import { createHarness } from '../testing/harness';
import { createRichProject } from '../testing/richProject';
import { extractViewProject, importAsSubgraph, safeFileName } from './importExport';

const portalNodes = (project: any, viewId: string): any[] => Object.values<any>(project.views[viewId].nodes).filter((node) => node.portal);

describe('safeFileName', () => {
  it('squeezes a run of unsafe characters into one dash', () => {
    expect(safeFileName('a::b')).toBe('a-b');
    expect(safeFileName('a\u0001\u0002\u0003b')).toBe('a-b');
    expect(safeFileName('a/\\?*"<>|b')).toBe('a-b');
    expect(safeFileName('a\u007f\u007fb')).toBe('a-b');
  });

  it('replaces each kind of unsafe character', () => {
    for (const ch of ['\u0000', '\u001f', '\u007f', '\\', '/', ':', '*', '?', '"', '<', '>', '|']) {
      expect(safeFileName(`a${ch}b`), JSON.stringify(ch)).toBe('a-b');
    }
    for (const ch of [' ', '_', '-', '.', 'é', '日', '(', ')', '#', '&']) {
      expect(safeFileName(`a${ch}b`), JSON.stringify(ch)).toContain('b');
    }
  });
});

describe('extractViewProject: robustness', () => {
  it('does not share the registry or the settings with the source project', () => {
    const { project, rootId } = createRichProject();
    const out = extractViewProject(project, rootId);
    expect(out.registry).not.toBe(project.registry);
    expect(out.registry.tag).not.toBe(project.registry.tag);
    expect(out.settings).not.toBe(project.settings);
    expect(out.settings.zoomLimits).not.toBe(project.settings.zoomLimits);
    expect(out.settings).toEqual(project.settings);
  });

  it('hands over portals that are in sync even when the source had lost one', () => {
    const { project, rootId, insideA } = createRichProject();
    const before = portalNodes(project, insideA);
    expect(before.length).toBeGreaterThan(0);
    const damaged = produce(project, (draft) => {
      const view = draft.views[insideA];
      const lost = Object.values(view.nodes).find((node) => node.portal);
      if (!lost) throw new Error('fixture has no portal');
      delete view.nodes[lost.id];
      view.zOrder = view.zOrder.filter((id) => id !== lost.id);
      for (const edge of Object.values(view.edges)) if (edge.tail === lost.id || edge.head === lost.id) delete view.edges[edge.id];
      view.zOrder = view.zOrder.filter((id) => id in view.nodes || id in view.edges);
    });
    expect(portalNodes(damaged, insideA).length).toBe(before.length - 1);
    expect(portalNodes(extractViewProject(damaged, rootId), insideA).length).toBe(before.length);
  });

  it('ignores a subgraph link that points at a view that does not exist', () => {
    const { project, rootId, A, insideA } = createRichProject();
    const broken = produce(project, (draft) => {
      draft.views[rootId].nodes[A.id].subgraph = 'ghost';
    });
    const out = extractViewProject(broken, rootId);
    expect(Object.keys(out.views)).not.toContain('ghost');
    expect(Object.keys(out.views)).not.toContain(insideA);
    expect(out.views[rootId]).toBeDefined();
    expect(out.views[rootId].nodes[A.id].subgraph).toBe('ghost'); // left as it was; repair on load deals with it
  });
});

describe('importAsSubgraph: tag styles', () => {
  it('copies only tag entries that carry a style, and creates no empty entries', () => {
    const h = createHarness();
    const X = h.node('X', 0, 0);
    const incoming = JSON.parse(JSON.stringify(createRichProject().project));
    incoming.registry.tag.plain = { key: 'plain', kind: 'tag', usageCount: 1, pinned: false };
    const result = produce(h.project, (draft) => {
      importAsSubgraph(draft, h.rootId, { kind: 'node', id: X.id }, incoming);
    });
    expect(Object.keys(result.registry.tag)).not.toContain('plain');
    expect(result.registry.tag.hot?.style).toBeDefined();
  });
});
