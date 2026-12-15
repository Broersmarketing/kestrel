import { pictureId } from '../chart/drawings/images';
import { MAX_DRAWING_IMAGE } from '../chart/drawings/types';
import { PICTURE_BUDGET, addPicture, isPictureData, loadPictures, pictureData, pictureUsage, prunePictures, resetPictureStore } from './pictureStore';
import { clearPersistedData } from './storage';

const KEY = 'kestrel:pictures';

/** A valid picture of exactly `length` characters; `seed` makes it different from the others. */
function picture(length: number, seed = 'A'): string {
  const head = 'data:image/png;base64,';
  return head + seed.repeat(length - head.length);
}

function idOf(result: ReturnType<typeof addPicture>): string {
  if (!result.ok) throw new Error(result.error);
  return result.id;
}

beforeEach(() => {
  localStorage.clear();
  clearPersistedData();
  resetPictureStore();
});

afterEach(() => {
  vi.restoreAllMocks();
  resetPictureStore();
});

describe('picture data', () => {
  it('accepts small base64 pictures only', () => {
    expect(isPictureData('data:image/png;base64,AAAA')).toBe(true);
    expect(isPictureData('data:image/webp;base64,AAA=')).toBe(true);
    expect(isPictureData('data:image/svg+xml;base64,AAAA')).toBe(false);
    expect(isPictureData('data:text/html;base64,AAAA')).toBe(false);
    expect(isPictureData('https://example.com/a.png')).toBe(false);
    expect(isPictureData(picture(MAX_DRAWING_IMAGE))).toBe(true);
    expect(isPictureData(picture(MAX_DRAWING_IMAGE + 1))).toBe(false);
    expect(isPictureData(undefined)).toBe(false);
  });
});

describe('picture store', () => {
  it('keeps a picture under an id made from its data, once', () => {
    const data = picture(2_000);
    const id = idOf(addPicture(data));
    expect(id).toBe(pictureId(data));
    expect(pictureData(id)).toBe(data);
    expect(idOf(addPicture(data))).toBe(id);
    expect(pictureUsage()).toBe(2_000);
    expect(pictureData('pic-0000000000000000-1')).toBeNull();
  });

  it('refuses what is not a picture', () => {
    const refused = addPicture('https://example.com/a.png');
    expect(refused.ok).toBe(false);
    expect(pictureUsage()).toBe(0);
    expect(localStorage.getItem(KEY)).toBeNull();
  });

  it('is still there after a reload', () => {
    const data = picture(2_000);
    const id = idOf(addPicture(data));
    loadPictures();
    expect(pictureData(id)).toBe(data);
  });

  it('ignores stored entries that are not the picture their id says', () => {
    const data = picture(500);
    localStorage.setItem(
      KEY,
      JSON.stringify({ version: 1, pictures: { [pictureId(data)]: data, [pictureId(picture(600))]: picture(500, 'B'), nope: data, 'pic-0000000000000000-1': 7 } }),
    );
    loadPictures();
    expect(pictureUsage()).toBe(500);
    localStorage.setItem(KEY, '{not json');
    loadPictures();
    expect(pictureUsage()).toBe(0);
  });

  it('forgets pictures that are not in use, and removes its key when none are left', () => {
    const a = idOf(addPicture(picture(1_000, 'A')));
    const b = idOf(addPicture(picture(1_000, 'B')));
    expect(prunePictures(new Set([b]))).toBe(1);
    expect(pictureData(a)).toBeNull();
    expect(pictureData(b)).not.toBeNull();
    expect(prunePictures(new Set([b]))).toBe(0);
    expect(prunePictures(new Set())).toBe(1);
    expect(localStorage.getItem(KEY)).toBeNull();
  });

  it('makes room by forgetting unused pictures, and says so when there is none', () => {
    const size = MAX_DRAWING_IMAGE;
    const ids: string[] = [];
    const seeds = 'ABCDEFGHIJ';
    for (let i = 0; (i + 1) * size <= PICTURE_BUDGET; i++) ids.push(idOf(addPicture(picture(size, seeds[i]))));
    expect(pictureUsage()).toBeLessThanOrEqual(PICTURE_BUDGET);
    const extra = picture(size, 'Z');
    // Everything is in use: no room.
    const refused = addPicture(extra, () => new Set(ids));
    expect(refused).toEqual({ ok: false, error: expect.stringContaining('no room for another picture') });
    expect(ids.every((id) => pictureData(id) !== null)).toBe(true);
    // One is no longer shown anywhere: it goes, the new one comes.
    const added = addPicture(extra, () => new Set(ids.slice(1)));
    expect(added.ok).toBe(true);
    expect(pictureData(ids[0])).toBeNull();
    expect(pictureData(ids[1])).not.toBeNull();
    expect(pictureUsage()).toBeLessThanOrEqual(PICTURE_BUDGET);
  });

  it('forgets nothing when there is still no room after all', () => {
    const big = [0, 1, 2].map((i) => idOf(addPicture(picture(MAX_DRAWING_IMAGE, 'ABC'[i]))));
    const half = PICTURE_BUDGET - 3 * MAX_DRAWING_IMAGE;
    const shown = idOf(addPicture(picture(half / 2, 'D')));
    const unused = idOf(addPicture(picture(half / 2, 'E')));
    expect(pictureUsage()).toBe(PICTURE_BUDGET);
    const before = localStorage.getItem(KEY);
    // Giving up the unused one would not be enough, so it is not given up either.
    const refused = addPicture(picture(MAX_DRAWING_IMAGE, 'Z'), () => new Set([...big, shown]));
    expect(refused.ok).toBe(false);
    expect(pictureData(unused)).not.toBeNull();
    expect(pictureUsage()).toBe(PICTURE_BUDGET);
    expect(localStorage.getItem(KEY)).toBe(before);
  });

  it('takes in what another tab stored before it writes, so neither tab loses pictures', () => {
    const mine = idOf(addPicture(picture(1_000, 'A')));
    const theirs = picture(1_000, 'B');
    const stored = JSON.parse(localStorage.getItem(KEY) ?? '{}') as { pictures: Record<string, string> };
    stored.pictures[pictureId(theirs)] = theirs;
    localStorage.setItem(KEY, JSON.stringify(stored));
    const third = idOf(addPicture(picture(1_000, 'C')));
    const after = JSON.parse(localStorage.getItem(KEY) ?? '{}') as { pictures: Record<string, string> };
    expect(Object.keys(after.pictures).sort()).toEqual([mine, pictureId(theirs), third].sort());
  });

  it('refuses a picture that does not fit in a full storage, and leaves what was stored alone', () => {
    const first = idOf(addPicture(picture(1_000, 'A')));
    const before = localStorage.getItem(KEY);
    const real = Storage.prototype.setItem;
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(function (this: Storage, key: string, value: string) {
      // Full: only small writes (the probe, and what was already there) still fit.
      if (value.length > 1_200) throw new DOMException('full', 'QuotaExceededError');
      real.call(this, key, value);
    });
    const refused = addPicture(picture(1_000, 'B'));
    expect(refused).toEqual({ ok: false, error: expect.stringContaining('storage of this browser is full') });
    expect(pictureUsage()).toBe(1_000);
    expect(localStorage.getItem(KEY)).toBe(before);
    vi.restoreAllMocks();
    loadPictures();
    expect(pictureData(first)).not.toBeNull();
    expect(pictureUsage()).toBe(1_000);
  });

  it('keeps pictures for the visit where the browser stores nothing at all', () => {
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new DOMException('blocked', 'SecurityError');
    });
    const data = picture(1_000);
    const id = idOf(addPicture(data));
    expect(pictureData(id)).toBe(data);
  });
});
