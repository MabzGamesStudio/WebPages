import { describe, expect, it } from 'vitest';
import { createHarness } from '../testing/harness';
import { updateNode } from '../model/mutations';
import { applyRegistryEntry, collectRegistry, listRegistryEntries, renameRegistryEntry, setTagStyle } from './projectRegistry';

describe('project registry', () => {
  it('collects tags, colors, fonts and data keys automatically, inside the same undo step', () => {
    const h = createHarness();
    const A = h.node('A');
    h.run('Edit', (d) =>
      updateNode(d, h.rootId, A.id, {
        tags: ['todo', 'urgent'],
        data: [{ id: 'd1', name: 'info', kind: 'keyValue', pairs: { owner: 'me', due: 'soon' } }],
        appearance: { fill: { kind: 'solid', color: '#FF0000' } },
      }),
    );

    const r = h.project.registry;
    expect(Object.keys(r.tag)).toEqual(['todo', 'urgent']);
    expect(Object.keys(r.dataKey)).toEqual(['due', 'owner']);
    expect(r.color['#ff0000'].usageCount).toBe(1); // spelling normalized
    expect(Object.keys(r.font)).toEqual(['Inter, system-ui, sans-serif']);

    h.undo();
    expect(h.project.registry.tag).toEqual({}); // registry change undone with the edit
  });

  it('dedupes equivalent color spellings and counts usage across objects', () => {
    const h = createHarness();
    const A = h.node('A');
    const B = h.node('B');
    h.run('Colors', (d) => {
      updateNode(d, h.rootId, A.id, { appearance: { fill: { kind: 'solid', color: 'red' } } });
      updateNode(d, h.rootId, B.id, { appearance: { fill: { kind: 'solid', color: '#f00' } } });
    });
    expect(h.project.registry.color['#ff0000'].usageCount).toBe(2);
  });

  it('drops unused entries but keeps pinned ones and tags that carry a shared style', () => {
    const h = createHarness();
    const A = h.node('A');
    h.run('Tags', (d) => {
      updateNode(d, h.rootId, A.id, { tags: ['keep', 'drop'] });
      setTagStyle(d, 'keep', { node: { shape: 'diamond' } });
    });
    h.run('Untag', (d) => updateNode(d, h.rootId, A.id, { tags: [] }));
    expect(Object.keys(h.project.registry.tag)).toEqual(['keep']);
    expect(h.project.registry.tag.keep.usageCount).toBe(0);
    expect(h.project.registry.tag.keep.style).toBeDefined();
  });

  it('renames a tag everywhere, merging duplicates and moving its style', () => {
    const h = createHarness();
    const A = h.node('A');
    const B = h.node('B');
    h.run('Tags', (d) => {
      updateNode(d, h.rootId, A.id, { tags: ['todo'] });
      updateNode(d, h.rootId, B.id, { tags: ['todo', 'backlog'] });
      setTagStyle(d, 'todo', { node: { shape: 'star' } });
    });
    h.run('Rename', (d) => renameRegistryEntry(d, 'tag', 'todo', 'backlog'));
    expect(h.view().nodes[A.id].tags).toEqual(['backlog']);
    expect(h.view().nodes[B.id].tags).toEqual(['backlog']);
    expect(h.project.registry.tag.backlog.style).toBeDefined();
    expect(h.project.registry.tag.backlog.usageCount).toBe(2);
    expect(h.project.registry.tag.todo).toBeUndefined(); // the styled old tag must not linger at zero usage
  });

  it('renames a color across every slot that uses it', () => {
    const h = createHarness();
    const A = h.node('A');
    h.run('Set', (d) => updateNode(d, h.rootId, A.id, { appearance: { fill: { kind: 'solid', color: '#112233' } } }));
    h.run('Rename', (d) => renameRegistryEntry(d, 'color', '#112233', '#445566'));
    const fill = h.view().nodes[A.id].appearance.fill;
    expect(fill).toEqual({ kind: 'solid', color: '#445566' });
  });

  it('counts colors held by the project defaults and by tag styles, and renames them too', () => {
    const h = createHarness();
    const A = h.node('A');
    h.run('Tag style', (d) => {
      setTagStyle(d, 'brand', { node: { fill: { kind: 'solid', color: '#3B6FD4' }, label: { style: { color: '#ABCDEF' } } } });
      updateNode(d, h.rootId, A.id, { tags: ['brand'] });
    });
    // #3b6fd4 is the default node fill, the default edge-badge fill AND the tag's fill (different spelling): one entry, three uses
    expect(h.project.registry.color['#3b6fd4'].usageCount).toBe(3);
    expect(h.project.registry.color['#abcdef'].usageCount).toBe(1);

    h.run('Rename', (d) => renameRegistryEntry(d, 'color', '#3b6fd4', '#000001'));
    expect(h.project.settings.defaultNodeAppearance.fill).toEqual({ kind: 'solid', color: '#000001' });
    expect(h.project.registry.tag.brand.style?.node?.fill).toEqual({ kind: 'solid', color: '#000001' });
    expect(h.project.registry.color['#3b6fd4']).toBeUndefined();
    expect(h.project.settings.defaultEdgeAppearance.badge.fill).toEqual({ kind: 'solid', color: '#000001' });
    expect(h.project.registry.color['#000001'].usageCount).toBe(3);
  });

  it('applies registry entries to objects by writing only the touched path', () => {
    const h = createHarness();
    const A = h.node('A');
    const B = h.node('B');
    const e = h.edge(A, B);
    h.run('Apply', (d) => {
      applyRegistryEntry(d, h.rootId, { kind: 'color', key: '#123456' }, [{ kind: 'node', id: A.id }, { kind: 'edge', id: e.id }]);
      applyRegistryEntry(d, h.rootId, { kind: 'font', key: 'Georgia' }, [{ kind: 'node', id: A.id }, { kind: 'edge', id: e.id }]);
      applyRegistryEntry(d, h.rootId, { kind: 'tag', key: 'x' }, [{ kind: 'node', id: A.id }]);
    });
    expect(h.view().nodes[A.id].appearance).toEqual({
      fill: { kind: 'solid', color: '#123456' },
      label: { style: { fontFamily: 'Georgia' } },
    });
    expect(h.view().nodes[A.id].tags).toEqual(['x']);
    expect(h.view().edges[e.id].appearance).toEqual({
      line: { paint: { kind: 'solid', color: '#123456' } },
      badge: { label: { style: { fontFamily: 'Georgia' } } }, // an edge's text lives on its badge
    });
  });

  it('lists entries most-used first', () => {
    const h = createHarness();
    const A = h.node('A');
    const B = h.node('B');
    h.run('Tags', (d) => {
      updateNode(d, h.rootId, A.id, { tags: ['a', 'b'] });
      updateNode(d, h.rootId, B.id, { tags: ['b'] });
    });
    expect(listRegistryEntries(h.project.registry, 'tag').map((e) => e.key)).toEqual(['b', 'a']);
    expect(collectRegistry(h.project, h.project.registry)).toEqual(h.project.registry); // idempotent
  });
});
