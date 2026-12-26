/** Picking and reading the inputs of the presets that work from files. */
import { encodeFolderValue, encodeImageValue } from '../core/presets/fileValues';

const SOURCE_FILE = /\.(js|jsx|mjs|cjs|ts|tsx)$/i;
const IGNORED_PATH = /(^|\/)(node_modules|dist|build|coverage|vendor|out|\.[^/]+)\/|\.min\.js$|\.d\.ts$/i;
export const MAX_SOURCE_FILES = 5000;
/** The code is stored in the project file, which the server accepts up to 500 MB. */
export const MAX_SOURCE_BYTES = 20 * 1024 * 1024;
export const MAX_PIXEL_SIDE = 512;

function pickFiles(setup: (input: HTMLInputElement) => void): Promise<File[]> {
  return new Promise((resolve) => {
    const input = document.createElement('input');
    input.type = 'file';
    setup(input);
    input.addEventListener('change', () => resolve(Array.from(input.files ?? [])));
    input.addEventListener('cancel', () => resolve([]));
    input.click();
  });
}

/** Folder picker. Reads the JavaScript / TypeScript files; dependencies and build output are skipped. Null on cancel. */
export async function pickCodeFolderValue(): Promise<string | null> {
  const all = await pickFiles((input) => {
    input.webkitdirectory = true;
    input.multiple = true;
  });
  if (all.length === 0) return null;
  const pathOf = (file: File): string => file.webkitRelativePath || file.name;
  const folder = pathOf(all[0]).includes('/') ? pathOf(all[0]).split('/')[0] : 'folder';
  const inside = (file: File): string => (pathOf(file).startsWith(`${folder}/`) ? pathOf(file).slice(folder.length + 1) : pathOf(file));
  const wanted = all.filter((file) => SOURCE_FILE.test(file.name) && !IGNORED_PATH.test(inside(file)));
  if (wanted.length === 0) throw new Error(`There are no JavaScript files in "${folder}".`);
  if (wanted.length > MAX_SOURCE_FILES) throw new Error(`"${folder}" has ${wanted.length} source files; the limit is ${MAX_SOURCE_FILES}. Choose a subfolder such as src.`);
  if (wanted.reduce((sum, file) => sum + file.size, 0) > MAX_SOURCE_BYTES) throw new Error(`The source files in "${folder}" are larger than 20 MB together. Choose a subfolder.`);
  const files = await Promise.all(wanted.map(async (file) => ({ path: inside(file), source: await file.text() })));
  files.sort((a, b) => a.path.localeCompare(b.path));
  return encodeFolderValue(folder, files);
}

/** Image picker that decodes to raw pixels. Null on cancel. */
export async function pickPixelImageValue(): Promise<string | null> {
  const [file] = await pickFiles((input) => {
    input.accept = 'image/*';
  });
  if (!file) return null;
  const bitmap = await createImageBitmap(file).catch(() => {
    throw new Error(`"${file.name}" is not an image this browser can read.`);
  });
  const { width, height } = bitmap;
  if (width > MAX_PIXEL_SIDE || height > MAX_PIXEL_SIDE) throw new Error(`"${file.name}" is ${width} × ${height} px; the limit is ${MAX_PIXEL_SIDE} × ${MAX_PIXEL_SIDE}.`);
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext('2d', { willReadFrequently: true });
  if (!context) throw new Error('This browser cannot read image pixels.');
  context.drawImage(bitmap, 0, 0);
  return encodeImageValue(file.name, width, height, context.getImageData(0, 0, width, height).data);
}
