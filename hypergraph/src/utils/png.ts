/**
 * A tiny synchronous PNG encoder (uncompressed deflate), so pure code can turn pixels into a
 * data: URI that a node can show as its image. Uses a palette when there are at most 256 colours,
 * which keeps tile images small inside the project file.
 */

const CRC_TABLE = Array.from({ length: 256 }, (_, n) => {
  let c = n;
  for (let k = 0; k < 8; k += 1) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});

function crc32(bytes: readonly number[]): number {
  let c = 0xffffffff;
  for (const byte of bytes) c = CRC_TABLE[(c ^ byte) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

const u32 = (value: number): number[] => [(value >>> 24) & 0xff, (value >>> 16) & 0xff, (value >>> 8) & 0xff, value & 0xff];

function chunk(type: string, data: readonly number[]): number[] {
  const body = [...type].map((c) => c.charCodeAt(0));
  for (const byte of data) body.push(byte);
  return [...u32(data.length), ...body, ...u32(crc32(body))];
}

/** zlib stream made of stored (uncompressed) blocks. */
function zlibStored(raw: readonly number[]): number[] {
  const out = [0x78, 0x01];
  for (let start = 0; start === 0 || start < raw.length; start += 0xffff) {
    const block = raw.slice(start, start + 0xffff);
    const last = start + 0xffff >= raw.length ? 1 : 0;
    out.push(last, block.length & 0xff, block.length >> 8, ~block.length & 0xff, (~block.length >> 8) & 0xff);
    for (const byte of block) out.push(byte);
  }
  let a = 1;
  let b = 0;
  for (const byte of raw) {
    a = (a + byte) % 65521;
    b = (b + a) % 65521;
  }
  out.push(...u32(((b << 16) | a) >>> 0));
  return out;
}

export function bytesToBase64(bytes: ArrayLike<number>): string {
  let binary = '';
  for (let i = 0; i < bytes.length; i += 0x8000) {
    binary += String.fromCharCode(...Array.from({ length: Math.min(0x8000, bytes.length - i) }, (_, k) => bytes[i + k]));
  }
  return btoa(binary);
}

export function base64ToBytes(text: string): Uint8Array {
  const binary = atob(text);
  return Uint8Array.from(binary, (c) => c.charCodeAt(0));
}

/** `pixels` are 0xRRGGBBAA numbers, row by row. Each pixel is drawn `scale` x `scale` large. */
export function pngDataUri(width: number, height: number, pixels: ArrayLike<number>, scale = 1): string {
  const w = width * scale;
  const h = height * scale;
  const colors = [...new Set(Array.from({ length: width * height }, (_, i) => pixels[i] >>> 0))];
  const indexed = colors.length <= 256;
  const indexOf = new Map(colors.map((color, i) => [color, i]));

  const raw: number[] = [];
  for (let y = 0; y < h; y += 1) {
    raw.push(0); // no filter
    for (let x = 0; x < w; x += 1) {
      const color = pixels[Math.floor(y / scale) * width + Math.floor(x / scale)] >>> 0;
      if (indexed) raw.push(indexOf.get(color) as number);
      else raw.push(...u32(color));
    }
  }

  const header = [...u32(w), ...u32(h), 8, indexed ? 3 : 6, 0, 0, 0];
  const bytes = [137, 80, 78, 71, 13, 10, 26, 10, ...chunk('IHDR', header)];
  if (indexed) {
    bytes.push(...chunk('PLTE', colors.flatMap((c) => u32(c).slice(0, 3))));
    bytes.push(...chunk('tRNS', colors.map((c) => c & 0xff)));
  }
  bytes.push(...chunk('IDAT', zlibStored(raw)), ...chunk('IEND', []));
  return `data:image/png;base64,${bytesToBase64(bytes)}`;
}
