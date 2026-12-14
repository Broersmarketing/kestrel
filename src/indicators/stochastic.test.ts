import { computeIndicator } from './index';
import { expectSeries, fromCloses, fromHlc, instanceOf, plotValues, randomWalk, warmUp } from './testUtils';

describe('Stochastic', () => {
  it('matches hand-computed values', () => {
    // kPeriod 3, kSmooth 2, dPeriod 2.          high low close
    const candles = fromHlc([
      [10, 8, 9], //   i=0
      [12, 9, 11], //  i=1
      [13, 10, 10], // i=2  HH = 13, LL = 8  -> raw = 100*(10-8)/(13-8)  = 40
      [14, 11, 14], // i=3  HH = 14, LL = 9  -> raw = 100*(14-9)/(14-9)  = 100
      [12, 10, 11], // i=4  HH = 14, LL = 10 -> raw = 100*(11-10)/(14-10) = 25
      [11, 9, 9], //   i=5  HH = 14, LL = 9  -> raw = 100*(9-9)/(14-9)   = 0
    ]);
    // %K = SMA(raw, 2): i=3 (40+100)/2 = 70 ; i=4 (100+25)/2 = 62.5 ; i=5 (25+0)/2 = 12.5
    // %D = SMA(%K, 2):  i=4 (70+62.5)/2 = 66.25 ; i=5 (62.5+12.5)/2 = 37.5
    const result = computeIndicator(instanceOf('stoch', { kPeriod: 3, kSmooth: 2, dPeriod: 2 }), candles);
    expectSeries(plotValues(result, 'k'), [null, null, null, 70, 62.5, 12.5]);
    expectSeries(plotValues(result, 'd'), [null, null, null, null, 66.25, 37.5]);
  });

  it('with smoothing 1 exposes the raw %K', () => {
    const candles = fromHlc([
      [10, 8, 9],
      [12, 9, 11],
      [13, 10, 10], // raw 40 (see above)
      [14, 11, 14], // raw 100
    ]);
    const result = computeIndicator(instanceOf('stoch', { kPeriod: 3, kSmooth: 1, dPeriod: 1 }), candles);
    expectSeries(plotValues(result, 'k'), [null, null, 40, 100]);
    expectSeries(plotValues(result, 'd'), [null, null, 40, 100]);
  });

  it('reads 50 when the high-low range is zero', () => {
    const result = computeIndicator(instanceOf('stoch'), fromCloses(Array(40).fill(77)));
    const k = plotValues(result, 'k');
    const d = plotValues(result, 'd');
    expect(warmUp(k)).toBe(15);
    expect(warmUp(d)).toBe(17);
    for (const v of k.slice(15)) expect(v).toBe(50);
    for (const v of d.slice(17)) expect(v).toBe(50);
  });

  it('has kPeriod + kSmooth - 2 and kPeriod + kSmooth + dPeriod - 3 warm-up nulls', () => {
    const result = computeIndicator(instanceOf('stoch', { kPeriod: 10, kSmooth: 4, dPeriod: 5 }), randomWalk(100, 2));
    expect(warmUp(plotValues(result, 'k'))).toBe(12);
    expect(warmUp(plotValues(result, 'd'))).toBe(16);
  });

  it('declares pane metadata', () => {
    const result = computeIndicator(instanceOf('stoch'), randomWalk(100, 2));
    expect(result.plots.map((p) => [p.key, p.colorSlot])).toEqual([
      ['k', 0],
      ['d', 1],
    ]);
    expect(result.fixedRange).toEqual({ min: 0, max: 100 });
    expect(result.guides?.map((g) => g.value)).toEqual([80, 20]);
    expect(result.precision).toBe(2);
  });

  it('stays within 0..100 and matches a brute-force rolling high/low', () => {
    const candles = randomWalk(1200, 12);
    const period = 14;
    const result = computeIndicator(instanceOf('stoch', { kPeriod: period, kSmooth: 1, dPeriod: 3 }), candles);
    const k = plotValues(result, 'k');
    for (let i = period - 1; i < candles.length; i++) {
      let hh = -Infinity;
      let ll = Infinity;
      for (let j = i - period + 1; j <= i; j++) {
        hh = Math.max(hh, candles[j].high);
        ll = Math.min(ll, candles[j].low);
      }
      expect(k[i] as number).toBeCloseTo((100 * (candles[i].close - ll)) / (hh - ll), 9);
      expect(k[i] as number).toBeGreaterThanOrEqual(0);
      expect(k[i] as number).toBeLessThanOrEqual(100);
    }
    for (const v of plotValues(result, 'd').slice(period + 1)) {
      expect(v as number).toBeGreaterThanOrEqual(0);
      expect(v as number).toBeLessThanOrEqual(100);
    }
  });

  it('clamps a close that lies outside the bar range', () => {
    // malformed bar: close 20 above the window high 10 -> raw would be 500, clamped to 100
    const result = computeIndicator(instanceOf('stoch', { kPeriod: 1, kSmooth: 1, dPeriod: 1 }), fromHlc([[10, 8, 20]]));
    expectSeries(plotValues(result, 'k'), [100]);
  });
});
