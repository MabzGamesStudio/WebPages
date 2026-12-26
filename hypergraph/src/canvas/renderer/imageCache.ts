import { requestRender } from '../../store/renderRequest';

/** Most decoded images kept; the least recently drawn one is dropped beyond this. */
const MAX_IMAGES = 1024;

interface Entry {
  image: HTMLImageElement;
  state: 'loading' | 'ready' | 'failed';
}

/** Insertion order = least recently used first (an entry is re-inserted whenever it is read). */
const cache = new Map<string, Entry>();

/**
 * Decoded-image cache keyed by `src`. Returns the HTMLImageElement once decoded, or null while
 * loading (and requests a repaint when it finishes), so the render loop never blocks. An image
 * that fails to load stays failed: it is not retried every frame.
 */
export function getCachedImage(src: string): HTMLImageElement | null {
  const existing = cache.get(src);
  if (existing) {
    cache.delete(src);
    cache.set(src, existing);
    return existing.state === 'ready' ? existing.image : null;
  }
  if (typeof Image === 'undefined') return null;

  const image = new Image();
  const entry: Entry = { image, state: 'loading' };
  image.onload = () => {
    entry.state = 'ready';
    requestRender();
  };
  image.onerror = () => {
    entry.state = 'failed';
    requestRender();
  };
  cache.set(src, entry);
  if (cache.size > MAX_IMAGES) {
    const oldest = cache.keys().next().value;
    if (oldest !== undefined) cache.delete(oldest);
  }
  image.src = src;
  return null;
}

export function clearImageCache(): void {
  cache.clear();
}
