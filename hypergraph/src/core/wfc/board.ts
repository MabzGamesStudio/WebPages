/**
 * A WFC board living on the plane: one "board" node holds the rules and the wave in its data, one
 * node per cell shows what is still possible there. ScriptApi.wfc() drives it from click triggers.
 */
import type { GraphNode, GraphView, Id, JsonValue, PartialNodeAppearance } from '../../types';
import { base64ToBytes, bytesToBase64 } from '../../utils/png';
import { collapseCell, initialWave, optionsAt, solve, lowestEntropyCell, wordsFor, type Rng, type WfcRules } from './wfc';

export const BOARD_ENTRY = 'wfcBoard';
export const CELL_ENTRY = 'wfcCell';

export type WfcAction = 'collapse' | 'step' | 'run' | 'reset';
export const WFC_ACTIONS: readonly WfcAction[] = ['collapse', 'step', 'run', 'reset'];

/** How one pattern looks in a decided cell. */
export interface Look {
  color: string;
  /** PNG data URI for tiles; null for a plain colour. */
  image: string | null;
}

export interface BoardState {
  token: string;
  width: number;
  height: number;
  cellSize: number;
  weights: number[];
  looks: Look[];
  adjacency: string[];
  wave: string;
}

export const packBits = (bits: Uint32Array): string => bytesToBase64(new Uint8Array(bits.buffer, bits.byteOffset, bits.byteLength));
export const unpackBits = (text: string): Uint32Array => new Uint32Array(base64ToBytes(text).buffer);

const hex = (value: number): string => value.toString(16).padStart(2, '0');

/** Average colour of the options, darkened so the count on it can be read. */
function undecidedColor(looks: Look[], options: number[]): string {
  const sum = [0, 0, 0];
  for (const p of options) {
    for (let c = 0; c < 3; c += 1) sum[c] += parseInt(looks[p].color.slice(1 + c * 2, 3 + c * 2), 16);
  }
  return `#${sum.map((v) => hex(Math.round((v / options.length) * 0.4 + 24))).join('')}`;
}

export function cellAppearance(looks: Look[], options: number[], cellSize: number): PartialNodeAppearance {
  const decided = options.length === 1 ? looks[options[0]] : null;
  return {
    shape: 'rect',
    size: { w: cellSize, h: cellSize },
    fill: { kind: 'solid', color: decided ? (decided.image ? '#00000000' : decided.color) : undecidedColor(looks, options) },
    stroke: { paint: { kind: 'solid', color: 'rgba(255,255,255,0.18)' }, width: decided ? 0 : 1 },
    image: { src: decided?.image ?? null, fit: 'stretch', opacity: 1 },
    label: {
      visible: !decided && cellSize >= 18,
      template: decided ? '' : String(options.length),
      style: { fontSize: Math.max(8, Math.round(cellSize * 0.3)), color: '#e8eaf0' },
    },
  };
}

const pairsOf = (node: GraphNode, name: string): Record<string, JsonValue> | null => {
  const entry = node.data.find((e) => e.name === name && e.kind === 'keyValue');
  return entry?.kind === 'keyValue' ? entry.pairs : null;
};

export class WfcBoardError extends Error {}

/** Applies one action of `selfId` (a cell for 'collapse', otherwise the board) to an Immer draft of its view. */
export function applyWfcAction(view: GraphView, selfId: Id, action: WfcAction, rng: Rng): void {
  const self = view.nodes[selfId];
  const own = self && (pairsOf(self, BOARD_ENTRY) ?? pairsOf(self, CELL_ENTRY));
  if (!own) throw new WfcBoardError('This object is not part of a Wave Function Collapse board.');
  const token = own.token;
  const nodes = Object.values(view.nodes);
  const board = nodes.map((node) => pairsOf(node, BOARD_ENTRY)).find((pairs) => pairs?.token === token);
  if (!board) throw new WfcBoardError('The board node of this cell was deleted.');
  const state = board as unknown as BoardState;
  const grid = { width: state.width, height: state.height };
  const rules: WfcRules = { weights: [...state.weights], adjacency: [...state.adjacency].map(unpackBits) };
  const wave = unpackBits(state.wave);

  let next: Uint32Array | null;
  if (action === 'reset') {
    next = initialWave(rules, grid);
  } else if (action === 'run') {
    next = solve(rules, grid, wave, rng);
  } else {
    let cell: number;
    if (action === 'step') {
      cell = lowestEntropyCell(rules, grid, wave, rng);
    } else {
      const at = pairsOf(self, CELL_ENTRY);
      if (!at) throw new WfcBoardError('Only a cell can be collapsed by clicking it.');
      cell = Number(at.y) * grid.width + Number(at.x);
    }
    if (cell < 0 || optionsAt(wave, cell, rules.weights.length).length < 2) return;
    next = collapseCell(rules, grid, wave, cell, rng);
  }
  if (!next) throw new WfcBoardError('No pattern fits without a contradiction. Press Reset on the board (or undo) and try again.');

  const words = wordsFor(rules.weights.length);
  for (const node of nodes) {
    const at = pairsOf(node, CELL_ENTRY);
    if (!at || at.token !== token) continue;
    const cell = Number(at.y) * grid.width + Number(at.x);
    let changed = false;
    for (let w = 0; w < words; w += 1) changed ||= next[cell * words + w] !== wave[cell * words + w];
    if (changed) node.appearance = cellAppearance([...state.looks], optionsAt(next, cell, rules.weights.length), state.cellSize);
  }
  board.wave = packBits(next);
}
