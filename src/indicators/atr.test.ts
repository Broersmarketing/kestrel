import { computeIndicator } from './index';
import { expectSeries, fromCloses, fromHlc, instanceOf, plotValues, randomWalk, warmUp } from './testUtils';

describe('ATR', () => {
  it('matches hand-computed Wilder values', () => {
    // period 3.                                  high low close
    const candles = fromHlc([
      [10, 8, 9], //   TR = 10-8 = 2 (no previous close)
      [12, 9, 11], //  TR = max(12-9, |12-9|, |9-9|)    = max(3, 3, 0) = 3
      [11, 10, 10], // TR = max(11-10, |11-11|, |10-11|) = max(1, 0, 1) = 1
      [15, 12, 14], // TR = max(15-12, |15-10|, |12-10|) = max(3, 5, 2) = 5   (gap up)
      [13, 9, 10], //  TR = max(13-9, |13-14|, |9-14|)   = max(4, 1, 5) = 5   (gap down)
    ]);
    // i=2: first ATR = (2+3+1)/3 = 2
    // i=3: (2*2 + 5)/3 = 3
    // i=4: (3*2 + 5)/3 = 11/3 = 3.666666...
    const result = computeIndicator(instanceOf('atr', { period: 3 }), candles);
    expectSeries(plotValues(result, 'atr'), [null, null, 2, 3, 11 / 3]);
  });

  it('with period 1 is the true range itself', () => {
    const candles = fromHlc([
      [10, 8, 9],
      [12, 9, 11],
      [15, 14, 14], // gap: max(1, |15-11|, |14-11|) = 4
    ]);
    expectSeries(plotValues(computeIndicator(instanceOf('atr', { period: 1 }), candles), 'atr'), [2, 3, 4]);
  });

  it('is 0 on a flat series and never negative', () => {
    const flat = plotValues(computeIndicator(instanceOf('atr'), fromCloses(Array(40).fill(5))), 'atr');
    expect(warmUp(flat)).toBe(13);
    for (const v of flat.slice(13)) expect(v).toBe(0);
    for (const v of plotValues(computeIndicator(instanceOf('atr'), randomWalk(600, 2)), 'atr').slice(13)) {
      expect(v as number).toBeGreaterThan(0);
    }
  });

  it('auto-scales in its own pane', () => {
    const result = computeIndicator(instanceOf('atr'), randomWalk(50, 2));
    expect(result.plots).toHaveLength(1);
    expect(result.fixedRange).toBeUndefined();
    expect(result.precision).toBeUndefined();
  });
});
