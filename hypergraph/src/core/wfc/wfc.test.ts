import { describe, expect, it } from 'vitest';
import { wfcPreset } from '../presets/wfcPreset';
import { encodeImageValue } from '../presets/fileValues';
import { expectInsertable } from '../testing/presetChecks';
import { applyWfcAction, unpackBits, type BoardState } from './board';
import { optionsAt } from './wfc';

/** A deterministic stand-in for Math.random. */
const seeded = (seed: number) => () => {
  seed = (seed * 16807) % 2147483647;
  return (seed - 1) / 2147483646;
};

function board(config: Record<string, number | boolean | string>) {
  const result = wfcPreset.generate(config, { x: 0, y: 0 });
  const project = expectInsertable(result);
  const view = structuredClone(project.views[project.rootViewId]);
  view.nodes = Object.fromEntries(result.nodes.map((n) => [n.id, structuredClone(n)]));
  const [boardNode, , ...cells] = result.nodes;
  const state = () => (view.nodes[boardNode.id].data[0] as unknown as { pairs: BoardState }).pairs;
  const counts = () => cells.map((_, i) => optionsAt(unpackBits(state().wave), i, state().weights.length).length);
  return { view, boardNode, cells, counts };
}

describe.each(['pixels', 'tileset', 'tilemap'])('a %s board', (mode) => {
  it('collapses the clicked cell, finishes, and resets', () => {
    const b = board({ mode, width: 10, height: 10 });
    const rng = seeded(7);
    const start = b.counts();
    const cell = start.findIndex((n) => n > 1);
    applyWfcAction(b.view, b.cells[cell].id, 'collapse', rng);
    expect(b.counts()[cell]).toBe(1);
    applyWfcAction(b.view, b.boardNode.id, 'step', rng);
    applyWfcAction(b.view, b.boardNode.id, 'run', rng);
    expect(b.counts().every((n) => n === 1)).toBe(true);
    applyWfcAction(b.view, b.boardNode.id, 'reset', rng);
    expect(b.counts()).toEqual(start);
  });
});

describe('a chosen image', () => {
  it('is used, and too big a pixel sample is explained', () => {
    const checker = Array.from({ length: 16 }, (_, i) => ((i + Math.floor(i / 4)) % 2 ? [0, 0, 0, 255] : [255, 255, 255, 255])).flat();
    const result = wfcPreset.generate({ image: encodeImageValue('checker.png', 4, 4, checker), width: 4, height: 4, patternSize: '2' }, { x: 0, y: 0 });
    expect(result.nodes[1].name).toBe('Input: checker.png');
    expectInsertable(result);
    const big = encodeImageValue('big.png', 65, 1, new Array(260).fill(255));
    expect(() => wfcPreset.generate({ image: big }, { x: 0, y: 0 })).toThrow('at most 64 × 64');
  });
});
