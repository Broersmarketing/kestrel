import { computeIndicator } from './index';
import { expectSeries, fromCloses, instanceOf, plotValues, randomWalk, warmUp } from './testUtils';

const rsi = (closes: readonly number[], period: number) =>
  plotValues(computeIndicator(instanceOf('rsi', { period }), fromCloses(closes)), 'rsi');

describe('RSI', () => {
  it('matches hand-computed Wilder values', () => {
    // closes 10 11 10 12 12 9, period 3. Changes: +1, -1, +2, 0, -3.
    // i=3 (first value): avgGain = (1+0+2)/3 = 1, avgLoss = (0+1+0)/3 = 1/3
    //      RSI = 100 * 1 / (1 + 1/3) = 75            [= 100 - 100/(1 + RS), RS = 3]
    // i=4: change 0 -> avgGain = (1*2 + 0)/3 = 2/3, avgLoss = (1/3*2 + 0)/3 = 2/9
    //      RSI = 100 * (2/3) / (2/3 + 2/9) = 100 * (6/9)/(8/9) = 75
    // i=5: change -3 -> avgGain = (2/3*2 + 0)/3 = 4/9, avgLoss = (2/9*2 + 3)/3 = (31/9)/3 = 31/27
    //      RSI = 100 * (12/27) / (12/27 + 31/27) = 1200/43 = 27.906976...
    expectSeries(rsi([10, 11, 10, 12, 12, 9], 3), [null, null, null, 75, 75, 1200 / 43]);
  });

  it('is 100 after only gains and 0 after only losses', () => {
    expectSeries(rsi([1, 2, 3, 4, 5], 3), [null, null, null, 100, 100]);
    expectSeries(rsi([5, 4, 3, 2, 1], 3), [null, null, null, 0, 0]);
  });

  it('is 50 on a flat series', () => {
    const values = rsi(Array(40).fill(123.45), 14);
    expect(warmUp(values)).toBe(14);
    for (const v of values.slice(14)) expect(v).toBe(50);
  });

  it('has period warm-up nulls and declares pane metadata', () => {
    const result = computeIndicator(instanceOf('rsi'), randomWalk(100, 6));
    expect(warmUp(plotValues(result, 'rsi'))).toBe(14);
    expect(result.fixedRange).toEqual({ min: 0, max: 100 });
    expect(result.guides?.map((g) => g.value)).toEqual([70, 50, 30]);
    expect(result.precision).toBe(2);
  });

  it('always stays within 0..100', () => {
    for (const seed of [1, 2, 3, 4]) {
      for (const period of [1, 2, 14, 50]) {
        const values = plotValues(computeIndicator(instanceOf('rsi', { period }), randomWalk(800, seed)), 'rsi');
        for (const v of values.slice(period)) {
          expect(v as number).toBeGreaterThanOrEqual(0);
          expect(v as number).toBeLessThanOrEqual(100);
        }
      }
    }
  });

  it('needs period + 1 bars', () => {
    expectSeries(rsi([1, 2, 3], 3), [null, null, null]);
    expect(rsi([], 14)).toEqual([]);
  });
});
