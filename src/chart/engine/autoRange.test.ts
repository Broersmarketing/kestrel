import type { ChartIndicator } from '../types';
import { FIXED_RANGE_PAD, PANE_PAD, PRICE_PAD, autoScaleIndicator, autoScalePrice } from './autoRange';
import { emptyExtent } from './extent';
import { PriceScale } from './priceScale';
import { VOLUME_ZONE_FRACTION } from './render/volume';
import { makeCandles } from './test-utils';

function scale(): PriceScale {
  const s = new PriceScale();
  s.setHeight(400);
  return s;
}

function overlay(values: (number | null)[]): ChartIndicator {
  return {
    instance: { id: 'o', type: 'sma', params: {}, colors: ['#fff'], visible: true },
    shortName: 'O',
    placement: 'overlay',
    result: { plots: [{ key: 'v', label: 'V', style: 'line', colorSlot: 0, values }] },
  };
}

describe('autoScalePrice', () => {
  const candles = makeCandles(100);
  const base = { candles, overlays: [], closeOnly: false, showVolume: false, minTick: 0.01 };

  it('fits the visible highs and lows with 8% padding', () => {
    const s = scale();
    autoScalePrice(s, { ...base, first: 20, last: 59 }, emptyExtent());
    const window = candles.slice(20, 60);
    const hi = Math.max(...window.map((c) => c.high));
    const lo = Math.min(...window.map((c) => c.low));
    expect(s.valueToY(hi)).toBeCloseTo(400 * PRICE_PAD);
    expect(s.valueToY(lo)).toBeCloseTo(400 * (1 - PRICE_PAD));
  });

  it('keeps candles above the volume zone when volume is shown', () => {
    const s = scale();
    autoScalePrice(s, { ...base, first: 0, last: 99, showVolume: true }, emptyExtent());
    const lo = Math.min(...candles.map((c) => c.low));
    expect(s.valueToY(lo)).toBeLessThanOrEqual(400 * (1 - VOLUME_ZONE_FRACTION) + 1e-9);
  });

  it('fits closes only for line charts', () => {
    const s = scale();
    autoScalePrice(s, { ...base, first: 0, last: 99, closeOnly: true }, emptyExtent());
    const hi = Math.max(...candles.map((c) => c.close));
    expect(s.valueToY(hi)).toBeCloseTo(400 * PRICE_PAD);
  });

  it('includes visible overlay values but not off-screen ones', () => {
    const values = candles.map((c, i) => (i === 50 ? c.high + 100 : i === 5 ? c.high + 1000 : null));
    const s = scale();
    autoScalePrice(s, { ...base, first: 40, last: 60, overlays: [overlay(values)] }, emptyExtent());
    expect(s.valueToY(candles[50].high + 100)).toBeCloseTo(400 * PRICE_PAD);
    expect(s.max).toBeLessThan(candles[5].high + 1000);
  });

  it('falls back to the nearest bar when none is visible, and leaves manual scales alone', () => {
    const s = scale();
    autoScalePrice(s, { ...base, first: 100, last: 99 }, emptyExtent());
    expect(s.min).toBeLessThan(candles[99].low);
    expect(s.max).toBeGreaterThan(candles[99].high);

    const manual = scale();
    manual.scaleBy(1);
    const before = { min: manual.min, max: manual.max };
    autoScalePrice(manual, { ...base, first: 0, last: 99 }, emptyExtent());
    expect({ min: manual.min, max: manual.max }).toEqual(before);

    const empty = scale();
    autoScalePrice(empty, { ...base, candles: [], first: 0, last: -1 }, emptyExtent());
    expect({ min: empty.min, max: empty.max }).toEqual({ min: 0, max: 1 });
  });
});

describe('autoScaleIndicator', () => {
  it('uses the fixed range with a little padding', () => {
    const s = scale();
    autoScaleIndicator(s, { plots: [], fixedRange: { min: 0, max: 100 } }, 10, 0, 9, emptyExtent());
    expect(s.valueToY(100)).toBeCloseTo(400 * FIXED_RANGE_PAD);
    expect(s.valueToY(0)).toBeCloseTo(400 * (1 - FIXED_RANGE_PAD));
  });

  it('fits visible values, always including zero for histograms', () => {
    const values = [5, 6, 7, 8, 9, 10];
    const line = scale();
    autoScaleIndicator(line, { plots: [{ key: 'a', label: 'A', style: 'line', colorSlot: 0, values }] }, 6, 2, 4, emptyExtent());
    expect(line.valueToY(9)).toBeCloseTo(400 * PANE_PAD);
    expect(line.valueToY(7)).toBeCloseTo(400 * (1 - PANE_PAD));

    const hist = scale();
    autoScaleIndicator(hist, { plots: [{ key: 'a', label: 'A', style: 'histogram', colorSlot: 0, values }] }, 6, 2, 4, emptyExtent());
    expect(hist.valueToY(0)).toBeCloseTo(400 * (1 - PANE_PAD));
  });

  it('keeps the previous range through a warm-up gap and respects manual mode', () => {
    const s = scale();
    autoScaleIndicator(s, { plots: [{ key: 'a', label: 'A', style: 'line', colorSlot: 0, values: [1, 2, 3] }] }, 3, 0, 2, emptyExtent());
    const before = { min: s.min, max: s.max };
    autoScaleIndicator(s, { plots: [{ key: 'a', label: 'A', style: 'line', colorSlot: 0, values: [null, null, null] }] }, 3, 0, 2, emptyExtent());
    expect({ min: s.min, max: s.max }).toEqual(before);
    s.scaleBy(2);
    const manual = { min: s.min, max: s.max };
    autoScaleIndicator(s, { plots: [], fixedRange: { min: 0, max: 100 } }, 3, 0, 2, emptyExtent());
    expect({ min: s.min, max: s.max }).toEqual(manual);
  });
});
