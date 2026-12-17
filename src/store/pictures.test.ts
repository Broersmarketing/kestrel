import type { Drawing } from '../chart/drawings/types';
import { MAX_DRAWING_IMAGE } from '../chart/drawings/types';
import { resetChartStore, useChartStore } from './chartStore';
import { resetLayoutStore, useLayoutStore } from './layoutStore';
import { PICTURE_BUDGET, addPicture, pictureData, resetPictureStore } from './pictureStore';
import { dropUnusedPictures, keepPicture, picturesInUse } from './pictures';
import { resetAllData } from './reset';
import { clearPersistedData } from './storage';

vi.mock('../data', async () => (await import('./testing/fakeData')).fakeDataModule);
vi.mock('../indicators', async () => (await import('./testing/fakeIndicators')).fakeIndicatorsModule);

function picture(length: number, seed: string): string {
  const head = 'data:image/png;base64,';
  return head + seed.repeat(length - head.length);
}

function keep(data: string): string {
  const result = keepPicture(data);
  if (!result.ok) throw new Error(result.error);
  return result.id;
}

function image(id: string, pictureOf: string): Drawing {
  return { id, type: 'image', points: [{ time: 1_000, price: 10 }], color: '#4f8ff7', lineWidth: 2, lineStyle: 'solid', image: pictureOf, size: 220 };
}

beforeEach(() => {
  localStorage.clear();
  clearPersistedData();
  resetChartStore();
  resetLayoutStore();
  resetPictureStore();
});

describe('pictures in use', () => {
  it('counts pictures on any symbol and in any saved layout, not ones only undo could bring back', () => {
    const a = keep(picture(1_000, 'A'));
    const b = keep(picture(1_000, 'B'));
    const c = keep(picture(1_000, 'C'));
    expect(useChartStore.getState().setDrawings('BTCUSDT', [image('one', a)]).ok).toBe(true);
    expect(useChartStore.getState().setDrawings('ETHUSDT', [image('two', b)]).ok).toBe(true);
    expect(picturesInUse()).toEqual(new Set([a, b]));
    // A saved layout holds on to what the chart showed when it was saved.
    expect(useLayoutStore.getState().saveLayoutAs('Pictures').ok).toBe(true);
    useChartStore.getState().setDrawings('BTCUSDT', [image('three', c)]);
    useChartStore.getState().setDrawings('ETHUSDT', []);
    expect(picturesInUse()).toEqual(new Set([a, b, c]));
    useLayoutStore.getState().deleteLayout(useLayoutStore.getState().layouts[0].id);
    expect(picturesInUse()).toEqual(new Set([c]));
    expect(useChartStore.getState().canUndo).toBe(true);
  });

  it('forgets unused pictures at start-up and keeps the ones on a chart', () => {
    const a = keep(picture(1_000, 'A'));
    const b = keep(picture(1_000, 'B'));
    useChartStore.getState().setDrawings('BTCUSDT', [image('one', a)]);
    expect(dropUnusedPictures()).toBe(1);
    expect(pictureData(a)).not.toBeNull();
    expect(pictureData(b)).toBeNull();
  });

  it('makes room for a new picture from the ones no drawing shows', () => {
    const seeds = 'ABCDEFGHIJ';
    const ids: string[] = [];
    for (let i = 0; (i + 1) * MAX_DRAWING_IMAGE <= PICTURE_BUDGET; i++) ids.push(keep(picture(MAX_DRAWING_IMAGE, seeds[i])));
    useChartStore.getState().setDrawings('BTCUSDT', ids.map((id, i) => image(`d${i}`, id)));
    const full = keepPicture(picture(MAX_DRAWING_IMAGE, 'Z'));
    expect(full.ok).toBe(false);
    // Removing a picture from the chart frees its room at once.
    useChartStore.getState().removeDrawing('BTCUSDT', 'd0');
    expect(keepPicture(picture(MAX_DRAWING_IMAGE, 'Z')).ok).toBe(true);
    expect(pictureData(ids[0])).toBeNull();
  });

  it('does not forget pictures that only another tab shows', () => {
    // Another tab filled the room with pictures and stored the drawings that show them. This
    // tab was opened before that: its own chart knows none of those drawings.
    const seeds = 'ABCDEFGHIJ';
    const theirs: string[] = [];
    for (let i = 0; (i + 1) * MAX_DRAWING_IMAGE <= PICTURE_BUDGET; i++) theirs.push(idOfAdd(picture(MAX_DRAWING_IMAGE, seeds[i])));
    const inLayout = theirs.pop() as string;
    localStorage.setItem(
      'kestrel:chart',
      JSON.stringify({ version: 1, state: { drawingsBySymbol: { BTCUSDT: theirs.map((id, i) => image(`t${i}`, id)) } } }),
    );
    localStorage.setItem(
      'kestrel:layouts',
      JSON.stringify({ version: 1, state: { layouts: [{ id: 'l1', name: 'Theirs', snapshot: { drawingsBySymbol: { ETHUSDT: [image('t9', inLayout)] } } }] } }),
    );
    expect(picturesInUse()).toEqual(new Set([...theirs, inLayout]));

    const refused = keepPicture(picture(MAX_DRAWING_IMAGE, 'Z'));
    expect(refused).toEqual({ ok: false, error: expect.stringContaining('no room for another picture') });
    expect([...theirs, inLayout].every((id) => pictureData(id) !== null)).toBe(true);
    // Nor at start-up.
    expect(dropUnusedPictures()).toBe(0);
    // Garbage in storage is no reason to keep or to forget anything.
    localStorage.setItem('kestrel:chart', '{not json');
    localStorage.setItem('kestrel:layouts', JSON.stringify({ state: { layouts: 'none' } }));
    expect(picturesInUse()).toEqual(new Set());
  });

  it('lets a drawing swap its picture for another when the room is full', () => {
    const seeds = 'ABCDEFGHIJ';
    const ids: string[] = [];
    for (let i = 0; (i + 1) * MAX_DRAWING_IMAGE <= PICTURE_BUDGET; i++) ids.push(keep(picture(MAX_DRAWING_IMAGE, seeds[i])));
    useChartStore.getState().setDrawings('BTCUSDT', ids.map((id, i) => image(`d${i}`, id)));
    const next = picture(MAX_DRAWING_IMAGE, 'Z');
    expect(keepPicture(next).ok).toBe(false);

    // The picture d0 shows now is the one it gives up: that is the room for the new one.
    const swapped = keepPicture(next, { symbol: 'BTCUSDT', id: 'd0' });
    expect(swapped.ok).toBe(true);
    expect(pictureData(ids[0])).toBeNull();
    expect(ids.slice(1).every((id) => pictureData(id) !== null)).toBe(true);
  });

  it('does not give up a picture that another drawing or a saved layout still shows', () => {
    const seeds = 'ABCDEFGHIJ';
    const ids: string[] = [];
    for (let i = 0; (i + 1) * MAX_DRAWING_IMAGE <= PICTURE_BUDGET; i++) ids.push(keep(picture(MAX_DRAWING_IMAGE, seeds[i])));
    // d0 and a twin on another symbol show the same picture.
    useChartStore.getState().setDrawings('BTCUSDT', ids.map((id, i) => image(`d${i}`, id)));
    useChartStore.getState().setDrawings('ETHUSDT', [image('twin', ids[0])]);
    const next = picture(MAX_DRAWING_IMAGE, 'Z');
    expect(keepPicture(next, { symbol: 'BTCUSDT', id: 'd0' }).ok).toBe(false);
    expect(pictureData(ids[0])).not.toBeNull();

    // Without the twin, but saved in a layout: still shown when that layout is loaded.
    useChartStore.getState().setDrawings('ETHUSDT', []);
    expect(useLayoutStore.getState().saveLayoutAs('Keeps it').ok).toBe(true);
    expect(keepPicture(next, { symbol: 'BTCUSDT', id: 'd0' }).ok).toBe(false);
    expect(pictureData(ids[0])).not.toBeNull();
  });

  it('erases pictures with everything else', () => {
    const a = idOfAdd(picture(1_000, 'A'));
    resetAllData();
    expect(pictureData(a)).toBeNull();
    expect(localStorage.getItem('kestrel:pictures')).toBeNull();
  });
});

function idOfAdd(data: string): string {
  const result = addPicture(data);
  if (!result.ok) throw new Error(result.error);
  return result.id;
}
