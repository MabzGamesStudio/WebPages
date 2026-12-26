/** The inputs used until the person chooses an image. */
import type { PixelImage } from '../presets/fileValues';

const PALETTE: Record<string, number> = {
  '.': 0x8fd3f4ff, // sky
  g: 0x3f9b46ff, // grass
  s: 0x2e6f34ff, // stem
  r: 0xe5484dff, // petal
  y: 0xffd60aff, // flower centre
  e: 0x7a4f2bff, // earth
};

const FLOWERS = [
  '............',
  '............',
  '...r........',
  '..ryr.......',
  '...r....r...',
  '...s...ryr..',
  '...s....r...',
  '...s....s...',
  '...s....s...',
  'gggggggggggg',
  'eeeeeeeeeeee',
  'eeeeeeeeeeee',
];

export function samplePixels(): PixelImage {
  return {
    name: 'flowers',
    width: FLOWERS[0].length,
    height: FLOWERS.length,
    pixels: [...FLOWERS.join('')].map((c) => PALETTE[c]),
  };
}

export const SAMPLE_TILE = 8;
const GRASS = 0x3f7d46ff;
const ROAD = 0xd9b77aff;

/** A road tile: bits of `sides` are right, down, left, up. */
function roadPixel(sides: number, x: number, y: number): number {
  const across = y >= 2 && y < 6;
  const along = x >= 2 && x < 6;
  const road =
    (sides !== 0 && across && along) ||
    ((sides & 1) !== 0 && across && x >= 6) ||
    ((sides & 2) !== 0 && along && y >= 6) ||
    ((sides & 4) !== 0 && across && x < 2) ||
    ((sides & 8) !== 0 && along && y < 2);
  return road ? ROAD : GRASS;
}

function sheet(name: string, layout: number[][]): PixelImage {
  const width = layout[0].length * SAMPLE_TILE;
  const height = layout.length * SAMPLE_TILE;
  const pixels = Array.from({ length: width * height }, (_, i) => {
    const x = i % width;
    const y = Math.floor(i / width);
    return roadPixel(layout[Math.floor(y / SAMPLE_TILE)][Math.floor(x / SAMPLE_TILE)], x % SAMPLE_TILE, y % SAMPLE_TILE);
  });
  return { name, width, height, pixels };
}

/** Every road tile without a dead end. */
export function sampleTileset(): PixelImage {
  return sheet('roads', [
    [0, 5, 10, 3],
    [6, 12, 9, 7],
    [14, 13, 11, 15],
  ]);
}

/** A small road map to learn from. */
export function sampleMap(): PixelImage {
  return sheet('road map', [
    [3, 5, 7, 5, 6, 0],
    [10, 0, 10, 0, 10, 0],
    [11, 5, 15, 5, 14, 0],
    [10, 0, 10, 0, 10, 0],
    [9, 5, 13, 5, 12, 0],
    [0, 0, 0, 0, 0, 0],
  ]);
}
