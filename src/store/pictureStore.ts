/**
 * The pictures of image drawings.
 *
 * A drawing holds only the id of its picture. The picture itself (a small data URL made when it is
 * chosen) is kept once here, under its own storage key, however many drawings, undo steps and
 * saved layouts show it. That keeps the chart and layout stores small and gives pictures one
 * budget: a browser allows a site only a few megabytes of local storage, and once that is full no
 * other store could save either.
 *
 * Persisted under `kestrel:pictures`. Nothing in this module throws.
 */
import { isPictureId, pictureId, setPictureSource } from '../chart/drawings/images';
import { MAX_DRAWING_IMAGE } from '../chart/drawings/types';
import { fail, ok, type ActionResult } from './result';
import { readRaw, removeRaw, storageKey, writeRaw } from './storage';
import { isRecord } from './validate';

/** Room for all pictures together, in characters of data URL (about 900 kB of pictures). */
export const PICTURE_BUDGET = 1_200_000;

const STORAGE_NAME = storageKey('pictures');
const PROBE_NAME = storageKey('pictures-probe');
const VERSION = 1;
const IMAGE_DATA = /^data:image\/(?:png|jpeg|webp|gif);base64,[A-Za-z0-9+/]+={0,2}$/;

/** True for a picture that can be kept: a base64 PNG, JPEG, WebP or GIF data URL of at most MAX_DRAWING_IMAGE characters. */
export function isPictureData(value: unknown): value is string {
  return typeof value === 'string' && value.length <= MAX_DRAWING_IMAGE && IMAGE_DATA.test(value);
}

/** Picture id -> data URL, oldest first. */
const pictures = new Map<string, string>();

function used(): number {
  let total = 0;
  for (const data of pictures.values()) total += data.length;
  return total;
}

/** The valid pictures in storage, in stored order. A picture whose id does not match its data is skipped. */
function stored(): [string, string][] {
  const raw = readRaw(STORAGE_NAME);
  if (raw === null) return [];
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return [];
  }
  if (!isRecord(parsed) || !isRecord(parsed.pictures)) return [];
  const out: [string, string][] = [];
  for (const [id, data] of Object.entries(parsed.pictures)) {
    if (isPictureId(id) && isPictureData(data) && pictureId(data) === id) out.push([id, data]);
  }
  return out;
}

/** Takes in pictures that are in storage but not here (another tab stored them), while they fit. */
function adopt(): void {
  let total = used();
  for (const [id, data] of stored()) {
    if (pictures.has(id) || total + data.length > PICTURE_BUDGET) continue;
    pictures.set(id, data);
    total += data.length;
  }
}

/** Writes the pictures to storage. False when they are now only in memory. */
function save(): boolean {
  if (pictures.size === 0) {
    removeRaw(STORAGE_NAME);
    return true;
  }
  return writeRaw(STORAGE_NAME, JSON.stringify({ version: VERSION, pictures: Object.fromEntries(pictures) }));
}

/** Whether this browser stores anything for the app at all (it does not in some private modes). */
function storageWorks(): boolean {
  const worked = writeRaw(PROBE_NAME, '1');
  removeRaw(PROBE_NAME);
  return worked;
}

/** The data URL of a picture, or null when it is not kept (any more). */
export function pictureData(id: string): string | null {
  return pictures.get(id) ?? null;
}

/** Characters of data URL kept right now; compare with PICTURE_BUDGET. */
export function pictureUsage(): number {
  return used();
}

/**
 * Forgets every picture whose id is not in `inUse`. Returns how many were forgotten.
 * A drawing that still points at a forgotten picture shows an empty frame.
 */
export function prunePictures(inUse: ReadonlySet<string>): number {
  let dropped = 0;
  for (const id of Array.from(pictures.keys())) {
    if (inUse.has(id)) continue;
    pictures.delete(id);
    dropped += 1;
  }
  if (dropped > 0) save();
  return dropped;
}

/**
 * Keeps a picture and returns its id; the same picture is kept once and always has the same id.
 *
 * When the pictures would outgrow PICTURE_BUDGET, the ones `inUse` does not list are forgotten
 * first. Refused, with a sentence for the user, when the data is not a picture that can be kept,
 * when there is still no room, or when the browser's storage is full; nothing is forgotten then.
 * Where the browser stores nothing at all, the picture lasts for this visit, like everything else.
 */
export function addPicture(data: string, inUse?: () => ReadonlySet<string>): ActionResult<{ id: string }> {
  if (!isPictureData(data)) return fail('That picture cannot be kept. Choose a PNG, JPEG, WebP or GIF picture.');
  adopt();
  const id = pictureId(data);
  if (pictures.has(id)) return ok({ id });
  // Set aside rather than forgotten, until the new picture is safely kept.
  const aside: [string, string][] = [];
  if (used() + data.length > PICTURE_BUDGET && inUse) {
    const keep = inUse();
    for (const entry of Array.from(pictures)) {
      if (keep.has(entry[0])) continue;
      aside.push(entry);
      pictures.delete(entry[0]);
    }
  }
  const putBack = (): void => {
    for (const [key, value] of aside) pictures.set(key, value);
  };
  if (used() + data.length > PICTURE_BUDGET) {
    putBack();
    return fail('There is no room for another picture. Remove a picture from a chart or from a saved layout, then try again.');
  }
  pictures.set(id, data);
  if (!save() && storageWorks()) {
    // The write did not fit although storage works: put back what was there, so that what is
    // stored and what is shown stay the same.
    pictures.delete(id);
    putBack();
    save();
    return fail('The storage of this browser is full, so the picture could not be kept.');
  }
  return ok({ id });
}

/** Forgets every picture, here and in storage. Used by `resetAllData` and by tests. */
export function resetPictureStore(): void {
  pictures.clear();
  removeRaw(STORAGE_NAME);
}

/** Reads the pictures back from storage, replacing what is held. Runs once when the app loads; tests call it again. */
export function loadPictures(): void {
  pictures.clear();
  adopt();
}

loadPictures();
setPictureSource(pictureData);
