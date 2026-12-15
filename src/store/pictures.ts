/**
 * Which pictures are in use, and the two moments that matters: when a picture is added (so that
 * unused ones make room for it) and when the app starts (so that they do not pile up).
 *
 * "In use" covers this tab and what is in storage. Another tab of the app shares the pictures but
 * not this tab's memory; what it drew is known here only from what it stored, and forgetting a
 * picture it still shows would leave it with an empty frame after its next reload.
 */
import { isPictureId } from '../chart/drawings/images';
import { useChartStore } from './chartStore';
import { useLayoutStore } from './layoutStore';
import { addPicture, prunePictures } from './pictureStore';
import type { ActionResult } from './result';
import { readRaw, storageKey } from './storage';
import { isRecord } from './validate';

/** One image drawing, by the symbol it is on and its id. */
export interface PictureHolder {
  symbol: string;
  id: string;
}

/** Adds the picture ids in a `drawingsBySymbol` map (of any origin) to `into`, skipping the drawing `except`. */
function collect(map: unknown, into: Set<string>, except?: PictureHolder): void {
  if (!isRecord(map)) return;
  for (const [symbol, drawings] of Object.entries(map)) {
    if (!Array.isArray(drawings)) continue;
    for (const drawing of drawings as unknown[]) {
      if (!isRecord(drawing) || !isPictureId(drawing.image)) continue;
      if (except && except.symbol === symbol && drawing.id === except.id) continue;
      into.add(drawing.image);
    }
  }
}

function collectLayouts(layouts: unknown, into: Set<string>): void {
  if (!Array.isArray(layouts)) return;
  for (const layout of layouts as unknown[]) {
    if (isRecord(layout) && isRecord(layout.snapshot)) collect(layout.snapshot.drawingsBySymbol, into);
  }
}

/** The stored state of a store, as it is in storage right now, or null. */
function storedState(name: string): Record<string, unknown> | null {
  const raw = readRaw(storageKey(name));
  if (raw === null) return null;
  try {
    const parsed: unknown = JSON.parse(raw);
    return isRecord(parsed) && isRecord(parsed.state) ? parsed.state : null;
  } catch {
    return null;
  }
}

/**
 * Ids of the pictures shown by a drawing on any symbol's chart or in any saved layout, in this tab
 * or in storage. Drawings that only undo could bring back do not count: removing a picture has to
 * make room at once.
 *
 * `except` leaves one drawing on a chart out: the one whose picture is being replaced, so that the
 * picture it gives up can make room for the new one (unless something else still shows it).
 */
export function picturesInUse(except?: PictureHolder): Set<string> {
  const ids = new Set<string>();
  collect(useChartStore.getState().drawingsBySymbol, ids, except);
  collectLayouts(useLayoutStore.getState().layouts, ids);
  collect(storedState('chart')?.drawingsBySymbol, ids, except);
  collectLayouts(storedState('layouts')?.layouts, ids);
  return ids;
}

/**
 * Keeps a picture for an image drawing and returns its id, or says why it cannot be kept. See
 * `addPicture`. `replacing` names the drawing that will show it instead of the picture it has now.
 */
export function keepPicture(data: string, replacing?: PictureHolder): ActionResult<{ id: string }> {
  return addPicture(data, () => picturesInUse(replacing));
}

/** Forgets the pictures that no drawing shows any more. Returns how many. Run at start-up. */
export function dropUnusedPictures(): number {
  return prunePictures(picturesInUse());
}
