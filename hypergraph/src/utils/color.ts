import type { ColorString } from '../types';
import { clamp } from './math';

export interface Rgba {
  r: number; // 0..255
  g: number; // 0..255
  b: number; // 0..255
  a: number; // 0..1
}

const NAMED: Record<string, Rgba> = {
  transparent: { r: 0, g: 0, b: 0, a: 0 },
  black: { r: 0, g: 0, b: 0, a: 1 },
  white: { r: 255, g: 255, b: 255, a: 1 },
  red: { r: 255, g: 0, b: 0, a: 1 },
  lime: { r: 0, g: 255, b: 0, a: 1 },
  green: { r: 0, g: 128, b: 0, a: 1 },
  blue: { r: 0, g: 0, b: 255, a: 1 },
  yellow: { r: 255, g: 255, b: 0, a: 1 },
  cyan: { r: 0, g: 255, b: 255, a: 1 },
  aqua: { r: 0, g: 255, b: 255, a: 1 },
  magenta: { r: 255, g: 0, b: 255, a: 1 },
  fuchsia: { r: 255, g: 0, b: 255, a: 1 },
  gray: { r: 128, g: 128, b: 128, a: 1 },
  grey: { r: 128, g: 128, b: 128, a: 1 },
  silver: { r: 192, g: 192, b: 192, a: 1 },
  maroon: { r: 128, g: 0, b: 0, a: 1 },
  olive: { r: 128, g: 128, b: 0, a: 1 },
  teal: { r: 0, g: 128, b: 128, a: 1 },
  navy: { r: 0, g: 0, b: 128, a: 1 },
  purple: { r: 128, g: 0, b: 128, a: 1 },
  orange: { r: 255, g: 165, b: 0, a: 1 },
  pink: { r: 255, g: 192, b: 203, a: 1 },
  brown: { r: 165, g: 42, b: 42, a: 1 },
};

/** Parses a CSS color ("#rgb", "#rrggbbaa", rgb()/rgba(), hsl()/hsla(), a few names). null when unknown. */
export function parseColor(color: ColorString): Rgba | null {
  const text = color.trim().toLowerCase();
  if (text === '') return null;
  if (NAMED[text]) return { ...NAMED[text] };

  if (text.startsWith('#')) return parseHex(text.slice(1));

  const fn = /^(rgba?|hsla?)\(([^)]*)\)$/.exec(text);
  if (!fn) return null;
  const parts = fn[2].split(/[\s,/]+/).filter(Boolean);
  if (parts.length < 3 || parts.length > 4) return null;
  const alpha = parts[3] === undefined ? 1 : parseAmount(parts[3], 1);
  if (alpha === null) return null;

  if (fn[1].startsWith('rgb')) {
    const channels = parts.slice(0, 3).map((p) => parseAmount(p, 255));
    if (channels.some((c) => c === null)) return null;
    const [r, g, b] = channels as number[];
    return { r: clamp(Math.round(r), 0, 255), g: clamp(Math.round(g), 0, 255), b: clamp(Math.round(b), 0, 255), a: clamp(alpha, 0, 1) };
  }

  const hue = Number.parseFloat(parts[0]);
  const sat = parseAmount(parts[1], 1);
  const light = parseAmount(parts[2], 1);
  if (!Number.isFinite(hue) || sat === null || light === null) return null;
  return { ...hslToRgb(hue, clamp(sat, 0, 1), clamp(light, 0, 1)), a: clamp(alpha, 0, 1) };
}

function parseHex(hex: string): Rgba | null {
  if (!/^[0-9a-f]+$/.test(hex)) return null;
  const expand = (s: string) => s.split('').map((c) => c + c).join('');
  const full = hex.length === 3 || hex.length === 4 ? expand(hex) : hex;
  if (full.length !== 6 && full.length !== 8) return null;
  return {
    r: Number.parseInt(full.slice(0, 2), 16),
    g: Number.parseInt(full.slice(2, 4), 16),
    b: Number.parseInt(full.slice(4, 6), 16),
    a: full.length === 8 ? Number.parseInt(full.slice(6, 8), 16) / 255 : 1,
  };
}

/** "50%" -> 0.5 * scale, "128" -> 128 (when scale is 255) or 128 (alpha/sat given as plain numbers are used as-is). */
function parseAmount(token: string, scale: number): number | null {
  if (token.endsWith('%')) {
    const n = Number.parseFloat(token);
    return Number.isFinite(n) ? (n / 100) * scale : null;
  }
  const n = Number.parseFloat(token);
  return Number.isFinite(n) ? n : null;
}

function hslToRgb(h: number, s: number, l: number): { r: number; g: number; b: number } {
  const hue = ((h % 360) + 360) % 360;
  const c = (1 - Math.abs(2 * l - 1)) * s;
  const x = c * (1 - Math.abs(((hue / 60) % 2) - 1));
  const m = l - c / 2;
  const [r1, g1, b1] =
    hue < 60 ? [c, x, 0] : hue < 120 ? [x, c, 0] : hue < 180 ? [0, c, x] : hue < 240 ? [0, x, c] : hue < 300 ? [x, 0, c] : [c, 0, x];
  return { r: Math.round((r1 + m) * 255), g: Math.round((g1 + m) * 255), b: Math.round((b1 + m) * 255) };
}

/** Canonical form: "#rrggbb", or "#rrggbbaa" when not fully opaque. */
export function formatColor(rgba: Rgba): ColorString {
  const hex = (n: number) => clamp(Math.round(n), 0, 255).toString(16).padStart(2, '0');
  const base = `#${hex(rgba.r)}${hex(rgba.g)}${hex(rgba.b)}`;
  return rgba.a >= 1 ? base : `${base}${hex(rgba.a * 255)}`;
}

/** Normalizes equivalent spellings ("#FFF" / "#ffffff" / "white") so the registry dedupes them. Unknown strings are trimmed + lowercased. */
export function normalizeColor(color: ColorString): ColorString {
  const parsed = parseColor(color);
  return parsed ? formatColor(parsed) : color.trim().toLowerCase();
}

export function lerpColor(a: ColorString, b: ColorString, t: number): ColorString {
  const from = parseColor(a);
  const to = parseColor(b);
  if (!from || !to) return t < 0.5 ? a : b;
  const mix = (x: number, y: number) => x + (y - x) * t;
  return formatColor({ r: mix(from.r, to.r), g: mix(from.g, to.g), b: mix(from.b, to.b), a: mix(from.a, to.a) });
}
