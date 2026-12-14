import type { Candle } from '../types';
import { computeIndicator, medianBarSpacing, vwapAnchorForSpacing } from './index';
import { DAY, HOUR, bar, expectSeries, instanceOf, plotValues, randomWalk } from './testUtils';

const vwap = (candles: readonly Candle[]) => plotValues(computeIndicator(instanceOf('vwap'), candles), 'vwap');

describe('VWAP', () => {
  it('accumulates typical price x volume and resets at each UTC day for intraday bars', () => {
    // Hourly bars; typical price tp = (high + low + close) / 3.
    // 2026-03-02 22:00  h11 l9  c10 -> tp 10, vol 100: pv = 1000,        v = 100 -> 1000/100 = 10
    // 2026-03-02 23:00  h13 l11 c12 -> tp 12, vol 300: pv = 1000 + 3600, v = 400 -> 4600/400 = 11.5
    // --- new UTC day: accumulation restarts ---
    // 2026-03-03 00:00  h21 l19 c20 -> tp 20, vol  50: pv = 1000,        v =  50 -> 20
    // 2026-03-03 01:00  h27 l25 c26 -> tp 26, vol 150: pv = 1000 + 3900, v = 200 -> 4900/200 = 24.5
    const t = Date.UTC(2026, 2, 2, 22);
    const candles = [
      bar(t, 11, 9, 10, 100),
      bar(t + HOUR, 13, 11, 12, 300),
      bar(t + 2 * HOUR, 21, 19, 20, 50),
      bar(t + 3 * HOUR, 27, 25, 26, 150),
    ];
    expectSeries(vwap(candles), [10, 11.5, 20, 24.5]);
  });

  it('uses the typical price, not the close', () => {
    // h12 l6 c9 -> tp (12+6+9)/3 = 9 ; h30 l12 c18 -> tp 20 ; equal volume -> (9 + 20)/2 = 14.5
    const t = Date.UTC(2026, 2, 2, 10);
    expectSeries(vwap([bar(t, 12, 6, 9, 10), bar(t + HOUR, 30, 12, 18, 10)]), [9, 14.5]);
  });

  it('resets at each UTC month for daily bars', () => {
    // Daily bars, flat candles so tp = close.
    // Jan 29: 10 x 100              -> 10
    // Jan 30: 20 x 100 -> (1000+2000)/200 = 15
    // Feb  2: 40 x 100 (new month)  -> 40
    // Feb  3: 50 x 300 -> (4000+15000)/400 = 47.5
    const days = [Date.UTC(2026, 0, 29), Date.UTC(2026, 0, 30), Date.UTC(2026, 1, 2), Date.UTC(2026, 1, 3)];
    const candles = [bar(days[0], 10, 10, 10, 100), bar(days[1], 20, 20, 20, 100), bar(days[2], 40, 40, 40, 100), bar(days[3], 50, 50, 50, 300)];
    expectSeries(vwap(candles), [10, 15, 40, 47.5]);
  });

  it('does not reset daily bars on a plain day change inside a month', () => {
    const start = Date.UTC(2026, 4, 4);
    const candles = [10, 20, 30, 40].map((p, i) => bar(start + i * DAY, p, p, p, 100));
    // running means: 10, 15, 20, 25
    expectSeries(vwap(candles), [10, 15, 20, 25]);
  });

  it('resets at each UTC year for weekly bars', () => {
    // Weekly bars (Mondays), flat candles, volume 100 each.
    // 2026-12-14: 10 -> 10 ; 2026-12-21: 20 -> 15 ; 2026-12-28: 30 -> 20 (still 2026, month changes are ignored)
    // 2027-01-04: 60 -> 60 (new year) ; 2027-01-11: 80 -> 70
    const start = Date.UTC(2026, 11, 14);
    const candles = [10, 20, 30, 60, 80].map((p, i) => bar(start + i * 7 * DAY, p, p, p, 100));
    expectSeries(vwap(candles), [10, 15, 20, 60, 70]);
  });

  it('falls back to the equal-weighted typical price while cumulative volume is zero', () => {
    // volumes 0, 0, 100: the first two bars have no volume at all -> plain running mean 10, 15;
    // the third bar is the only one with volume -> pv/v = 40*100/100 = 40
    const t = Date.UTC(2026, 2, 2, 10);
    const candles = [bar(t, 10, 10, 10, 0), bar(t + HOUR, 20, 20, 20, 0), bar(t + 2 * HOUR, 40, 40, 40, 100)];
    expectSeries(vwap(candles), [10, 15, 40]);
  });

  it('never yields NaN for an instrument with no volume at all', () => {
    const candles = randomWalk(300, 5).map((c) => ({ ...c, volume: 0 }));
    const values = vwap(candles);
    expect(values).toHaveLength(300);
    for (const v of values) expect(Number.isFinite(v)).toBe(true);
  });

  it('treats negative or non-finite volume as zero', () => {
    const t = Date.UTC(2026, 2, 2, 10);
    const candles = [bar(t, 10, 10, 10, 100), bar(t + HOUR, 90, 90, 90, -500), bar(t + 2 * HOUR, 90, 90, 90, NaN)];
    expectSeries(vwap(candles), [10, 10, 10]);
  });

  it('stays within the low..high envelope of its anchor period and has no warm-up', () => {
    const candles = randomWalk(24 * 5, 8);
    const values = vwap(candles);
    let lo = Infinity;
    let hi = -Infinity;
    let day = -1;
    candles.forEach((c, i) => {
      const d = Math.floor(c.time / DAY);
      if (d !== day) {
        day = d;
        lo = Infinity;
        hi = -Infinity;
      }
      lo = Math.min(lo, c.low);
      hi = Math.max(hi, c.high);
      expect(values[i]).not.toBeNull();
      expect(values[i] as number).toBeGreaterThanOrEqual(lo - 1e-9);
      expect(values[i] as number).toBeLessThanOrEqual(hi + 1e-9);
    });
  });

  it('handles empty and single-bar input', () => {
    expect(vwap([])).toEqual([]);
    expectSeries(vwap([bar(Date.UTC(2026, 0, 1), 12, 6, 9, 0)]), [9]);
  });
});

describe('VWAP anchor inference', () => {
  it('takes the median gap so weekend and session breaks do not matter', () => {
    // 5 daily bars Mon-Fri then Mon: gaps 1,1,1,1,3 days -> median 1 day
    const mon = Date.UTC(2026, 2, 2);
    const times = [0, 1, 2, 3, 4, 7].map((d) => mon + d * DAY);
    expect(medianBarSpacing(times.map((t) => bar(t, 1, 1, 1)))).toBe(DAY);
    expect(medianBarSpacing([])).toBe(0);
    expect(medianBarSpacing([bar(mon, 1, 1, 1)])).toBe(0);
  });

  it('samples long series without losing the answer', () => {
    expect(medianBarSpacing(randomWalk(5000, 1, 300_000))).toBe(300_000);
  });

  it('maps spacing to day / month / year anchors', () => {
    expect(vwapAnchorForSpacing(0)).toBe('day');
    expect(vwapAnchorForSpacing(60_000)).toBe('day');
    expect(vwapAnchorForSpacing(4 * HOUR)).toBe('day');
    expect(vwapAnchorForSpacing(DAY)).toBe('month');
    expect(vwapAnchorForSpacing(7 * DAY)).toBe('year');
    expect(vwapAnchorForSpacing(NaN)).toBe('day');
  });
});
