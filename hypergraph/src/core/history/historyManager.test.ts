import { describe, expect, it } from 'vitest';
import { createHarness } from '../testing/harness';
import { updateNode } from '../model/mutations';

describe('HistoryManager', () => {
  it('undoes and redoes a change and reports labels', () => {
    const h = createHarness();
    const A = h.node('A');
    h.run('Rename', (d) => updateNode(d, h.rootId, A.id, { name: 'B' }));
    expect(h.history.snapshot().undoLabel).toBe('Rename');

    h.undo();
    expect(h.view().nodes[A.id].name).toBe('A');
    expect(h.history.snapshot()).toMatchObject({ canRedo: true, redoLabel: 'Rename' });

    h.redo();
    expect(h.view().nodes[A.id].name).toBe('B');
  });

  it('records nothing for a recipe that changes nothing', () => {
    const h = createHarness();
    const A = h.node('A');
    const before = h.project;
    const versionBefore = h.history.snapshot().version;
    h.run('No-op', (d) => updateNode(d, h.rootId, A.id, { name: 'A' }));
    expect(h.project).toBe(before);
    expect(h.history.snapshot().version).toBe(versionBefore);
  });

  it('clears the redo stack on a new change', () => {
    const h = createHarness();
    const A = h.node('A');
    h.run('One', (d) => updateNode(d, h.rootId, A.id, { name: '1' }));
    h.undo();
    h.run('Two', (d) => updateNode(d, h.rootId, A.id, { name: '2' }));
    expect(h.history.snapshot().canRedo).toBe(false);
  });

  it('collapses rapid changes with the same mergeKey into one undo step', () => {
    let now = 0;
    const h = createHarness({ now: () => now });
    const A = h.node('A');
    for (let i = 1; i <= 5; i += 1) {
      now += 100;
      h.run('Move', (d) => updateNode(d, h.rootId, A.id, { position: { x: i, y: 0 } }), { source: 'user', mergeKey: 'drag' });
    }
    expect(h.view().nodes[A.id].position.x).toBe(5);
    h.undo(); // one undo undoes the whole drag
    expect(h.view().nodes[A.id].position.x).toBe(0);
    h.redo();
    expect(h.view().nodes[A.id].position.x).toBe(5);
  });

  it('does not merge across the time window or different keys', () => {
    let now = 0;
    const h = createHarness({ now: () => now });
    const A = h.node('A');
    h.run('Move', (d) => updateNode(d, h.rootId, A.id, { position: { x: 1, y: 0 } }), { source: 'user', mergeKey: 'drag' });
    now += 5000;
    h.run('Move', (d) => updateNode(d, h.rootId, A.id, { position: { x: 2, y: 0 } }), { source: 'user', mergeKey: 'drag' });
    h.undo();
    expect(h.view().nodes[A.id].position.x).toBe(1);
  });

  it('groups a transaction (a whole trigger cascade) into one undo step, even when nested', () => {
    const h = createHarness();
    const A = h.node('A');
    h.history.beginTransaction('Cascade', { source: 'trigger' });
    h.run('Step 1', (d) => updateNode(d, h.rootId, A.id, { name: 'x' }));
    h.history.beginTransaction('Inner', { source: 'script' });
    h.run('Step 2', (d) => updateNode(d, h.rootId, A.id, { tags: ['t'] }));
    h.history.endTransaction();
    h.run('Step 3', (d) => updateNode(d, h.rootId, A.id, { position: { x: 9, y: 9 } }));
    expect(h.history.snapshot().canUndo).toBe(false); // can't undo mid-transaction
    h.history.endTransaction();

    expect(h.history.snapshot().undoLabel).toBe('Cascade');
    h.undo();
    expect(h.view().nodes[A.id]).toMatchObject({ name: 'A', tags: [], position: { x: 0, y: 0 } });
    h.redo();
    expect(h.view().nodes[A.id]).toMatchObject({ name: 'x', tags: ['t'], position: { x: 9, y: 9 } });
  });

  it('leaves state untouched when a recipe throws', () => {
    const h = createHarness();
    const A = h.node('A');
    const before = h.project;
    expect(() =>
      h.run('Boom', (d) => {
        updateNode(d, h.rootId, A.id, { name: 'half done' });
        throw new Error('boom');
      }),
    ).toThrow('boom');
    expect(h.project).toBe(before);
  });

  it('caps the undo stack at the configured limit', () => {
    const h = createHarness();
    const A = h.node('A');
    for (let i = 0; i < 520; i += 1) h.run('Edit', (d) => updateNode(d, h.rootId, A.id, { name: `n${i}` }));
    let steps = 0;
    while (h.history.snapshot().canUndo) {
      h.undo();
      steps += 1;
    }
    expect(steps).toBe(500);
  });
});
