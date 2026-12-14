import { computeIndicator } from './index';
import { expectSeries, fromCloses, instanceOf, plotValues, randomWalk, warmUp } from './testUtils';

describe('MACD', () => {
  it('matches hand-computed values', () => {
    // closes 1 2 3 5 8 13; fast 2 (alpha 2/3), slow 3 (alpha 1/2), signal 2 (alpha 2/3)
    //
    // fast EMA: i=1 seed (1+2)/2 = 3/2
    //           i=2 3/2 + 2/3*(3 - 3/2)      = 5/2
    //           i=3 5/2 + 2/3*(5 - 5/2)      = 25/6
    //           i=4 25/6 + 2/3*(8 - 25/6)    = 121/18
    //           i=5 121/18 + 2/3*(13-121/18) = 589/54
    // slow EMA: i=2 seed (1+2+3)/3 = 2
    //           i=3 2 + 1/2*(5 - 2)          = 7/2
    //           i=4 7/2 + 1/2*(8 - 7/2)      = 23/4
    //           i=5 23/4 + 1/2*(13 - 23/4)   = 75/8
    // MACD = fast - slow (defined from i = slow-1 = 2):
    //           i=2 5/2 - 2 = 1/2 ; i=3 25/6 - 7/2 = 2/3 ; i=4 121/18 - 23/4 = 35/36 ; i=5 589/54 - 75/8 = 331/216
    // signal = EMA(MACD, 2), seeded with the SMA of the first two MACD values (i = 3):
    //           i=3 (1/2 + 2/3)/2                 = 7/12
    //           i=4 7/12 + 2/3*(35/36 - 7/12)     = 91/108
    //           i=5 91/108 + 2/3*(331/216-91/108) = 211/162
    // histogram = MACD - signal:
    //           i=3 2/3 - 7/12 = 1/12 ; i=4 35/36 - 91/108 = 7/54 ; i=5 331/216 - 211/162 = 149/648
    const result = computeIndicator(instanceOf('macd', { fast: 2, slow: 3, signal: 2 }), fromCloses([1, 2, 3, 5, 8, 13]));
    expectSeries(plotValues(result, 'macd'), [null, null, 1 / 2, 2 / 3, 35 / 36, 331 / 216]);
    expectSeries(plotValues(result, 'signal'), [null, null, null, 7 / 12, 91 / 108, 211 / 162]);
    expectSeries(plotValues(result, 'hist'), [null, null, null, 1 / 12, 7 / 54, 149 / 648]);
  });

  it('declares plots, a sign-coloured histogram and a zero guide', () => {
    const result = computeIndicator(instanceOf('macd'), randomWalk(120, 3));
    expect(result.plots.map((p) => [p.key, p.style, p.colorSlot])).toEqual([
      ['macd', 'line', 0],
      ['signal', 'line', 1],
      ['hist', 'histogram', 0],
    ]);
    expect(result.plots[2].signColored).toBe(true);
    expect(result.guides).toEqual([{ value: 0 }]);
    expect(result.fixedRange).toBeUndefined();
  });

  it('has slow - 1 warm-up nulls on the line and slow + signal - 2 on signal and histogram', () => {
    const result = computeIndicator(instanceOf('macd'), randomWalk(120, 3));
    expect(warmUp(plotValues(result, 'macd'))).toBe(25);
    expect(warmUp(plotValues(result, 'signal'))).toBe(33);
    expect(warmUp(plotValues(result, 'hist'))).toBe(33);
  });

  it('histogram always equals macd - signal', () => {
    for (const seed of [1, 2, 3]) {
      const result = computeIndicator(instanceOf('macd'), randomWalk(1000, seed));
      const macd = plotValues(result, 'macd');
      const signal = plotValues(result, 'signal');
      const hist = plotValues(result, 'hist');
      for (let i = 0; i < 1000; i++) {
        if (signal[i] === null) expect(hist[i]).toBeNull();
        else expect(hist[i] as number).toBeCloseTo((macd[i] as number) - (signal[i] as number), 12);
      }
    }
  });

  it('is zero on a flat series', () => {
    const result = computeIndicator(instanceOf('macd'), fromCloses(Array(80).fill(64)));
    for (const key of ['macd', 'signal', 'hist']) {
      for (const v of plotValues(result, key).slice(34)) expect(v as number).toBeCloseTo(0, 9);
    }
  });

  it('treats reversed fast/slow periods as swapped', () => {
    const candles = randomWalk(200, 4);
    const swapped = computeIndicator(instanceOf('macd', { fast: 26, slow: 12, signal: 9 }), candles);
    const normal = computeIndicator(instanceOf('macd', { fast: 12, slow: 26, signal: 9 }), candles);
    expect(swapped).toEqual(normal);
  });

  it('returns only nulls when the series is too short', () => {
    const result = computeIndicator(instanceOf('macd'), randomWalk(20, 4));
    for (const plot of result.plots) {
      expect(plot.values).toHaveLength(20);
      expect(plot.values.every((v) => v === null)).toBe(true);
    }
  });
});
