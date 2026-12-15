/**
 * Pictures for the image tool. A drawing holds only the id of its picture; whoever keeps the
 * pictures (the app's picture store) says where to find them with `setPictureSource`. Painting
 * needs an HTMLImageElement, which loads asynchronously: this cache hands out the element once it
 * is ready and tells whoever asked meanwhile when to repaint.
 */

const PICTURE_ID = /^pic-[0-9a-f]{16}-[0-9a-z]{1,6}$/;

/** True for a string shaped like the id of a picture. Says nothing about whether the picture is still kept. */
export function isPictureId(value: unknown): value is string {
  return typeof value === 'string' && PICTURE_ID.test(value);
}

/** The id of a picture: two hashes of its data and its length, so the same picture always gets the same id. */
export function pictureId(data: string): string {
  let a = 0x811c9dc5;
  let b = 5381;
  for (let i = 0; i < data.length; i++) {
    const code = data.charCodeAt(i);
    a = Math.imul(a ^ code, 0x01000193);
    b = Math.imul(b, 33) ^ code;
  }
  const hex = (value: number): string => (value >>> 0).toString(16).padStart(8, '0');
  return `pic-${hex(a)}${hex(b)}-${data.length.toString(36)}`;
}

interface Entry {
  image: HTMLImageElement;
  ready: boolean;
  failed: boolean;
  /** Callbacks to run once the picture has loaded. */
  waiting: Set<() => void>;
}

/**
 * Most pictures kept decoded; the least recently used one goes first. Every paint asks for every
 * picture on the chart, so this has to be more than a chart can hold (200 drawings): with less,
 * each paint would push out pictures it needs a moment later and none would ever be shown.
 */
const MAX_ENTRIES = 256;

const cache = new Map<string, Entry>();

let source: (id: string) => string | null = () => null;

/** Says where pictures come from: `find` gives the data URL of a picture id, or null when it is not kept. */
export function setPictureSource(find: (id: string) => string | null): void {
  source = find;
  cache.clear();
}

/** Whether the picture with this id can be shown. */
export function hasPicture(id: string | undefined): id is string {
  return id !== undefined && source(id) !== null;
}

function entryFor(id: string): Entry | null {
  const known = cache.get(id);
  if (known) {
    // Re-insert so the map's order is least recently used first.
    cache.delete(id);
    cache.set(id, known);
    return known;
  }
  const src = source(id);
  if (src === null || typeof Image !== 'function') return null;
  const image = new Image();
  const entry: Entry = { image, ready: false, failed: false, waiting: new Set() };
  image.onload = () => {
    entry.ready = image.naturalWidth > 0 && image.naturalHeight > 0;
    entry.failed = !entry.ready;
    const waiting = Array.from(entry.waiting);
    entry.waiting.clear();
    for (const notify of waiting) notify();
  };
  image.onerror = () => {
    entry.failed = true;
    entry.waiting.clear();
  };
  image.src = src;
  cache.set(id, entry);
  if (cache.size > MAX_ENTRIES) {
    const oldest = cache.keys().next().value;
    if (oldest !== undefined) cache.delete(oldest);
  }
  return entry;
}

/**
 * The decoded picture with this id, or null while it is loading (or is not kept, or cannot be
 * decoded). `onReady` is called once when a picture that was still loading becomes available.
 */
export function drawingImage(id: string, onReady?: () => void): HTMLImageElement | null {
  const entry = entryFor(id);
  if (!entry) return null;
  if (entry.ready) return entry.image;
  if (!entry.failed && onReady) entry.waiting.add(onReady);
  return null;
}

/** Height divided by width of a picture, or null until it has loaded. */
export function imageRatio(id: string): number | null {
  const entry = entryFor(id);
  if (!entry || !entry.ready) return null;
  return entry.image.naturalHeight / entry.image.naturalWidth;
}
