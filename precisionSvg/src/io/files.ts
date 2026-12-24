import type { Doc } from '../model/types';
import { isDoc } from '../model/store';
import { toSVG } from './svgExport';

export function download(name: string, data: Blob) {
  const url = URL.createObjectURL(data);
  const a = document.createElement('a');
  a.href = url; a.download = name;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}

export const saveProject = (doc: Doc, name: string) =>
  download(`${name}.psvg.json`, new Blob([JSON.stringify({ app: 'precision-svg', version: 1, doc }, null, 1)], { type: 'application/json' }));

export function parseProject(text: string): Doc {
  const data = JSON.parse(text);
  const doc = data?.doc ?? data;
  if (!isDoc(doc)) throw new Error('Not a Precision SVG project file');
  return doc;
}

export const exportSVG = (doc: Doc, name: string) => download(`${name}.svg`, new Blob([toSVG(doc)], { type: 'image/svg+xml' }));

/** Rasterize the exported SVG itself, so the bitmap matches the vector file. */
export async function rasterize(doc: Doc, width: number, height: number, type: 'image/png' | 'image/jpeg', quality = 0.95): Promise<Blob> {
  const background = type === 'image/jpeg' ? (doc.artboard.transparent ? '#ffffff' : doc.artboard.background) : undefined;
  const svg = toSVG(doc, { width, height, ...(background ? { background } : {}) });
  const url = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg);
  const img = new Image();
  img.src = url;
  await img.decode();
  const canvas = document.createElement('canvas');
  canvas.width = width; canvas.height = height;
  const ctx = canvas.getContext('2d')!;
  ctx.drawImage(img, 0, 0, width, height);
  return new Promise((resolve, reject) =>
    canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('Image too large for this browser'))), type, quality));
}
