import { computeIndicator } from './index';
import { expectSeries, fromCloses, instanceOf, plotValues, randomWalk, bar, T0, HOUR, warmUp } from './testUtils';

describe('SMA', () => {
  it('matches hand-computed values', () => {
    // closes 1 2 3 4 5, period 3
    // i=2: (1+2+3)/3 = 2    i=3: (2+3+4)/3 = 3    i=4: (3+4+5)/3 = 4
    const result = computeIndicator(instanceOf('sma', { period: 3 }), fromCloses([1, 2, 3, 4, 5]));
    expectSeries(plotValues(result, 'sma'), [null, null, 2, 3, 4]);
  });

  it('with period 1 reproduces the source', () => {
    const result = computeIndicator(instanceOf('sma', { period: 1 }), fromCloses([3, 1, 4]));
    expectSeries(plotValues(result, 'sma'), [3, 1, 4]);
  });

  it('reads the configured source', () => {
    // hl2 = (high+low)/2: bars (12,8) -> 10, (16,12) -> 14; period 2 -> (10+14)/2 = 12
    const candles = [bar(T0, 12, 8, 9), bar(T0 + HOUR, 16, 12, 13)];
    const result = computeIndicator(instanceOf('sma', { period: 2, source: 'hl2' }), candles);
    expectSeries(plotValues(result, 'sma'), [null, 12]);
  });

  it('of a constant series is that constant', () => {
    for (const constant of [0, 0.1, 1 / 3, 42, 98765.4321]) {
      const values = plotValues(computeIndicator(instanceOf('sma', { period: 7 }), fromCloses(Array(60).fill(constant))), 'sma');
      expect(warmUp(values)).toBe(6);
      for (const v of values.slice(6)) expect(v as number).toBeCloseTo(constant, 9);
    }
  });

  it('returns only nulls when the series is shorter than the period, and [] for no candles', () => {
    expectSeries(plotValues(computeIndicator(instanceOf('sma', { period: 5 }), fromCloses([1, 2, 3, 4])), 'sma'), [null, null, null, null]);
    expect(plotValues(computeIndicator(instanceOf('sma'), []), 'sma')).toEqual([]);
  });
});

describe('EMA', () => {
  it('is seeded with the SMA and then smoothed with 2 / (period + 1)', () => {
    // closes 2 4 6 8 12, period 3, alpha = 2/(3+1) = 0.5
    // i=2: seed = (2+4+6)/3 = 4
    // i=3: 4 + 0.5*(8-4)  = 6
    // i=4: 6 + 0.5*(12-6) = 9
    const result = computeIndicator(instanceOf('ema', { period: 3 }), fromCloses([2, 4, 6, 8, 12]));
    expectSeries(plotValues(result, 'ema'), [null, null, 4, 6, 9]);
  });

  it('of a constant series is that constant', () => {
    const values = plotValues(computeIndicator(instanceOf('ema', { period: 10 }), fromCloses(Array(50).fill(7.25))), 'ema');
    expect(warmUp(values)).toBe(9);
    for (const v of values.slice(9)) expect(v as number).toBeCloseTo(7.25, 9);
  });

  it('stays between the lowest and highest source value', () => {
    const candles = randomWalk(400, 7);
    const closes = candles.map((c) => c.close);
    const lo = Math.min(...closes);
    const hi = Math.max(...closes);
    for (const v of plotValues(computeIndicator(instanceOf('ema', { period: 21 }), candles), 'ema').slice(20)) {
      expect(v as number).toBeGreaterThanOrEqual(lo);
      expect(v as number).toBeLessThanOrEqual(hi);
    }
  });
});

describe('WMA', () => {
  it('uses linear weights with the newest bar heaviest', () => {
    // closes 10 11 13 16 20, period 3, weights 1 2 3, divisor 1+2+3 = 6
    // i=2: (10*1 + 11*2 + 13*3)/6 = (10+22+39)/6 =  71/6 = 11.833333...
    // i=3: (11*1 + 13*2 + 16*3)/6 = (11+26+48)/6 =  85/6 = 14.166666...
    // i=4: (13*1 + 16*2 + 20*3)/6 = (13+32+60)/6 = 105/6 = 17.5
    const result = computeIndicator(instanceOf('wma', { period: 3 }), fromCloses([10, 11, 13, 16, 20]));
    expectSeries(plotValues(result, 'wma'), [null, null, 71 / 6, 85 / 6, 17.5]);
  });

  it('matches a direct weighted sum on a long random series (no drift)', () => {
    const candles = randomWalk(2000, 3);
    const period = 9;
    const values = plotValues(computeIndicator(instanceOf('wma', { period }), candles), 'wma');
    for (const i of [8, 9, 500, 1999]) {
      let weighted = 0;
      for (let k = 0; k < period; k++) weighted += candles[i - period + 1 + k].close * (k + 1);
      expect(values[i] as number).toBeCloseTo(weighted / 45, 8);
    }
  });

  it('of a constant series is that constant', () => {
    const values = plotValues(computeIndicator(instanceOf('wma', { period: 5 }), fromCloses(Array(30).fill(12.5))), 'wma');
    for (const v of values.slice(4)) expect(v as number).toBeCloseTo(12.5, 9);
  });
});

describe('moving averages: shared contract', () => {
  it.each(['sma', 'ema', 'wma'] as const)('%s has one line plot and period - 1 warm-up nulls', (type) => {
    const candles = randomWalk(120, 11);
    const result = computeIndicator(instanceOf(type, { period: 20 }), candles);
    expect(result.plots).toHaveLength(1);
    expect(result.plots[0]).toMatchObject({ key: type, style: 'line', colorSlot: 0 });
    expect(result.plots[0].values).toHaveLength(120);
    expect(warmUp(result.plots[0].values)).toBe(19);
    expect(result.guides).toBeUndefined();
    expect(result.fixedRange).toBeUndefined();
  });
});
