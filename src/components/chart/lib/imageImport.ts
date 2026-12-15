/**
 * Turns a picture the user chose into what an image drawing stores: a data URL small enough for
 * local storage. Pictures are scaled down to at most MAX_IMAGE_EDGE px on their long side and
 * re-encoded; an animated GIF becomes its first frame.
 */
import { MAX_DRAWING_IMAGE } from '../../../chart/drawings/types';

/** Longest side of a stored picture, in px. Twice the widest it is shown, for sharp screens. */
export const MAX_IMAGE_EDGE = 1280;
/** Largest file accepted, before scaling. */
export const MAX_IMAGE_FILE_BYTES = 25 * 1024 * 1024;

const ACCEPTED = ['image/png', 'image/jpeg', 'image/webp', 'image/gif'];

/** The `accept` attribute for the file input. */
export const IMAGE_ACCEPT = ACCEPTED.join(',');

/** Why a picture could not be used, in words for the user. */
export class ImageImportError extends Error {}

function loadElement(file: File): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const image = new Image();
    image.onload = () => {
      URL.revokeObjectURL(url);
      resolve(image);
    };
    image.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new ImageImportError('That file could not be read as a picture.'));
    };
    image.src = url;
  });
}

function encode(source: CanvasImageSource, width: number, height: number, type: string, quality: number): string | null {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;
  if (type === 'image/jpeg') {
    // JPEG has no transparency: put the picture on white rather than on black.
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, width, height);
  }
  ctx.drawImage(source, 0, 0, width, height);
  const url = canvas.toDataURL(type, quality);
  // A browser that cannot write the asked type answers with a PNG instead.
  return url.startsWith(`data:${type}`) ? url : null;
}

/**
 * The data URL to store for `file`. Rejects with an {@link ImageImportError} when the file is not
 * a PNG, JPEG, WebP or GIF, is too large, or cannot be decoded or made small enough.
 */
export async function importImage(file: File): Promise<string> {
  if (!ACCEPTED.includes(file.type)) throw new ImageImportError('Choose a PNG, JPEG, WebP or GIF picture.');
  if (file.size > MAX_IMAGE_FILE_BYTES) throw new ImageImportError('That picture is too large. Choose one under 25 MB.');
  const image = await loadElement(file);
  const naturalWidth = image.naturalWidth;
  const naturalHeight = image.naturalHeight;
  if (!(naturalWidth > 0) || !(naturalHeight > 0)) throw new ImageImportError('That file could not be read as a picture.');
  let scale = Math.min(1, MAX_IMAGE_EDGE / Math.max(naturalWidth, naturalHeight));
  // WebP keeps transparency and is small; JPEG is the fallback where WebP cannot be written.
  for (let attempt = 0; attempt < 6; attempt++) {
    const width = Math.max(1, Math.round(naturalWidth * scale));
    const height = Math.max(1, Math.round(naturalHeight * scale));
    const url = encode(image, width, height, 'image/webp', 0.82) ?? encode(image, width, height, 'image/jpeg', 0.85);
    if (url === null) break; // this browser cannot encode pictures at all
    if (url.length <= MAX_DRAWING_IMAGE) return url;
    scale *= 0.7;
  }
  throw new ImageImportError('That picture could not be made small enough to keep.');
}
