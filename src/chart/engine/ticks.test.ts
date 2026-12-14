import type { Candle } from '../../types';
import {
  TIME_WEIGHT,
  computeTimeWeights,
  formatTimeTick,
  isMajorTimeWeight,
  niceStep,
  priceTicks,
  selectTimeTicks,
  tickScanStart,
  timeWeight,
} from './ticks';

const DAY = 86_400_000;

function bars(times: number[]): Candle[] {
  return times.map((time) => ({ time, open: 1, high: 1, low: 1, close: 1, volume: 0 }));
}

describe('niceStep', () => {
  it('rounds up to 1 / 2 / 2.5 / 5 x 10^n', () => {
    expect(niceStep(1)).toBe(1);
    expect(niceStep(1.2)).toBe(2);
    expect(niceStep(2.1)).toBe(2.5);
    expect(niceStep(2.6)).toBe(5);
    expect(niceStep(7)).toBe(10);
    expect(niceStep(0.03)).toBeCloseTo(0.05);
    expect(niceStep(180)).toBe(200);
    expect(niceStep(2300)).toBe(2500);
    expect(niceStep(0.00012)).toBeCloseTo(0.0002);
  });

  it('keeps exact powers of ten', () => {
    expect(niceStep(10)).toBe(10);
    expect(niceStep(1000)).toBe(1000);
    expect(niceStep(0.01)).toBeCloseTo(0.01);
  });

  it('respects label precision', () => {
    // 2.5 needs one decimal; with whole-number labels it must become 5.
    expect(niceStep(2.1, 0)).toBe(5);
    expect(niceStep(2.1, 1)).toBe(2.5);
    expect(niceStep(0.021, 2)).toBeCloseTo(0.05);
    expect(niceStep(0.021, 3)).toBeCloseTo(0.025);
    // Never finer than one unit of precision.
    expect(niceStep(0.0003, 2)).toBeCloseTo(0.01);
    expect(niceStep(0.2, 0)).toBe(1);
  });

  it('falls back to 1 for nonsense', () => {
    expect(niceStep(0)).toBe(1);
    expect(niceStep(-3)).toBe(1);
    expect(niceStep(NaN)).toBe(1);
    expect(niceStep(Infinity)).toBe(1);
  });
});

describe('priceTicks', () => {
  it('produces ascending nice values spaced at least 44 px apart', () => {
    const min = 228.37;
    const max = 233.91;
    const height = 420;
    const ticks = priceTicks(min, max, height, 44, 2);
    expect(ticks.length).toBeGreaterThan(2);
    const pxPerUnit = height / (max - min);
    for (let i = 1; i < ticks.length; i++) {
      expect(ticks[i]).toBeGreaterThan(ticks[i - 1]);
      expect((ticks[i] - ticks[i - 1]) * pxPerUnit).toBeGreaterThanOrEqual(44 - 1e-6);
    }
    expect(ticks[0]).toBeGreaterThanOrEqual(min);
    expect(ticks[ticks.length - 1]).toBeLessThanOrEqual(max);
    for (const t of ticks) expect(Number(t.toFixed(2))).toBe(t);
  });

  it('handles very large and very small prices without float noise', () => {
    const btc = priceTicks(98_200, 104_900, 500, 44, 2);
    expect(btc).toContain(100_000);
    expect(btc.every((t) => t % 500 === 0)).toBe(true);

    const fx = priceTicks(1.08012, 1.08093, 400, 44, 5);
    expect(fx.length).toBeGreaterThan(2);
    for (const t of fx) expect(String(t).length).toBeLessThanOrEqual(7);
    expect(fx[1] - fx[0]).toBeCloseTo(0.0001, 8);
  });

  it('does not repeat labels when the range is narrower than the precision', () => {
    const ticks = priceTicks(100.001, 100.019, 600, 44, 2);
    const labels = ticks.map((t) => t.toFixed(2));
    expect(new Set(labels).size).toBe(labels.length);
  });

  it('returns nothing for degenerate input', () => {
    expect(priceTicks(5, 5, 400)).toEqual([]);
    expect(priceTicks(5, 4, 400)).toEqual([]);
    expect(priceTicks(1, 2, 0)).toEqual([]);
    expect(priceTicks(NaN, 2, 100)).toEqual([]);
    expect(priceTicks(0, Infinity, 100)).toEqual([]);
  });

  it('always returns at least a coarse tick for a short pane', () => {
    expect(priceTicks(0, 100, 30).length).toBeGreaterThan(0);
  });

  it('uses the densest nice step the spacing allows, so a short oscillator pane gets a middle tick', () => {
    // A 0..100 pane with 6% padding, 72 px tall, ticks at least 30 px apart: 50 fits (31.7 px).
    const min = -6.82;
    const max = 106.82;
    expect(priceTicks(min, max, 72, 30, 2)).toEqual([0, 50, 100]);
    expect(priceTicks(min, max, 82, 30, 2)).toEqual([0, 50, 100]);
    // Too short for 50s: back to the coarse step.
    expect(priceTicks(min, max, 60, 30, 2)).toEqual([0, 100]);
    // Never denser than the minimum spacing, whatever the height.
    for (let height = 20; height <= 900; height += 7) {
      const ticks = priceTicks(min, max, height, 30, 2);
      for (let i = 1; i < ticks.length; i++) {
        expect(((ticks[i] - ticks[i - 1]) / (max - min)) * height).toBeGreaterThanOrEqual(30 - 1e-9);
      }
    }
  });
});

describe('timeWeight (UTC calendar: daily / weekly bars)', () => {
  const utc = (y: number, m: number, d: number): number => Date.UTC(y, m, d);

  it('ranks year > month > week > day', () => {
    expect(timeWeight(utc(2026, 0, 2), utc(2025, 11, 31), true)).toBe(TIME_WEIGHT.year2);
    expect(timeWeight(utc(2027, 0, 4), utc(2026, 11, 31), true)).toBe(TIME_WEIGHT.year);
    expect(timeWeight(utc(2030, 0, 2), utc(2029, 11, 31), true)).toBe(TIME_WEIGHT.year10);
    // Year sub-levels are nested (10 > 2 > 1): a multiple of five that is odd is an ordinary year.
    expect(timeWeight(utc(2025, 0, 2), utc(2024, 11, 31), true)).toBe(TIME_WEIGHT.year);
    expect(timeWeight(utc(2026, 1, 2), utc(2026, 0, 30), true)).toBe(TIME_WEIGHT.month);
    expect(timeWeight(utc(2026, 3, 1), utc(2026, 2, 31), true)).toBe(TIME_WEIGHT.quarter);
    // Mon 12 Jan 2026 after Fri 9 Jan: a new week. Tue 13 after Mon 12: just a day.
    expect(timeWeight(utc(2026, 0, 12), utc(2026, 0, 9), true)).toBe(TIME_WEIGHT.week);
    expect(timeWeight(utc(2026, 0, 13), utc(2026, 0, 12), true)).toBe(TIME_WEIGHT.day);
    expect(TIME_WEIGHT.year).toBeGreaterThan(TIME_WEIGHT.quarter);
    expect(TIME_WEIGHT.month).toBeGreaterThan(TIME_WEIGHT.week);
    expect(TIME_WEIGHT.day).toBeGreaterThan(TIME_WEIGHT.hour12);
    expect(TIME_WEIGHT.hour).toBeGreaterThan(TIME_WEIGHT.minute30);
  });

  it('weighs the first bar by the boundary it sits on', () => {
    expect(timeWeight(utc(2026, 0, 1), null, true)).toBe(TIME_WEIGHT.year2);
    expect(timeWeight(utc(2026, 5, 1), null, true)).toBe(TIME_WEIGHT.month);
  });

  it('ranks intraday boundaries hour12 > hour6 > hour3 > hour > 30m > 15m > 5m > 1m', () => {
    const t = (h: number, m: number): number => Date.UTC(2026, 5, 10, h, m);
    expect(timeWeight(t(12, 0), t(11, 59), true)).toBe(TIME_WEIGHT.hour12);
    expect(timeWeight(t(18, 0), t(17, 59), true)).toBe(TIME_WEIGHT.hour6);
    expect(timeWeight(t(15, 0), t(14, 59), true)).toBe(TIME_WEIGHT.hour3);
    expect(timeWeight(t(16, 0), t(15, 59), true)).toBe(TIME_WEIGHT.hour);
    expect(timeWeight(t(16, 30), t(16, 29), true)).toBe(TIME_WEIGHT.minute30);
    expect(timeWeight(t(16, 45), t(16, 44), true)).toBe(TIME_WEIGHT.minute15);
    expect(timeWeight(t(16, 50), t(16, 49), true)).toBe(TIME_WEIGHT.minute5);
    expect(timeWeight(t(16, 51), t(16, 50), true)).toBe(TIME_WEIGHT.minute);
    // A 4h bar opening at 18:30 starts a new hour without being aligned to it.
    expect(timeWeight(t(18, 30), t(14, 30), true)).toBe(TIME_WEIGHT.hour);
  });

  it('uses the local calendar for intraday bars', () => {
    const localMidnight = new Date(2026, 5, 10, 0, 0).getTime();
    expect(timeWeight(localMidnight, localMidnight - 60_000, false)).toBeGreaterThanOrEqual(TIME_WEIGHT.day);
    const localNoon = new Date(2026, 5, 10, 12, 0).getTime();
    expect(timeWeight(localNoon, localNoon - 60_000, false)).toBe(TIME_WEIGHT.hour12);
  });
});

describe('computeTimeWeights / formatTimeTick', () => {
  it('fills weights for a daily series and extends after an append', () => {
    const start = Date.UTC(2025, 11, 29);
    const candles = bars(Array.from({ length: 6 }, (_, i) => start + i * DAY));
    const weights: number[] = [];
    computeTimeWeights(candles, true, weights);
    expect(weights).toHaveLength(6);
    // 29 Dec is a Monday; 1 Jan 2026 starts a year.
    expect(weights[3]).toBe(TIME_WEIGHT.year2);
    expect(weights[1]).toBe(TIME_WEIGHT.day);

    candles.push(...bars([start + 7 * DAY]));
    computeTimeWeights(candles, true, weights, 6);
    expect(weights).toHaveLength(7);
    expect(weights[6]).toBe(TIME_WEIGHT.week);
    expect(weights[3]).toBe(TIME_WEIGHT.year2);
  });

  it('labels ticks by what they start', () => {
    const t = Date.UTC(2026, 11, 10, 15, 30);
    expect(formatTimeTick(t, TIME_WEIGHT.year, true)).toBe('2026');
    expect(formatTimeTick(t, TIME_WEIGHT.year10, true)).toBe('2026');
    expect(formatTimeTick(t, TIME_WEIGHT.month, true)).toBe('Dec');
    expect(formatTimeTick(t, TIME_WEIGHT.quarter, true)).toBe('Dec');
    expect(formatTimeTick(t, TIME_WEIGHT.day, true)).toBe('10');
    expect(formatTimeTick(t, TIME_WEIGHT.week, true)).toBe('10');
    expect(formatTimeTick(t, TIME_WEIGHT.hour, true)).toBe('15:30');
    expect(formatTimeTick(Date.UTC(2026, 0, 5, 9, 5), TIME_WEIGHT.minute5, true)).toBe('09:05');
    const local = new Date(2026, 11, 10, 7, 4).getTime();
    expect(formatTimeTick(local, TIME_WEIGHT.minute, false)).toBe('07:04');
    expect(isMajorTimeWeight(TIME_WEIGHT.month)).toBe(true);
    expect(isMajorTimeWeight(TIME_WEIGHT.week)).toBe(false);
  });
});

describe('selectTimeTicks', () => {
  function dailyWeights(count: number): number[] {
    const start = Date.UTC(2025, 9, 1);
    const candles = bars(Array.from({ length: count }, (_, i) => start + i * DAY));
    const weights: number[] = [];
    computeTimeWeights(candles, true, weights);
    return weights;
  }

  it('keeps labels at least the minimum distance apart', () => {
    const weights = dailyWeights(400);
    for (const spacing of [1, 2.5, 8, 23, 80]) {
      const picked = selectTimeTicks(weights, 0, 399, spacing, 70);
      expect(picked.length).toBeGreaterThan(0);
      for (let i = 1; i < picked.length; i++) {
        expect(picked[i]).toBeGreaterThan(picked[i - 1]);
        expect((picked[i] - picked[i - 1]) * spacing).toBeGreaterThanOrEqual(70 - 1e-9);
      }
    }
  });

  it('prefers heavier boundaries: the year start survives any zoom level', () => {
    const weights = dailyWeights(400);
    const yearStart = weights.findIndex((w) => w >= TIME_WEIGHT.year);
    expect(yearStart).toBeGreaterThan(0);
    for (const spacing of [0.5, 2, 8, 30]) {
      expect(selectTimeTicks(weights, 0, 399, spacing, 70)).toContain(yearStart);
    }
    // Zoomed far out only month/year boundaries remain.
    const far = selectTimeTicks(weights, 0, 399, 1, 70);
    expect(far.every((i) => weights[i] >= TIME_WEIGHT.month)).toBe(true);
  });

  it('labels every bar when there is room', () => {
    const weights = dailyWeights(10);
    expect(selectTimeTicks(weights, 0, 9, 80, 70)).toEqual([0, 1, 2, 3, 4, 5, 6, 7, 8, 9]);
  });

  it('fills gaps between heavy marks with lighter ones', () => {
    const weights = dailyWeights(120);
    const picked = selectTimeTicks(weights, 0, 119, 12, 70);
    expect(picked.some((i) => weights[i] < TIME_WEIGHT.month)).toBe(true);
    expect(picked.some((i) => weights[i] >= TIME_WEIGHT.month)).toBe(true);
  });

  function labels(candles: Candle[], weights: number[], width: number): string[] {
    const spacing = width / candles.length;
    return selectTimeTicks(weights, 0, candles.length - 1, spacing, 70).map((i) => formatTimeTick(candles[i].time, weights[i], true));
  }

  it('spaces year labels evenly on a long weekly history instead of mixing in months', () => {
    const WEEK = 7 * DAY;
    const times: number[] = [];
    for (let t = Date.UTC(2015, 5, 1); t < Date.UTC(2026, 11, 11); t += WEEK) times.push(t);
    const candles = bars(times);
    const weights: number[] = [];
    computeTimeWeights(candles, true, weights);
    // About 11.5 years across typical plot widths: every second year, nothing in between.
    for (const width of [440, 564, 744]) {
      expect(labels(candles, weights, width)).toEqual(['2016', '2018', '2020', '2022', '2024', '2026']);
    }
    expect(labels(candles, weights, 264)).toEqual(['2016', '2020', '2024']);
    // With room for every year, months may appear, but only next to years (never day numbers).
    const wide = labels(candles, weights, 1500);
    for (let year = 2016; year <= 2026; year++) expect(wide).toContain(String(year));
    expect(wide.every((text) => /^(20\d\d|[A-Z][a-z]{2})$/.test(text))).toBe(true);
  });

  it('never fills the end of a zoomed-out daily axis with a bare day number', () => {
    const times: number[] = [];
    for (let t = Date.UTC(2007, 0, 1); t < Date.UTC(2026, 11, 11); t += DAY) {
      const weekday = new Date(t).getUTCDay();
      if (weekday !== 0 && weekday !== 6) times.push(t);
    }
    const candles = bars(times);
    const weights: number[] = [];
    computeTimeWeights(candles, true, weights);
    for (const width of [264, 564, 744, 1100, 1500, 2400]) {
      const texts = labels(candles, weights, width);
      expect(texts.length).toBeGreaterThan(2);
      // Twenty years in view: a year is under 70 px up to ~1,400 px, so years only; wider than
      // that a month name may sit in a hole, but a month is never wide enough for day numbers.
      const allowed = width < 1400 ? /^20\d\d$/ : /^(20\d\d|[A-Z][a-z]{2})$/;
      expect(texts.filter((text) => !allowed.test(text))).toEqual([]);
    }
  });

  it('labels a smaller unit only while the unit above it is wide enough', () => {
    // 1-minute bars over three days of a 390-bar session.
    const times: number[] = [];
    for (let day = 0; day < 3; day++) {
      for (let i = 0; i < 390; i++) times.push(Date.UTC(2026, 5, 8 + day, 13, 30) + i * 60_000);
    }
    const weights: number[] = [];
    computeTimeWeights(bars(times), true, weights);
    const levels = (spacing: number): Set<number> => new Set(selectTimeTicks(weights, 0, times.length - 1, spacing, 70).map((i) => weights[i]));
    // 0.5 px per bar: an hour is 30 px, so minutes are not labelled even where a hole would fit one.
    expect(Math.min(...levels(0.5))).toBeGreaterThanOrEqual(TIME_WEIGHT.hour);
    // 0.1 px per bar: a day is 39 px, so only day boundaries are labelled.
    expect(Math.min(...levels(0.1))).toBeGreaterThanOrEqual(TIME_WEIGHT.day);
    // 8 px per bar: hours are 480 px wide and minute marks fill them.
    expect(Math.min(...levels(8))).toBeLessThan(TIME_WEIGHT.hour);
    // A window inside a single hour has no hour boundary to measure: minutes are labelled.
    expect(selectTimeTicks(weights, 35, 85, 8, 70).length).toBeGreaterThan(2);
  });

  it('clamps the window and tolerates empty input', () => {
    const weights = dailyWeights(20);
    expect(selectTimeTicks(weights, -50, 500, 80, 70).length).toBe(20);
    expect(selectTimeTicks(weights, 10, 5, 8, 70)).toEqual([]);
    expect(selectTimeTicks([], 0, 10, 8, 70)).toEqual([]);
    expect(selectTimeTicks(weights, 0, 19, 0, 70)).toEqual([]);
  });

  it('is stable while panning when anchored with tickScanStart', () => {
    const weights = dailyWeights(400);
    const spacing = 6;
    const windowBars = 120;
    const margin = Math.ceil(70 / spacing);
    const seen = new Map<number, boolean>();
    for (let first = 150; first < 200; first++) {
      const last = first + windowBars;
      const from = tickScanStart(weights, first - margin, last, windowBars * 2 + margin);
      const picked = new Set(selectTimeTicks(weights, from, last + margin, spacing, 70));
      // Every bar that stays well inside the window must keep its labelled / unlabelled state.
      for (let i = 200; i <= 260; i++) {
        const labelled = picked.has(i);
        if (seen.has(i)) expect(labelled).toBe(seen.get(i));
        else seen.set(i, labelled);
      }
    }
  });
});

describe('tickScanStart', () => {
  it('walks left to a bar at least as heavy as the heaviest visible one', () => {
    const weights = [30, 30, 50, 30, 30, 40, 30, 30, 30, 30];
    // Heaviest in [6, 9] is 30, and bar 6 itself qualifies.
    expect(tickScanStart(weights, 6, 9, 100)).toBe(6);
    // Heaviest in [4, 9] is 40 (bar 5); nearest bar <= 4 that heavy is the 50 at index 2.
    expect(tickScanStart(weights, 4, 9, 100)).toBe(2);
    // Bounded walk.
    expect(tickScanStart(weights, 4, 9, 1)).toBe(3);
    expect(tickScanStart(weights, -3, 2, 10)).toBe(0);
    expect(tickScanStart([], 0, 5, 10)).toBe(0);
  });
});
