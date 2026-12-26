/**
 * Wave Function Collapse: the solver, independent of what a "pattern" looks like.
 * A wave holds, for every cell, the set of patterns still possible there (a bit set).
 */

/** Directions, in the order the adjacency tables are stored. */
export const DIRECTIONS = [
  { dx: 1, dy: 0 },
  { dx: 0, dy: 1 },
  { dx: -1, dy: 0 },
  { dx: 0, dy: -1 },
] as const;

export interface WfcRules {
  /** How often each pattern occurs: its chance of being picked. */
  weights: number[];
  /** Per direction: for pattern p, words p*W .. p*W+W-1 are the patterns allowed next to it that way. */
  adjacency: Uint32Array[];
}

export interface WfcGrid {
  width: number;
  height: number;
}

export type Rng = () => number;

export const wordsFor = (patterns: number): number => Math.ceil(patterns / 32);

export const hasBit = (bits: Uint32Array, offset: number, p: number): boolean => (bits[offset + (p >>> 5)] & (1 << (p & 31))) !== 0;
export const setBit = (bits: Uint32Array, offset: number, p: number): void => {
  bits[offset + (p >>> 5)] |= 1 << (p & 31);
};

/** Builds the tables from a predicate "may `b` sit in direction `d` of `a`". */
export function buildRules(weights: number[], allowed: (a: number, b: number, d: number) => boolean): WfcRules {
  const count = weights.length;
  const words = wordsFor(count);
  const adjacency = DIRECTIONS.map(() => new Uint32Array(count * words));
  // left / up are the mirror of right / down
  for (let d = 0; d < 2; d += 1) {
    for (let a = 0; a < count; a += 1) {
      for (let b = 0; b < count; b += 1) {
        if (!allowed(a, b, d)) continue;
        setBit(adjacency[d], a * words, b);
        setBit(adjacency[d + 2], b * words, a);
      }
    }
  }
  return { weights, adjacency };
}

export function optionsAt(wave: Uint32Array, cell: number, patterns: number): number[] {
  const words = wordsFor(patterns);
  const found: number[] = [];
  for (let p = 0; p < patterns; p += 1) if (hasBit(wave, cell * words, p)) found.push(p);
  return found;
}

/** Removes from neighbours everything no longer supported, starting at `changed`. False on a contradiction. */
export function propagate(rules: WfcRules, grid: WfcGrid, wave: Uint32Array, changed: number[]): boolean {
  const patterns = rules.weights.length;
  const words = wordsFor(patterns);
  const queue = [...changed];
  const queued = new Set(queue);
  const supported = new Uint32Array(words);
  while (queue.length > 0) {
    const cell = queue.pop() as number;
    queued.delete(cell);
    const x = cell % grid.width;
    const y = Math.floor(cell / grid.width);
    const options = optionsAt(wave, cell, patterns);
    if (options.length === 0) return false;
    for (let d = 0; d < DIRECTIONS.length; d += 1) {
      const nx = x + DIRECTIONS[d].dx;
      const ny = y + DIRECTIONS[d].dy;
      if (nx < 0 || ny < 0 || nx >= grid.width || ny >= grid.height) continue;
      supported.fill(0);
      const table = rules.adjacency[d];
      for (const p of options) for (let w = 0; w < words; w += 1) supported[w] |= table[p * words + w];
      const next = ny * grid.width + nx;
      let shrunk = false;
      let left = 0;
      for (let w = 0; w < words; w += 1) {
        const before = wave[next * words + w];
        const after = (before & supported[w]) >>> 0;
        if (after !== before) {
          wave[next * words + w] = after;
          shrunk = true;
        }
        left |= after;
      }
      if (left === 0) return false;
      if (shrunk && !queued.has(next)) {
        queue.push(next);
        queued.add(next);
      }
    }
  }
  return true;
}

/** Every pattern everywhere, then constrained. Null when no filling of this size exists locally. */
export function initialWave(rules: WfcRules, grid: WfcGrid): Uint32Array | null {
  const patterns = rules.weights.length;
  const words = wordsFor(patterns);
  const cells = grid.width * grid.height;
  const wave = new Uint32Array(cells * words);
  for (let cell = 0; cell < cells; cell += 1) for (let p = 0; p < patterns; p += 1) setBit(wave, cell * words, p);
  return propagate(rules, grid, wave, Array.from({ length: cells }, (_, i) => i)) ? wave : null;
}

function weightedPick(options: number[], weights: number[], rng: Rng): number {
  let remaining = rng() * options.reduce((sum, p) => sum + weights[p], 0);
  for (const p of options) {
    remaining -= weights[p];
    if (remaining < 0) return p;
  }
  return options[options.length - 1];
}

/**
 * Fixes one cell to a pattern chosen by weight. A choice that immediately leads to a contradiction
 * is discarded and another one tried. Returns the new wave (the input is untouched), or null when
 * no option of this cell works any more.
 */
export function collapseCell(rules: WfcRules, grid: WfcGrid, wave: Uint32Array, cell: number, rng: Rng): Uint32Array | null {
  const patterns = rules.weights.length;
  const words = wordsFor(patterns);
  const options = optionsAt(wave, cell, patterns);
  while (options.length > 0) {
    const pick = weightedPick(options, rules.weights, rng);
    const next = wave.slice();
    next.fill(0, cell * words, (cell + 1) * words);
    setBit(next, cell * words, pick);
    if (propagate(rules, grid, next, [cell])) return next;
    options.splice(options.indexOf(pick), 1);
  }
  return null;
}

/** The undecided cell with the lowest entropy, or -1 when everything is decided. */
export function lowestEntropyCell(rules: WfcRules, grid: WfcGrid, wave: Uint32Array, rng: Rng): number {
  let best = -1;
  let bestScore = Infinity;
  for (let cell = 0; cell < grid.width * grid.height; cell += 1) {
    const options = optionsAt(wave, cell, rules.weights.length);
    if (options.length < 2) continue;
    let sum = 0;
    let logSum = 0;
    for (const p of options) {
      sum += rules.weights[p];
      logSum += rules.weights[p] * Math.log(rules.weights[p]);
    }
    const score = Math.log(sum) - logSum / sum + rng() * 1e-6;
    if (score < bestScore) {
      best = cell;
      bestScore = score;
    }
  }
  return best;
}

/** Decides every remaining cell, starting over (from `wave`) after a dead end. Null when all attempts fail. */
export function solve(rules: WfcRules, grid: WfcGrid, wave: Uint32Array, rng: Rng, attempts = 10): Uint32Array | null {
  for (let attempt = 0; attempt < attempts; attempt += 1) {
    let current: Uint32Array | null = wave;
    while (current) {
      const cell = lowestEntropyCell(rules, grid, current, rng);
      if (cell < 0) return current;
      current = collapseCell(rules, grid, current, cell, rng);
    }
  }
  return null;
}
