/** Largest image accepted as a node background: it is stored inside the project file as a data: URI. */
export const MAX_IMAGE_BYTES = 4 * 1024 * 1024;

/** Triggers a browser download of `text` as `fileName`. */
export function downloadTextFile(fileName: string, text: string, mimeType = 'application/json'): void {
  const url = URL.createObjectURL(new Blob([text], { type: `${mimeType};charset=utf-8` }));
  const link = document.createElement('a');
  link.href = url;
  link.download = fileName;
  link.style.display = 'none';
  document.body.appendChild(link);
  link.click();
  link.remove();
  // The download has started by now; keep the URL alive briefly for slow browsers.
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/** Opens a native file picker; resolves with the chosen file, or null when the dialog is cancelled. */
function pickFile(accept: string): Promise<File | null> {
  return new Promise((resolve) => {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = accept;
    input.addEventListener('change', () => resolve(input.files?.[0] ?? null));
    input.addEventListener('cancel', () => resolve(null));
    input.click();
  });
}

/** Opens a native file picker restricted to `accept` (e.g. ".json") and resolves with the text; null on cancel. */
export async function pickTextFile(accept: string): Promise<{ name: string; text: string } | null> {
  const file = await pickFile(accept);
  return file ? { name: file.name, text: await file.text() } : null;
}

/** Opens an image picker and resolves with a data: URI (for node image backgrounds); null on cancel. */
export async function pickImageAsDataUri(): Promise<string | null> {
  const file = await pickFile('image/*');
  if (!file) return null;
  if (file.size > MAX_IMAGE_BYTES) {
    throw new Error(`"${file.name}" is larger than ${MAX_IMAGE_BYTES / (1024 * 1024)} MB. Use a smaller image: it is stored inside the project file.`);
  }
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.addEventListener('load', () => resolve(String(reader.result)));
    reader.addEventListener('error', () => reject(new Error(`Could not read "${file.name}".`)));
    reader.readAsDataURL(file);
  });
}
