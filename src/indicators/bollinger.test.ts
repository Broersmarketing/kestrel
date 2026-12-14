import { computeIndicator } from './index';
import { expectSeries, fromCloses, instanceOf, plotValues, randomWalk, warmUp } from './testUtils';

describe('Bollinger Bands', () => {
  it('matches hand-computed integer values', () => {
    // closes 1 3 7, period 2, multiplier 2, POPULATION standard deviation
    // i=1: window 1,3 -> mean 2, deviations -1,+1 -> variance (1+1)/2 = 1  -> sd 1
    //      upper = 2 + 2*1 = 4, lower = 2 - 2*1 = 0
    // i=2: window 3,7 -> mean 5, deviations -2,+2 -> variance (4+4)/2 = 4  -> sd 2
    //      upper = 5 + 2*2 = 9, lower = 5 - 2*2 = 1
    const result = computeIndicator(instanceOf('bb', { period: 2, stdDev: 2 }), fromCloses([1, 3, 7]));
    expectSeries(plotValues(result, 'basis'), [null, 2, 5]);
    expectSeries(plotValues(result, 'upper'), [null, 4, 9]);
    expectSeries(plotValues(result, 'lower'), [null, 0, 1]);
  });

  it('matches hand-computed values across a sliding window', () => {
    // closes 2 4 4 6 8, period 4, multiplier 2
    // i=3: window 2,4,4,6 -> mean 4
    //      squared deviations 4+0+0+4 = 8 -> variance 8/4 = 2 -> sd = sqrt(2) = 1.414213562
    //      upper = 4 + 2.828427125 = 6.828427125, lower = 4 - 2.828427125 = 1.171572875
    // i=4: window 4,4,6,8 -> mean 5.5
    //      squared deviations 2.25+2.25+0.25+6.25 = 11 -> variance 2.75 -> sd = 1.658312395
    //      upper = 5.5 + 3.316624790 = 8.816624790, lower = 5.5 - 3.316624790 = 2.183375210
    const result = computeIndicator(instanceOf('bb', { period: 4, stdDev: 2 }), fromCloses([2, 4, 4, 6, 8]));
    expectSeries(plotValues(result, 'basis'), [null, null, null, 4, 5.5]);
    expectSeries(plotValues(result, 'upper'), [null, null, null, 6.828427125, 8.81662479], 8);
    expectSeries(plotValues(result, 'lower'), [null, null, null, 1.171572875, 2.18337521], 8);
  });

  it('scales the band width with the multiplier', () => {
    // same window 1,3 (mean 2, sd 1) with multiplier 0.5 -> 2.5 / 1.5
    const result = computeIndicator(instanceOf('bb', { period: 2, stdDev: 0.5 }), fromCloses([1, 3]));
    expectSeries(plotValues(result, 'upper'), [null, 2.5]);
    expectSeries(plotValues(result, 'lower'), [null, 1.5]);
  });

  it('declares plots, colour slots and the translucent fill', () => {
    const result = computeIndicator(instanceOf('bb'), randomWalk(60, 2));
    expect(result.plots.map((p) => [p.key, p.colorSlot, p.style])).toEqual([
      ['upper', 1, 'line'],
      ['basis', 0, 'line'],
      ['lower', 1, 'line'],
    ]);
    expect(result.fills).toHaveLength(1);
    const fill = result.fills?.[0];
    expect(fill).toMatchObject({ from: 'upper', to: 'lower', colorSlot: 1 });
    expect(fill?.opacity).toBeGreaterThan(0);
    expect(fill?.opacity).toBeLessThan(0.5);
    for (const plot of result.plots) expect(warmUp(plot.values)).toBe(19);
  });

  it('keeps upper >= basis >= lower, with the basis equal to the SMA', () => {
    for (const seed of [1, 2, 3]) {
      const candles = randomWalk(1500, seed);
      const bb = computeIndicator(instanceOf('bb', { period: 20, stdDev: 2 }), candles);
      const sma = plotValues(computeIndicator(instanceOf('sma', { period: 20 }), candles), 'sma');
      const upper = plotValues(bb, 'upper');
      const basis = plotValues(bb, 'basis');
      const lower = plotValues(bb, 'lower');
      expect(basis).toEqual(sma);
      for (let i = 19; i < candles.length; i++) {
        expect(upper[i] as number).toBeGreaterThanOrEqual(basis[i] as number);
        expect(basis[i] as number).toBeGreaterThanOrEqual(lower[i] as number);
      }
    }
  });

  it('agrees with a direct standard deviation deep into a long series (no drift)', () => {
    const candles = randomWalk(3000, 9);
    const period = 20;
    const upper = plotValues(computeIndicator(instanceOf('bb', { period, stdDev: 2 }), candles), 'upper');
    for (const i of [19, 20, 37, 1234, 2999]) {
      const window = candles.slice(i - period + 1, i + 1).map((c) => c.close);
      const mean = window.reduce((a, b) => a + b, 0) / period;
      const variance = window.reduce((a, b) => a + (b - mean) ** 2, 0) / period;
      expect(upper[i] as number).toBeCloseTo(mean + 2 * Math.sqrt(variance), 8);
    }
  });

  it('collapses to a single line on a flat series, also right after a volatile stretch', () => {
    const flat = computeIndicator(instanceOf('bb', { period: 5 }), fromCloses(Array(40).fill(0.1)));
    for (let i = 4; i < 40; i++) {
      expect(plotValues(flat, 'upper')[i] as number).toBeCloseTo(0.1, 12);
      expect(plotValues(flat, 'lower')[i] as number).toBeCloseTo(0.1, 12);
    }
    const closes = [...randomWalk(500, 4).map((c) => c.close), ...Array<number>(30).fill(250)];
    const mixed = computeIndicator(instanceOf('bb', { period: 5 }), fromCloses(closes));
    const last = closes.length - 1;
    expect(plotValues(mixed, 'upper')[last] as number).toBeCloseTo(250, 9);
    expect(plotValues(mixed, 'lower')[last] as number).toBeCloseTo(250, 9);
  });
});
