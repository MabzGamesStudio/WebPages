/** Turns an input picture into patterns and the rules for placing them side by side. */
import type { PixelImage } from '../presets/fileValues';
import { buildRules, type WfcRules } from './wfc';

export const MAX_PATTERNS = 600;
export const MAX_TILES = 256;

export class WfcInputError extends Error {}

export interface Block {
  size: number;
  pixels: number[];
}

export interface PatternSet {
  rules: WfcRules;
  /** One per pattern: what a cell holding it shows. A 1 x 1 block is a single colour. */
  blocks: Block[];
}

const rotate = ({ size, pixels }: Block): Block => ({
  size,
  pixels: pixels.map((_, i) => pixels[(size - 1 - (i % size)) * size + Math.floor(i / size)]),
});

const mirror = ({ size, pixels }: Block): Block => ({ size, pixels: pixels.map((_, i) => pixels[i - (i % size) + size - 1 - (i % size)]) });

function cut(image: PixelImage, x0: number, y0: number, size: number): Block {
  const pixels: number[] = [];
  for (let y = 0; y < size; y += 1) {
    for (let x = 0; x < size; x += 1) pixels.push(image.pixels[((y0 + y) % image.height) * image.width + ((x0 + x) % image.width)]);
  }
  return { size, pixels };
}

/** Collects blocks, counting repeats. */
function counter(): { add(block: Block, weight?: number): number; blocks: Block[]; weights: number[] } {
  const index = new Map<string, number>();
  const blocks: Block[] = [];
  const weights: number[] = [];
  return {
    blocks,
    weights,
    add(block, weight = 1) {
      const key = block.pixels.join(',');
      let at = index.get(key);
      if (at === undefined) {
        at = blocks.push(block) - 1;
        weights.push(0);
        index.set(key, at);
      }
      weights[at] += weight;
      return at;
    },
  };
}

/** The "overlapping model": every n x n window of the sample; neighbours must agree where they overlap. */
export function overlappingPatterns(image: PixelImage, n: number, periodic: boolean, symmetry: boolean): PatternSet {
  if (image.width > 64 || image.height > 64) {
    throw new WfcInputError(`A pixel sample can be at most 64 × 64 (this one is ${image.width} × ${image.height}). Use a smaller image, or a tileset mode.`);
  }
  if (image.width < n || image.height < n) throw new WfcInputError(`The image must be at least ${n} × ${n} pixels.`);
  const found = counter();
  for (let y = 0; y < (periodic ? image.height : image.height - n + 1); y += 1) {
    for (let x = 0; x < (periodic ? image.width : image.width - n + 1); x += 1) {
      let block = cut(image, x, y, n);
      found.add(block);
      if (symmetry) {
        found.add(mirror(block));
        for (let i = 0; i < 3; i += 1) {
          block = rotate(block);
          found.add(block);
          found.add(mirror(block));
        }
      }
    }
  }
  if (found.blocks.length > MAX_PATTERNS) {
    throw new WfcInputError(`That image has ${found.blocks.length} different patterns; the limit is ${MAX_PATTERNS}. Use a smaller or simpler image, size 2, or turn rotations off.`);
  }
  const { blocks } = found;
  const rules = buildRules(found.weights, (a, b, d) => {
    const dx = d === 0 ? 1 : 0;
    const dy = d === 1 ? 1 : 0;
    for (let y = dy; y < n; y += 1) {
      for (let x = dx; x < n; x += 1) if (blocks[a].pixels[y * n + x] !== blocks[b].pixels[(y - dy) * n + (x - dx)]) return false;
    }
    return true;
  });
  return { rules, blocks: blocks.map((b) => ({ size: 1, pixels: [b.pixels[0]] })) };
}

function tileGrid(image: PixelImage, size: number): { columns: number; rows: number } {
  const columns = Math.floor(image.width / size);
  const rows = Math.floor(image.height / size);
  if (columns < 1 || rows < 1) throw new WfcInputError(`The tile size (${size}) is larger than the image (${image.width} × ${image.height}).`);
  if (columns * rows > 16384) throw new WfcInputError('That is too many tiles. Is the tile size right?');
  return { columns, rows };
}

const isBlank = (block: Block): boolean => block.pixels.every((p) => (p & 0xff) === 0);

const checkTileCount = (count: number): void => {
  if (count === 0) throw new WfcInputError('Every tile in that image is empty.');
  if (count > MAX_TILES) throw new WfcInputError(`There are ${count} different tiles; the limit is ${MAX_TILES}. Check the tile size.`);
};

function difference(a: number, b: number): number {
  let sum = 0;
  for (let shift = 0; shift < 32; shift += 8) sum += Math.abs(((a >>> shift) & 0xff) - ((b >>> shift) & 0xff));
  return sum / 4;
}

/** A tileset: two tiles may touch when the pixels along their shared side look alike. */
export function edgeMatchedTiles(image: PixelImage, size: number, rotations: boolean, tolerance: number): PatternSet {
  const { columns, rows } = tileGrid(image, size);
  const found = counter();
  for (let y = 0; y < rows; y += 1) {
    for (let x = 0; x < columns; x += 1) {
      let block = cut(image, x * size, y * size, size);
      if (isBlank(block)) continue;
      found.add(block);
      for (let i = 0; rotations && i < 3; i += 1) {
        block = rotate(block);
        found.add(block);
      }
      checkTileCount(found.blocks.length);
    }
  }
  checkTileCount(found.blocks.length);
  const { blocks } = found;
  const rules = buildRules(
    // repeated cells of a sheet are layout, not frequency
    blocks.map(() => 1),
    (a, b, d) => {
      let total = 0;
      for (let i = 0; i < size; i += 1) {
        const from = d === 0 ? i * size + size - 1 : (size - 1) * size + i;
        const to = d === 0 ? i * size : i;
        total += difference(blocks[a].pixels[from], blocks[b].pixels[to]);
      }
      return total / size <= tolerance;
    },
  );
  return { rules, blocks };
}

/** An example map made of tiles: only the neighbourhoods that occur in it are allowed. */
export function tilesFromExample(image: PixelImage, size: number, periodic: boolean): PatternSet {
  const { columns, rows } = tileGrid(image, size);
  const found = counter();
  const layout: number[] = [];
  for (let y = 0; y < rows; y += 1) {
    for (let x = 0; x < columns; x += 1) layout.push(found.add(cut(image, x * size, y * size, size)));
    checkTileCount(found.blocks.length);
  }
  const seen = [new Set<string>(), new Set<string>()];
  for (let y = 0; y < rows; y += 1) {
    for (let x = 0; x < columns; x += 1) {
      const a = layout[y * columns + x];
      if (periodic || x + 1 < columns) seen[0].add(`${a},${layout[y * columns + ((x + 1) % columns)]}`);
      if (periodic || y + 1 < rows) seen[1].add(`${a},${layout[((y + 1) % rows) * columns + x]}`);
    }
  }
  return { rules: buildRules(found.weights, (a, b, d) => seen[d].has(`${a},${b}`)), blocks: found.blocks };
}
