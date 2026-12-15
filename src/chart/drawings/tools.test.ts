import { handlePositions, hitTestDrawing } from './geometry';
import { pictureId, setPictureSource } from './images';
import type { Prim } from './prims';
import { renderDrawing } from './render';
import { BAR_MS, TEST_THEME, dataAt, drawingAt, makeCoords, makeCtx, timeAt } from './test-utils';
import { buildPrims, completeDrawing, wrapText } from './tools';
import type { DrawingBar } from './types';

type TextPrim = Extract<Prim, { k: 'text' }>;

function texts(prims: Prim[] | null): string[] {
  return (prims ?? []).filter((prim): prim is TextPrim => prim.k === 'text').map((prim) => prim.text);
}

/** Bars ten px apart from x = 100; bar i closes at 150 + i on volume 100 * (i + 1). */
function bars(count: number): DrawingBar[] {
  return Array.from({ length: count }, (_, i) => {
    const close = 150 + i;
    return { time: timeAt(100 + i * 10), open: close - 1, high: close + 2, low: close - 3, close, volume: 100 * (i + 1) };
  });
}

function withBars(list: DrawingBar[]) {
  return makeCoords({ barStep: BAR_MS, bars: (from, to) => list.filter((bar) => bar.time >= from && bar.time <= to) });
}

describe('wrapText', () => {
  it('wraps on words and keeps line breaks', () => {
    expect(wrapText('one two three four', 9, 5)).toEqual(['one two', 'three', 'four']);
    expect(wrapText('first\n\nsecond', 20, 5)).toEqual(['first', '', 'second']);
  });

  it('cuts a word longer than a line and marks text that does not fit', () => {
    expect(wrapText('x.com/somebody/status/123456', 10, 5)).toEqual(['x.com/some', 'body/statu', 's/123456']);
    const cut = wrapText('a b c d e f g h', 1, 3);
    expect(cut).toHaveLength(3);
    expect(cut[2].endsWith('…')).toBe(true);
  });
});

describe('cross line', () => {
  it('crosses the whole plot at its point and is labelled with its price', () => {
    const coords = makeCoords();
    const cross = drawingAt('crossLine', [[220, 140]]);
    const prims = buildPrims(cross, coords, (p) => p.toFixed(2)) ?? [];
    expect(prims.filter((prim) => prim.k === 'seg')).toEqual([
      expect.objectContaining({ a: { x: 0, y: 140 }, b: { x: 800, y: 140 } }),
      expect.objectContaining({ a: { x: 220, y: 0 }, b: { x: 220, y: 400 } }),
    ]);
    expect(texts(prims)).toEqual(['165.00']);
    expect(hitTestDrawing(cross, coords, 700, 141, 6)).toBe('body');
    expect(hitTestDrawing(cross, coords, 221, 20, 6)).toBe('body');
    expect(hitTestDrawing(cross, coords, 600, 300, 6)).toBeNull();
  });
});

describe('fixed Gann square', () => {
  it('stays square on screen and keeps its second handle on the far corner', () => {
    const coords = makeCoords();
    const up = drawingAt('gannSquareFixed', [
      [100, 300],
      [220, 290],
    ]);
    expect(handlePositions(up, coords)).toEqual([
      { x: 100, y: 300 },
      { x: 220, y: 180 },
    ]);
    const down = drawingAt('gannSquareFixed', [
      [300, 100],
      [240, 130],
    ]);
    expect(handlePositions(down, coords)).toEqual([
      { x: 300, y: 100 },
      { x: 240, y: 160 },
    ]);
    // The handle is grabbed where it is shown, not where the stored point is.
    expect(hitTestDrawing(up, coords, 220, 180, 6)).toEqual({ handle: 1 });
  });
});

describe('volume profiles', () => {
  it('draws rows, a point of control and its price for a fixed range', () => {
    const coords = withBars(bars(20));
    const profile = drawingAt('fixedRangeVolumeProfile', [
      [100, 200],
      [290, 200],
    ]);
    const prims = buildPrims(profile, coords, (p) => p.toFixed(2)) ?? [];
    const rows = prims.filter((prim) => prim.k === 'path' && prim.style?.stroke === false && !prim.style?.ghost);
    expect(rows.length).toBeGreaterThan(10);
    // Every row starts at the left edge of the range and stays inside it.
    for (const row of rows) {
      if (row.k !== 'path') continue;
      expect(Math.min(...row.pts.map((q) => q.x))).toBeGreaterThanOrEqual(100);
      expect(Math.max(...row.pts.map((q) => q.x))).toBeLessThanOrEqual(290);
    }
    expect(texts(prims).filter((text) => text.startsWith('POC '))).toHaveLength(1);
  });

  it('runs an anchored profile from its bar to the latest bar', () => {
    const list = bars(20);
    const coords = withBars(list);
    const all = buildPrims(drawingAt('anchoredVolumeProfile', [[100, 200]]), coords) ?? [];
    const late = buildPrims(drawingAt('anchoredVolumeProfile', [[250, 200]]), coords) ?? [];
    const outline = (prims: Prim[]): number[] => {
      const frame = prims.find((prim) => prim.k === 'path' && prim.style?.dash === 'dotted');
      return frame && frame.k === 'path' ? frame.pts.map((q) => q.x) : [];
    };
    expect(Math.min(...outline(all))).toBe(100);
    expect(Math.max(...outline(all))).toBe(290);
    expect(Math.min(...outline(late))).toBe(250);
    expect(Math.max(...outline(late))).toBe(290);
  });

  it('says so when there are no bars or no volume', () => {
    const none = buildPrims(
      drawingAt('fixedRangeVolumeProfile', [
        [100, 200],
        [290, 200],
      ]),
      makeCoords(),
    );
    expect(texts(none)).toEqual(['No bars in this range']);
    const silent = withBars(bars(5).map((bar) => ({ ...bar, volume: 0 })));
    expect(texts(buildPrims(drawingAt('anchoredVolumeProfile', [[100, 200]]), silent))).toEqual(['No volume for these bars']);
  });
});

describe('bars pattern', () => {
  it('copies bars as positions between the lowest low and the highest high', () => {
    const coords = withBars(bars(20));
    const done = completeDrawing('barsPattern', [dataAt(190, 10), dataAt(140, 390)], coords);
    expect(done?.points).toEqual([
      { time: timeAt(140), price: 151 },
      { time: timeAt(190), price: 161 },
    ]);
    expect(done?.bars).toHaveLength(24);
    expect(completeDrawing('barsPattern', [dataAt(100, 10), dataAt(100, 20)], coords)).toBeNull();
    expect(completeDrawing('barsPattern', [dataAt(100, 10), dataAt(190, 20)], makeCoords())).toBeNull();
  });

  it('paints one wick and one body per copied bar, spread between its two points', () => {
    const coords = withBars(bars(20));
    const done = completeDrawing('barsPattern', [dataAt(140, 0), dataAt(190, 0)], coords);
    const pattern = { ...drawingAt('barsPattern', [[0, 0], [0, 0]]), points: done?.points ?? [], bars: done?.bars };
    const prims = buildPrims(pattern, coords) ?? [];
    const wicks = prims.filter((prim) => prim.k === 'seg');
    expect(wicks).toHaveLength(6);
    expect(prims.filter((prim) => prim.k === 'path')).toHaveLength(6);
    // Copied in place, the pattern sits exactly on the bars it came from.
    expect(wicks.map((prim) => (prim.k === 'seg' ? prim.a.x : NaN))).toEqual([140, 150, 160, 170, 180, 190]);
    const first = wicks[0];
    if (first.k === 'seg') {
      expect(first.a.y).toBeCloseTo(coords.priceToY(156), 3);
      expect(first.b.y).toBeCloseTo(coords.priceToY(151), 3);
    }
  });
});

describe('ghost feed', () => {
  it('draws the same sketch bars every time and closes each leg on its turning point', () => {
    const coords = makeCoords({ barStep: BAR_MS });
    const feed = drawingAt('ghostFeed', [
      [100, 200],
      [200, 120],
      [300, 180],
    ]);
    const first = buildPrims(feed, coords) ?? [];
    expect(buildPrims(feed, coords)).toEqual(first);
    const bodies = first.filter((prim) => prim.k === 'path' && prim.closed);
    // Bars are 10 px apart in the fake space: ten per 100 px leg.
    expect(bodies).toHaveLength(20);
    const lastOfFirstLeg = bodies[9];
    if (lastOfFirstLeg.k === 'path') {
      const ys = lastOfFirstLeg.pts.map((q) => q.y);
      expect(ys.some((y) => Math.abs(y - 120) < 1e-6)).toBe(true);
    }
    expect(texts(first)).toEqual(['Ghost feed: a sketch, not prices']);
  });
});

describe('text and content tools', () => {
  it('lays a table out as one label per filled cell', () => {
    const table = drawingAt('table', [[200, 100]], { text: 'Level\tPrice\nEntry\t231.40\nStop\t' });
    expect(texts(buildPrims(table, makeCoords()))).toEqual(['Level', 'Entry', 'Stop', 'Price', '231.40']);
    expect(hitTestDrawing(table, makeCoords(), 215, 130, 6)).toBe('body');
  });

  it('labels a pin only when it has text', () => {
    expect(texts(buildPrims(drawingAt('pin', [[200, 200]], { text: '' }), makeCoords()))).toEqual([]);
    expect(texts(buildPrims(drawingAt('pin', [[200, 200]], { text: 'Gap' }), makeCoords()))).toEqual(['Gap']);
  });

  it('shows what a post says, or where it is, or asks for its link', () => {
    const coords = makeCoords();
    const empty = drawingAt('post', [[200, 200]], { text: '' });
    expect(texts(buildPrims(empty, coords))).toEqual(['Post', 'Paste the link to a post in the toolbar']);
    const linked = { ...empty, link: 'https://x.com/jack/status/20' };
    expect(texts(buildPrims(linked, coords))).toEqual(['@jack', 'x.com/jack/status/20']);
    const read = { ...linked, text: 'jack (@jack) · March 21, 2006\njust setting up my twttr' };
    expect(texts(buildPrims(read, coords))).toEqual(['jack (@jack) · March 21, 2006', 'just setting up my twttr']);
  });

  it('gives an idea a title line and a wrapped body', () => {
    const idea = drawingAt('idea', [[200, 200]], { text: `Breakout\n${'word '.repeat(30).trim()}` });
    const lines = texts(buildPrims(idea, makeCoords()));
    expect(lines[0]).toBe('Breakout');
    expect(lines.length).toBeGreaterThan(2);
    expect(lines.slice(1).every((line) => line.length <= 42)).toBe(true);
  });

  it('frames an image until it has a picture, then shows the picture at its size', () => {
    const coords = makeCoords();
    const frame = buildPrims(drawingAt('image', [[100, 100]]), coords) ?? [];
    expect(frame.some((prim) => prim.k === 'image')).toBe(false);
    expect(texts(frame)).toEqual(['Choose a picture in the toolbar']);
    const data = 'data:image/png;base64,AAAA';
    const id = pictureId(data);
    const picture = drawingAt('image', [[100, 100]], { image: id, size: 300 });
    // The drawing names a picture that is not kept (any more): still a frame.
    expect(texts(buildPrims(picture, coords))).toEqual(['Choose a picture in the toolbar']);
    setPictureSource((asked) => (asked === id ? data : null));
    try {
      const [prim] = buildPrims(picture, coords) ?? [];
      expect(prim).toMatchObject({ k: 'image', at: { x: 100, y: 100 }, w: 300, src: id });
      expect(hitTestDrawing(picture, coords, 250, 150, 6)).toBe('body');
      expect(hitTestDrawing(picture, coords, 450, 150, 6)).toBeNull();
    } finally {
      setPictureSource(() => null);
    }
  });

  it('points an arrow marker from its tail to its tip', () => {
    const [arrow] = buildPrims(drawingAt('arrowMarker', [[100, 200], [200, 200]]), makeCoords()) ?? [];
    expect(arrow.k).toBe('path');
    if (arrow.k === 'path') {
      expect(arrow.pts).toContainEqual({ x: 200, y: 200 });
      expect(Math.min(...arrow.pts.map((q) => q.x))).toBe(100);
    }
  });

  it('fills a sector between its two edges', () => {
    const [sector] = buildPrims(drawingAt('sector', [[100, 300], [200, 300], [100, 150]]), makeCoords()) ?? [];
    expect(sector.k).toBe('path');
    if (sector.k === 'path') {
      // A quarter turn of radius 100 around (100, 300), ending straight above the centre.
      expect(sector.pts[0]).toEqual({ x: 100, y: 300 });
      const end = sector.pts[sector.pts.length - 1];
      expect(end.x).toBeCloseTo(100, 6);
      expect(end.y).toBeCloseTo(200, 6);
    }
  });
});

describe('a table or an idea that was emptied', () => {
  it('stays the empty grid it is, instead of going back to the starting table', () => {
    const coords = makeCoords();
    // Three rows of two cells, every one of them cleared: only tabs and line breaks are left.
    const emptied = drawingAt('table', [[200, 100]], { text: '\t\n\t\n\t' });
    const prims = buildPrims(emptied, coords) ?? [];
    expect(texts(prims)).toEqual([]);
    // Frame lines between three rows and two columns: two row rules and one column rule.
    expect(prims.filter((prim) => prim.k === 'seg')).toHaveLength(3);
    // One cell, cleared.
    expect((buildPrims(drawingAt('table', [[200, 100]], { text: '' }), coords) ?? []).filter((prim) => prim.k === 'seg')).toHaveLength(0);
  });

  it('shows the starting table only for a table that has no text of its own yet', () => {
    const fresh = { ...drawingAt('table', [[200, 100]]), text: undefined };
    expect(texts(buildPrims(fresh, makeCoords()))).toEqual(['Level', 'Entry', 'Stop', 'Target', 'Price']);
  });

  it('leaves an emptied idea as a bare card', () => {
    expect(texts(buildPrims(drawingAt('idea', [[200, 200]], { text: '\n' }), makeCoords()))).toEqual(['Idea']);
  });
});

describe('counting bars', () => {
  /** One bar length of the fake space (a minute); the "days" below are bar lengths. */
  const DAY = BAR_MS;
  /** Two "weeks" of bars from x = 100: five bars, a gap of two bar lengths without bars, five bars. */
  const sessions = [0, 1, 2, 3, 4, 7, 8, 9, 10, 11].map((day) => {
    const time = timeAt(100) + day * DAY;
    return { time, open: 150, high: 152, low: 148, close: 151, volume: 100 };
  });
  const coords = makeCoords({ barStep: DAY, bars: (from, to) => sessions.filter((bar) => bar.time >= from && bar.time <= to) });
  const x = (day: number): number => coords.timeToX(timeAt(100) + day * DAY);
  const label = (from: number, to: number): string =>
    texts(buildPrims(drawingAt('measure', [[x(from), 200], [x(to), 180]]), coords, (p) => p.toFixed(2))).join(' ');

  it('counts the bars there are, not the days between them', () => {
    // Across the gap: five bars on, though seven bar lengths later.
    expect(label(0, 7)).toContain('5 bars, 7m');
    expect(label(0, 4)).toContain('4 bars, 4m');
    expect(label(7, 0)).toContain('-5 bars');
  });

  it('goes by the bar length only past the newest bar, where there are no bars to count', () => {
    // From the newest bar three bar lengths into the empty space after it.
    expect(label(11, 14)).toContain('3 bars');
    // From the last bar before the gap: five bars on to the newest one, then three more.
    expect(label(4, 14)).toContain('8 bars');
  });

  it('still estimates from the bar length when the bars are not known', () => {
    const plain = makeCoords({ barStep: DAY });
    const text = texts(buildPrims(drawingAt('dateRange', [[x(0), 200], [x(7), 200]]), plain)).join(' ');
    expect(text).toContain('7 bars');
  });
});

describe('what is painted and what can be pressed', () => {
  const theme = { ...TEST_THEME, font: '400 11px system-ui, sans-serif' };

  it('paints the heading row of a table in a font the canvas accepts', () => {
    const fake = makeCtx();
    const table = drawingAt('table', [[200, 100]], { text: 'Level\tPrice\nEntry\t231.40' });
    renderDrawing(fake.ctx, table, makeCoords(), theme, (p) => p.toFixed(2));
    const fonts = new Set(fake.assigned('font'));
    expect(fonts.has('600 11px system-ui, sans-serif')).toBe(true);
    expect(fonts.has('400 11px system-ui, sans-serif')).toBe(true);
    // Never two weights in one font: a canvas throws such a font away.
    expect(Array.from(fonts).some((font) => /\b\d00 \d00\b/.test(String(font)))).toBe(false);
  });

  it('lets a table be pressed where it was painted, not where a guess of its width puts it', () => {
    const coords = makeCoords();
    // Wide cells: the guess (6.6 px a character) runs well past what the fake canvas paints (6 px).
    const cell = 'A cell that is rather wide.';
    const table = drawingAt('table', [[100, 100]], { text: [cell, cell, cell, cell].join('\t') });
    const painted = 4 * (cell.length * 6 + 16);
    const guessed = 4 * (cell.length * 6.6 + 16);
    expect(guessed - painted).toBeGreaterThan(40);
    renderDrawing(makeCtx().ctx, table, coords, theme, (p) => p.toFixed(2));
    expect(hitTestDrawing(table, coords, 100 + painted - 4, 110, 6)).toBe('body');
    expect(hitTestDrawing(table, coords, 100 + painted + 20, 110, 6)).toBeNull();
  });
});
