import { emaAlpha, meanStdDevInto, nanArray, rawStochasticInto, smaInto, smoothInto, toValues, trueRangeSeries, wmaInto } from './kernels';
import { sourceSeries, sourceValue, isPriceSource, PRICE_SOURCE_LABELS } from './source';
import { PRICE_SOURCES } from './types';
import { bar, fromHlc, T0 } from './testUtils';

describe('kernels', () => {
  it('toValues maps NaN and infinities to null and normalises negative zero', () => {
    const values = toValues(Float64Array.from([1.5, NaN, Infinity, -Infinity, -0]));
    expect(values).toEqual([1.5, null, null, null, 0]);
    expect(Object.is(values[4], 0)).toBe(true);
  });

  it('nanArray is all NaN', () => {
    expect(Array.from(nanArray(3)).every(Number.isNaN)).toBe(true);
    expect(nanArray(0)).toHaveLength(0);
  });

  it('kernels honour a start offset and report the first written index', () => {
    // src valid from index 2: values 4, 8, 6 ; SMA(2): i=3 (4+8)/2 = 6 ; i=4 (8+6)/2 = 7
    const src = Float64Array.from([NaN, NaN, 4, 8, 6]);
    const out = nanArray(5);
    expect(smaInto(src, 2, 2, out)).toBe(3);
    expect(toValues(out)).toEqual([null, null, null, 6, 7]);

    // EMA(2), alpha 2/3: seed i=3 = 6 ; i=4 = 6 + 2/3*(6-6) = 6
    const ema = nanArray(5);
    expect(smoothInto(src, 2, 2, emaAlpha(2), ema)).toBe(3);
    expect(toValues(ema)).toEqual([null, null, null, 6, 6]);

    // WMA(2), weights 1,2, divisor 3: i=3 (4+16)/3 = 20/3 ; i=4 (8+12)/3 = 20/3
    const wma = nanArray(5);
    expect(wmaInto(src, 2, 2, wma)).toBe(3);
    expect(wma[3]).toBeCloseTo(20 / 3, 12);
    expect(wma[4]).toBeCloseTo(20 / 3, 12);
  });

  it('kernels write nothing and return the length when the input is too short', () => {
    const src = Float64Array.from([1, 2]);
    const out = nanArray(2);
    const dev = nanArray(2);
    expect(smaInto(src, 0, 3, out)).toBe(2);
    expect(smoothInto(src, 0, 3, 0.5, out)).toBe(2);
    expect(wmaInto(src, 0, 3, out)).toBe(2);
    expect(meanStdDevInto(src, 0, 3, out, dev)).toBe(2);
    expect(smaInto(src, 2, 1, out)).toBe(2);
    expect(smaInto(src, 0, 0, out)).toBe(2);
    expect(rawStochasticInto([], 3, nanArray(0))).toBe(0);
    expect(Array.from(out).every(Number.isNaN)).toBe(true);
    expect(smaInto(new Float64Array(0), 0, 1, nanArray(0))).toBe(0);
  });

  it('meanStdDevInto gives the population standard deviation', () => {
    // window 2,4,4,4,5,5,7,9: mean 5, squared deviations 9+1+1+1+0+0+4+16 = 32, variance 4, sd 2
    const src = Float64Array.from([2, 4, 4, 4, 5, 5, 7, 9]);
    const mean = nanArray(8);
    const dev = nanArray(8);
    expect(meanStdDevInto(src, 0, 8, mean, dev)).toBe(7);
    expect(mean[7]).toBe(5);
    expect(dev[7]).toBe(2);
  });

  it('trueRangeSeries uses the previous close for gaps', () => {
    // bar0: 10-8 = 2 ; bar1 (prev close 9): max(21-20, |21-9|, |20-9|) = 12
    const tr = trueRangeSeries(fromHlc([[10, 8, 9], [21, 20, 20]]));
    expect(Array.from(tr)).toEqual([2, 12]);
    expect(trueRangeSeries([])).toHaveLength(0);
  });
});

describe('sourceValue', () => {
  const candle = bar(T0, 12, 6, 9, 100, 8); // open 8, high 12, low 6, close 9

  it('returns each source', () => {
    expect(sourceValue(candle, 'close')).toBe(9);
    expect(sourceValue(candle, 'open')).toBe(8);
    expect(sourceValue(candle, 'high')).toBe(12);
    expect(sourceValue(candle, 'low')).toBe(6);
    expect(sourceValue(candle, 'hl2')).toBe(9); //   (12+6)/2
    expect(sourceValue(candle, 'hlc3')).toBe(9); //  (12+6+9)/3
    expect(sourceValue(candle, 'ohlc4')).toBe(8.75); // (8+12+6+9)/4
  });

  it('falls back to the close for an unknown source', () => {
    expect(sourceValue(candle, 'median' as never)).toBe(9);
  });

  it('sourceSeries extracts one value per candle', () => {
    expect(Array.from(sourceSeries([candle, candle], 'ohlc4'))).toEqual([8.75, 8.75]);
    expect(sourceSeries([], 'close')).toHaveLength(0);
  });

  it('isPriceSource and labels cover every source', () => {
    for (const source of PRICE_SOURCES) {
      expect(isPriceSource(source)).toBe(true);
      expect(PRICE_SOURCE_LABELS[source].length).toBeGreaterThan(0);
    }
    expect(isPriceSource('CLOSE')).toBe(false);
    expect(isPriceSource(3)).toBe(false);
    expect(isPriceSource(undefined)).toBe(false);
  });
});
