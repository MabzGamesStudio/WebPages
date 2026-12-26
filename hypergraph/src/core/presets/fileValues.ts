/**
 * What a `file` preset field holds: the picked content as a JSON string. platform/fileDialog.ts
 * writes these, the presets read them.
 */
import { base64ToBytes, bytesToBase64 } from '../../utils/png';
import type { SourceFile } from '../analysis/jsAnalyzer';
import { PresetConfigError } from './errors';

export interface PixelImage {
  name: string;
  width: number;
  height: number;
  /** 0xRRGGBBAA, row by row. */
  pixels: number[];
}

export function encodeImageValue(name: string, width: number, height: number, rgba: ArrayLike<number>): string {
  return JSON.stringify({ name, width, height, rgba: bytesToBase64(rgba) });
}

export function encodeFolderValue(name: string, files: readonly SourceFile[]): string {
  return JSON.stringify({ name, files });
}

export function decodeImageValue(value: string): PixelImage {
  try {
    const { name, width, height, rgba } = JSON.parse(value) as { name: string; width: number; height: number; rgba: string };
    const bytes = base64ToBytes(rgba);
    if (!Number.isInteger(width) || !Number.isInteger(height) || width < 1 || height < 1 || bytes.length !== width * height * 4) throw new Error('size');
    const pixels = Array.from({ length: width * height }, (_, i) => {
      // every fully transparent pixel is the same colour
      if (bytes[i * 4 + 3] === 0) return 0;
      return ((bytes[i * 4] << 24) | (bytes[i * 4 + 1] << 16) | (bytes[i * 4 + 2] << 8) | bytes[i * 4 + 3]) >>> 0;
    });
    return { name: String(name), width, height, pixels };
  } catch {
    throw new PresetConfigError('That image could not be read. Choose it again.');
  }
}

export function decodeFolderValue(value: string): { name: string; files: SourceFile[] } {
  try {
    const { name, files } = JSON.parse(value) as { name: string; files: SourceFile[] };
    if (!Array.isArray(files) || !files.every((f) => typeof f.path === 'string' && typeof f.source === 'string')) throw new Error('shape');
    return { name: String(name), files };
  } catch {
    throw new PresetConfigError('That folder could not be read. Choose it again.');
  }
}

/** One line for the form: what is picked right now. */
export function describeFileValue(value: string): string {
  if (value === '') return 'Nothing chosen: the built-in example is used';
  try {
    const parsed = JSON.parse(value) as { name?: string; files?: unknown[]; width?: number; height?: number };
    if (parsed.files) return `${parsed.name}: ${parsed.files.length} file${parsed.files.length === 1 ? '' : 's'}`;
    return `${parsed.name}: ${parsed.width} × ${parsed.height} px`;
  } catch {
    return 'Unreadable choice';
  }
}
