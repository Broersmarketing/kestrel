import type { Candle } from '../../types';
import {
  DEFAULT_BAR_SPACING,
  DEFAULT_RIGHT_OFFSET,
  MAX_BAR_SPACING,
  MAX_FUTURE_FRACTION,
  MIN_BAR_SPACING,
  MIN_FIT_BAR_SPACING,
  MIN_VISIBLE_BARS,
  TimeScale,
  defaultBarSpacing,
  lowerBoundTime,
} from './timeScale';
import { makeCandles } from './test-utils';

const MINUTE = 60_000;

function scale(count: number, width = 800): { ts: TimeScale; candles: Candle[] } {
  const candles = makeCandles(count, { start: 1_000_000 * MINUTE, step: MINUTE });
  const ts = new TimeScale();
  ts.setData(candles, MINUTE);
  ts.setWidth(width);
  ts.reset();
  return { ts, candles };
}

describe('defaultBarSpacing', () => {
  it('uses 8 px on wide plots and tightens on narrow ones so 60+ bars fit', () => {
    expect(defaultBarSpacing(1200)).toBe(DEFAULT_BAR_SPACING);
    const phonePlot = 264;
    const spacing = defaultBarSpacing(phonePlot);
    expect(spacing).toBeLessThan(DEFAULT_BAR_SPACING);
    expect(phonePlot / spacing - DEFAULT_RIGHT_OFFSET).toBeGreaterThanOrEqual(60);
  });

  it('falls back to the default for a zero-width plot', () => {
    expect(defaultBarSpacing(0)).toBe(DEFAULT_BAR_SPACING);
  });
});

describe('lowerBoundTime', () => {
  it('finds the first bar at or after a time', () => {
    const candles = makeCandles(5, { start: 0, step: 10 });
    expect(lowerBoundTime(candles, -5)).toBe(0);
    expect(lowerBoundTime(candles, 0)).toBe(0);
    expect(lowerBoundTime(candles, 11)).toBe(2);
    expect(lowerBoundTime(candles, 40)).toBe(4);
    expect(lowerBoundTime(candles, 41)).toBe(5);
    expect(lowerBoundTime([], 3)).toBe(0);
  });
});

describe('TimeScale index <-> x', () => {
  it('places the newest bar rightOffset slots from the right edge', () => {
    const { ts } = scale(500);
    expect(ts.barSpacing).toBe(8);
    expect(ts.rightOffset).toBe(DEFAULT_RIGHT_OFFSET);
    expect(ts.indexToX(499)).toBeCloseTo(800 - (DEFAULT_RIGHT_OFFSET + 0.5) * 8);
    expect(ts.indexToX(498)).toBeCloseTo(ts.indexToX(499) - 8);
  });

  it('round-trips and rounds to the bar slot under x', () => {
    const { ts } = scale(500);
    for (const i of [0, 123.25, 499, 510]) expect(ts.xToIndex(ts.indexToX(i))).toBeCloseTo(i);
    const x = ts.indexToX(450);
    expect(ts.barIndexAt(x + 3.9)).toBe(450);
    expect(ts.barIndexAt(x - 3.9)).toBe(450);
    expect(ts.barIndexAt(x + 4.1)).toBe(451);
  });

  it('reports the visible window and realtime state', () => {
    const { ts } = scale(500);
    expect(ts.lastVisible()).toBe(499);
    expect(ts.firstVisible()).toBe(499 - (100 - DEFAULT_RIGHT_OFFSET) + 1);
    expect(ts.isAtRealtime()).toBe(true);
    ts.scrollBars(-50);
    expect(ts.lastVisible()).toBe(499 - 50 + DEFAULT_RIGHT_OFFSET);
    expect(ts.isAtRealtime()).toBe(false);
  });

  it('handles no data and zero width without NaN indices leaking into ranges', () => {
    const ts = new TimeScale();
    ts.setWidth(0);
    expect(ts.count).toBe(0);
    expect(ts.lastVisible()).toBe(-1);
    expect(ts.firstVisible()).toBeGreaterThan(ts.lastVisible());
    expect(ts.isAtRealtime()).toBe(false);
    expect(Number.isNaN(ts.timeToX(5))).toBe(true);
  });

  it('shows a single bar', () => {
    const { ts } = scale(1);
    expect(ts.firstVisible()).toBe(0);
    expect(ts.lastVisible()).toBe(0);
    expect(ts.isAtRealtime()).toBe(true);
  });
});

describe('TimeScale zoom', () => {
  it('keeps the bar under the cursor fixed', () => {
    const { ts } = scale(2000);
    ts.scrollBars(-300);
    const x = 317;
    const anchor = ts.xToIndex(x);
    ts.zoomAt(x, 1.7);
    expect(ts.barSpacing).toBeCloseTo(8 * 1.7);
    expect(ts.xToIndex(x)).toBeCloseTo(anchor, 6);
    ts.zoomAt(x, 0.31);
    expect(ts.xToIndex(x)).toBeCloseTo(anchor, 6);
  });

  it('clamps spacing to the gesture limits', () => {
    const { ts } = scale(2000);
    ts.zoomAt(400, 1000);
    expect(ts.barSpacing).toBe(MAX_BAR_SPACING);
    ts.zoomAt(400, 1e-6);
    expect(ts.barSpacing).toBe(MIN_BAR_SPACING);
  });

  it('ignores nonsense factors', () => {
    const { ts } = scale(100);
    ts.zoomAt(400, 0);
    ts.zoomAt(400, NaN);
    ts.zoomAt(400, -2);
    expect(ts.barSpacing).toBe(8);
  });

  it('lets a fit go below the gesture minimum, from where zoom can only go in', () => {
    const { ts } = scale(3000, 600);
    ts.fitIndices(0, 2999);
    expect(ts.barSpacing).toBeCloseTo(0.2);
    expect(ts.barSpacing).toBeGreaterThanOrEqual(MIN_FIT_BAR_SPACING);
    expect(ts.firstVisible()).toBe(0);
    expect(ts.lastVisible()).toBe(2999);
    const before = ts.barSpacing;
    ts.zoomAt(300, 0.5);
    expect(ts.barSpacing).toBe(before);
    ts.zoomAt(300, 2);
    expect(ts.barSpacing).toBeCloseTo(before * 2);
  });
});

describe('TimeScale scroll clamps', () => {
  it('keeps the scroll position while the plot has no width', () => {
    const { ts } = scale(500);
    expect(ts.rightOffset).toBe(DEFAULT_RIGHT_OFFSET);
    // Hidden / detached container: the future-space limit cannot be evaluated, so it is not applied.
    ts.setWidth(0);
    expect(ts.rightOffset).toBe(DEFAULT_RIGHT_OFFSET);
    ts.setWidth(800);
    expect(ts.rightOffset).toBe(DEFAULT_RIGHT_OFFSET);
    // The limit is applied again as soon as there is a width to measure it against.
    ts.setWidth(0);
    ts.setRightOffset(10_000);
    ts.setWidth(800);
    expect(ts.rightOffset).toBeCloseTo((800 * MAX_FUTURE_FRACTION) / 8);
    // The past limit never depends on the width.
    ts.setWidth(0);
    ts.setRightOffset(-10_000);
    expect(ts.rightOffset).toBe(MIN_VISIBLE_BARS - 500);
  });

  it('fits a very long history into a narrow plot', () => {
    const { ts } = scale(20_000, 300);
    ts.fitIndices(0, 19_999, 1);
    expect(ts.barSpacing).toBeGreaterThanOrEqual(MIN_FIT_BAR_SPACING);
    expect(ts.firstVisible()).toBe(0);
    expect(ts.lastVisible()).toBe(19_999);
    expect(ts.indexToX(0)).toBeGreaterThanOrEqual(0);
    expect(ts.indexToX(19_999)).toBeLessThanOrEqual(300);
  });

  it('stops scrolling into the future at 70% of the plot', () => {
    const { ts } = scale(500);
    expect(ts.scrollBars(10_000)).toBe(true);
    expect(ts.rightOffset).toBeCloseTo((800 * MAX_FUTURE_FRACTION) / 8);
    expect(ts.scrollBars(1)).toBe(false);
    // The newest bar is still on screen, in the left 30%.
    expect(ts.indexToX(499)).toBeGreaterThan(0);
    expect(ts.indexToX(499)).toBeLessThan(800 * (1 - MAX_FUTURE_FRACTION) + 8);
  });

  it('stops scrolling into the past when only a few bars remain visible', () => {
    const { ts } = scale(500);
    ts.scrollBars(-10_000);
    expect(ts.rightOffset).toBe(MIN_VISIBLE_BARS - 500);
    expect(ts.firstVisible()).toBe(0);
    expect(ts.lastVisible()).toBe(MIN_VISIBLE_BARS - 1);
  });

  it('can always reach the oldest bar, even when fewer than the minimum fit on screen', () => {
    // 240 px at the maximum spacing holds three slots, fewer than MIN_VISIBLE_BARS.
    const { ts } = scale(200, 240);
    ts.zoomAt(120, 1000);
    expect(ts.barSpacing).toBe(MAX_BAR_SPACING);
    ts.scrollBars(-10_000);
    expect(ts.firstVisible()).toBe(0);
    expect(ts.lastVisible()).toBe(2);
    // Bar 0 is wholly inside the plot, not cut by the left edge.
    expect(ts.indexToX(0) - ts.barSpacing / 2).toBeGreaterThanOrEqual(0);
    expect(ts.scrollBars(-1)).toBe(false);

    // A plot narrower than one slot still keeps one bar on screen.
    ts.setWidth(50);
    ts.scrollBars(-10_000);
    expect(ts.rightOffset).toBe(1 - 200);
    expect(ts.lastVisible()).toBe(0);
  });

  it('fits a short range at the oldest end of a long series', () => {
    const { ts } = scale(200, 240);
    ts.fitIndices(0, 2);
    expect(ts.barSpacing).toBe(MAX_BAR_SPACING);
    expect(ts.firstVisible()).toBe(0);
    expect(ts.lastVisible()).toBe(2);
    // An exact fit whose slot count is below the minimum must not be pushed sideways either.
    ts.setWidth(300);
    ts.fitIndices(0, 3);
    expect(ts.barSpacing).toBeCloseTo(75);
    expect(ts.firstVisible()).toBe(0);
    expect(ts.lastVisible()).toBe(3);
  });

  it('never scrolls a tiny series out of view', () => {
    const { ts } = scale(3);
    ts.scrollBars(-100);
    expect(ts.rightOffset).toBe(0);
    expect(ts.lastVisible()).toBe(2);
  });

  it('scrollPx moves the content with the pointer', () => {
    const { ts } = scale(500);
    const x = ts.indexToX(400);
    expect(ts.scrollPx(40)).toBe(true);
    expect(ts.indexToX(400)).toBeCloseTo(x + 40);
  });
});

describe('TimeScale time <-> x', () => {
  it('maps bar times to bar centres', () => {
    const { ts, candles } = scale(300);
    expect(ts.timeToX(candles[250].time)).toBeCloseTo(ts.indexToX(250));
    expect(ts.xToTime(ts.indexToX(250))).toBeCloseTo(candles[250].time);
  });

  it('interpolates between bars, including across a session gap', () => {
    const candles = makeCandles(4, { start: 0, step: MINUTE });
    // Bars 0,1 then a long gap, then bars 2,3.
    candles[2] = { ...candles[2], time: 100 * MINUTE };
    candles[3] = { ...candles[3], time: 101 * MINUTE };
    const ts = new TimeScale();
    ts.setData(candles, MINUTE);
    ts.setWidth(400);
    expect(ts.timeToIndex(0.5 * MINUTE)).toBeCloseTo(0.5);
    // Halfway through the gap is halfway between bar 1 and bar 2.
    expect(ts.timeToIndex(50.5 * MINUTE)).toBeCloseTo(1.5);
    expect(ts.indexToTime(1.5)).toBeCloseTo(50.5 * MINUTE);
    expect(ts.xToTime(ts.timeToX(42 * MINUTE))).toBeCloseTo(42 * MINUTE, 3);
  });

  it('extrapolates beyond both ends at one bar per nominal interval', () => {
    const { ts, candles } = scale(100);
    const first = candles[0].time;
    const last = candles[99].time;
    expect(ts.timeToIndex(first - 3 * MINUTE)).toBeCloseTo(-3);
    expect(ts.timeToIndex(last + 7.5 * MINUTE)).toBeCloseTo(99 + 7.5);
    expect(ts.timeToX(last + 2 * MINUTE)).toBeCloseTo(ts.indexToX(99) + 2 * ts.barSpacing);
    expect(ts.xToTime(ts.indexToX(99) + 5 * ts.barSpacing)).toBeCloseTo(last + 5 * MINUTE);
    expect(ts.xToTime(ts.indexToX(0) - 4 * ts.barSpacing)).toBeCloseTo(first - 4 * MINUTE);
  });

  it('extrapolates around a single bar', () => {
    const { ts, candles } = scale(1);
    expect(ts.timeToIndex(candles[0].time + 2 * MINUTE)).toBeCloseTo(2);
    expect(ts.timeToIndex(candles[0].time - 2 * MINUTE)).toBeCloseTo(-2);
    expect(ts.indexToTime(0)).toBe(candles[0].time);
  });
});

describe('TimeScale data changes', () => {
  it('keeps the viewport visually still when history is prepended', () => {
    const { ts, candles } = scale(300);
    ts.scrollBars(-120);
    ts.zoomAt(200, 1.3);
    const probe = candles[150];
    const xBefore = ts.timeToX(probe.time);
    const spacingBefore = ts.barSpacing;

    const older = makeCandles(500, { start: candles[0].time - 500 * MINUTE, step: MINUTE });
    const merged = older.concat(candles);
    ts.setData(merged, MINUTE);
    ts.notifyPrepended();

    expect(ts.barSpacing).toBe(spacingBefore);
    expect(ts.timeToX(probe.time)).toBeCloseTo(xBefore, 6);
    expect(ts.indexToX(650)).toBeCloseTo(xBefore, 6);
  });

  it('follows a new bar when pinned to realtime', () => {
    const { ts, candles } = scale(300);
    const pinned = ts.isAtRealtime();
    expect(pinned).toBe(true);
    const xNewest = ts.indexToX(299);
    candles.push({ ...candles[299], time: candles[299].time + MINUTE });
    ts.notifyAppended(1, pinned);
    expect(ts.rightOffset).toBe(DEFAULT_RIGHT_OFFSET);
    expect(ts.indexToX(300)).toBeCloseTo(xNewest);
  });

  it('still counts as at realtime while the plot has no width, unless scrolled back', () => {
    const { ts, candles } = scale(300);
    ts.setWidth(0);
    expect(ts.isAtRealtime()).toBe(true);
    candles.push({ ...candles[299], time: candles[299].time + MINUTE });
    ts.notifyAppended(1, ts.isAtRealtime());
    expect(ts.rightOffset).toBe(DEFAULT_RIGHT_OFFSET);
    ts.setWidth(800);
    expect(ts.isAtRealtime()).toBe(true);

    ts.scrollBars(-150);
    ts.setWidth(0);
    expect(ts.isAtRealtime()).toBe(false);
    // The zero-width answer agrees with the measured one on both sides of the boundary.
    for (const offset of [-1.5, -1, -0.99, 0, 3]) {
      ts.setWidth(0);
      ts.setRightOffset(offset);
      const hidden = ts.isAtRealtime();
      ts.setWidth(800);
      expect(ts.isAtRealtime()).toBe(hidden);
    }
  });

  it('leaves the view alone when a bar arrives while scrolled back', () => {
    const { ts, candles } = scale(300);
    ts.scrollBars(-150);
    const pinned = ts.isAtRealtime();
    expect(pinned).toBe(false);
    const x = ts.indexToX(100);
    candles.push({ ...candles[299], time: candles[299].time + MINUTE });
    ts.notifyAppended(1, pinned);
    expect(ts.indexToX(100)).toBeCloseTo(x);
  });
});

describe('TimeScale fits', () => {
  it('fits an index range edge to edge', () => {
    const { ts } = scale(1000);
    ts.fitIndices(200, 299);
    expect(ts.barSpacing).toBeCloseTo(8);
    expect(ts.firstVisible()).toBe(200);
    expect(ts.lastVisible()).toBe(299);
    expect(ts.indexToX(200)).toBeCloseTo(4);
    expect(ts.indexToX(299)).toBeCloseTo(796);
  });

  it('caps spacing for a tiny range and anchors it to the last bar', () => {
    const { ts } = scale(1000);
    ts.fitIndices(990, 992);
    expect(ts.barSpacing).toBe(MAX_BAR_SPACING);
    expect(ts.lastVisible()).toBe(992);
  });

  it('accepts reversed and out-of-range indices', () => {
    const { ts } = scale(50);
    ts.fitIndices(999, -5, 1);
    expect(ts.firstVisible()).toBe(0);
    expect(ts.lastVisible()).toBe(49);
  });

  it('reset and scrollToRealtime return to the newest bars', () => {
    const { ts } = scale(1000);
    ts.zoomAt(100, 3);
    ts.scrollBars(-400);
    ts.scrollToRealtime();
    expect(ts.barSpacing).toBeCloseTo(24);
    expect(ts.isAtRealtime()).toBe(true);
    ts.reset();
    expect(ts.barSpacing).toBe(8);
    expect(ts.rightOffset).toBe(DEFAULT_RIGHT_OFFSET);
  });

  it('keeps the right edge anchored when the plot is resized', () => {
    const { ts } = scale(1000);
    const gap = 800 - ts.indexToX(999);
    ts.setWidth(500);
    expect(500 - ts.indexToX(999)).toBeCloseTo(gap);
  });
});
