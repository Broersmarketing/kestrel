import type { ChartIndicator } from '../types';
import { contrastRatio, luminance, parseColor, pickContrast } from './color';
import { buildCrosshairState, describeBar } from './crosshairState';
import {
  alignOffset,
  emptyExtent,
  includeCandles,
  includeValue,
  includeValues,
  isEmptyExtent,
  resetExtent,
  valueAt,
} from './extent';
import { normalizeWheel, wheelZoomFactor } from './input';
import { MIN_FLING_VELOCITY, VelocityTracker, kineticStep } from './kinetic';
import { alignFill, alignStroke, clamp, hairlineDevicePx } from './math';
import { bodyWidthDevicePx, wickDevicePx } from './render/candles';
import { makeCandles } from './test-utils';

describe('math helpers', () => {
  it('clamps, including NaN and inverted bounds', () => {
    expect(clamp(5, 0, 10)).toBe(5);
    expect(clamp(-1, 0, 10)).toBe(0);
    expect(clamp(11, 0, 10)).toBe(10);
    expect(clamp(NaN, 2, 10)).toBe(2);
    expect(clamp(5, 8, 3)).toBe(8);
  });

  it('snaps to device pixels', () => {
    expect(alignFill(10.3, 1)).toBe(10);
    expect(alignFill(10.3, 2)).toBe(10.5);
    expect(hairlineDevicePx(1)).toBe(1);
    expect(hairlineDevicePx(2)).toBe(2);
    expect(hairlineDevicePx(0.5)).toBe(1);
    expect(alignStroke(10.3, 1)).toBe(10.5);
    expect(alignStroke(10.3, 2)).toBe(10.5);
    expect(alignStroke(10.3, 3)).toBeCloseTo(10.1667, 3);
  });
});

describe('extent helpers', () => {
  it('accumulates candle highs and lows over a clamped window', () => {
    const candles = makeCandles(10);
    const e = emptyExtent();
    expect(isEmptyExtent(e)).toBe(true);
    includeCandles(e, candles, -5, 3, false);
    expect(e.max).toBe(Math.max(...candles.slice(0, 4).map((c) => c.high)));
    expect(e.min).toBe(Math.min(...candles.slice(0, 4).map((c) => c.low)));
    resetExtent(e);
    includeCandles(e, candles, 2, 99, true);
    expect(e.max).toBe(Math.max(...candles.slice(2).map((c) => c.close)));
    resetExtent(e);
    includeCandles(e, candles, 5, 4, false);
    expect(isEmptyExtent(e)).toBe(true);
  });

  it('ignores non-finite values', () => {
    const e = emptyExtent();
    includeValue(e, NaN);
    includeValue(e, Infinity);
    expect(isEmptyExtent(e)).toBe(true);
    includeValue(e, 3);
    expect(e).toEqual({ min: 3, max: 3 });
  });

  it('right-aligns indicator values that are shorter or longer than the candles', () => {
    expect(alignOffset(10, 10)).toBe(0);
    expect(alignOffset(10, 9)).toBe(1);
    const values = [null, 1, 2, 3];
    // 5 candles, 4 values: value j belongs to candle j + 1.
    expect(valueAt(values, 4, 5)).toBe(3);
    expect(valueAt(values, 2, 5)).toBe(1);
    expect(valueAt(values, 1, 5)).toBeNull();
    expect(valueAt(values, 0, 5)).toBeNull();
    // 3 candles, 4 values: the first value has no candle.
    expect(valueAt(values, 0, 3)).toBe(1);
    expect(valueAt(values, 2, 3)).toBe(3);
    expect(valueAt(values, 3, 3)).toBeNull();
    expect(valueAt([NaN], 0, 1)).toBeNull();

    const e = emptyExtent();
    includeValues(e, values, 5, 0, 3);
    expect(e).toEqual({ min: 1, max: 2 });
    resetExtent(e);
    includeValues(e, values, 5, -10, 100);
    expect(e).toEqual({ min: 1, max: 3 });
    resetExtent(e);
    includeValues(e, [], 5, 0, 4);
    expect(isEmptyExtent(e)).toBe(true);
  });
});

describe('colour helpers', () => {
  it('parses hex and rgb() forms', () => {
    expect(parseColor('#fff')).toEqual([255, 255, 255]);
    expect(parseColor('#4cc38a')).toEqual([76, 195, 138]);
    expect(parseColor('#4cc38a80')).toEqual([76, 195, 138]);
    expect(parseColor('rgb(76, 195, 138)')).toEqual([76, 195, 138]);
    expect(parseColor('rgba(240, 97, 109, 0.38)')).toEqual([240, 97, 109]);
    expect(parseColor('rgb(240 97 109 / 50%)')).toEqual([240, 97, 109]);
    expect(parseColor('hotpink')).toBeNull();
    expect(parseColor('#12')).toBeNull();
    expect(parseColor('#zzzzzz')).toBeNull();
    expect(parseColor('rgb(1, 2)')).toBeNull();
  });

  it('picks the more readable text colour', () => {
    expect(luminance([255, 255, 255])).toBeCloseTo(1);
    expect(luminance([0, 0, 0])).toBe(0);
    expect(contrastRatio(1, 0)).toBeCloseTo(21);
    expect(pickContrast('#4cc38a', '#0f1113', '#ebe8e2')).toBe('#0f1113');
    expect(pickContrast('#0c7d4c', '#fdfcfa', '#1c1b19')).toBe('#fdfcfa');
    expect(pickContrast('not-a-colour', '#000', '#fff')).toBe('#000');
  });
});

describe('kinetic scrolling', () => {
  it('estimates release velocity from recent samples', () => {
    const tracker = new VelocityTracker();
    for (let i = 0; i <= 5; i++) tracker.add(i * 16, i * 16);
    expect(tracker.velocity(80)).toBeCloseTo(1);
    // A finger that rested before lifting does not fling.
    expect(tracker.velocity(80 + 200)).toBe(0);
    tracker.reset();
    expect(tracker.velocity(0)).toBe(0);
    tracker.add(0, 0);
    tracker.add(50, 1);
    expect(Math.abs(1 / 50)).toBeLessThan(MIN_FLING_VELOCITY);
    expect(tracker.velocity(50)).toBe(0);
    tracker.reset();
    tracker.add(0, 0);
    tracker.add(10, 500);
    expect(tracker.velocity(10)).toBe(3);
  });

  it('decays to a stop and covers a finite distance', () => {
    let v = 1.5;
    let travelled = 0;
    let frames = 0;
    while (v !== 0 && frames < 1000) {
      const step = kineticStep(v, 16);
      travelled += step.dx;
      v = step.velocity;
      frames++;
    }
    expect(v).toBe(0);
    expect(frames).toBeLessThan(200);
    expect(travelled).toBeGreaterThan(100);
    expect(travelled).toBeLessThan(1.5 * 260 + 1);
    expect(kineticStep(1, 0)).toEqual({ dx: 0, velocity: 1 });
    expect(kineticStep(0, 16)).toEqual({ dx: 0, velocity: 0 });
  });
});

describe('wheel helpers', () => {
  it('normalises delta modes and shift-scroll', () => {
    expect(normalizeWheel({ deltaX: 0, deltaY: 100, deltaMode: 0 }, 400)).toEqual({ dx: 0, dy: 100 });
    expect(normalizeWheel({ deltaX: 0, deltaY: 3, deltaMode: 1 }, 400)).toEqual({ dx: 0, dy: 48 });
    expect(normalizeWheel({ deltaX: 0, deltaY: 1, deltaMode: 2 }, 400)).toEqual({ dx: 0, dy: 400 });
    expect(normalizeWheel({ deltaX: 0, deltaY: 100, deltaMode: 0, shiftKey: true }, 400)).toEqual({ dx: 100, dy: 0 });
    expect(normalizeWheel({ deltaX: NaN, deltaY: 5, deltaMode: 0 }, 400)).toEqual({ dx: 0, dy: 5 });
  });

  it('zooms in when scrolling up, more strongly for pinches, within limits', () => {
    expect(wheelZoomFactor(-100, false)).toBeGreaterThan(1);
    expect(wheelZoomFactor(100, false)).toBeLessThan(1);
    expect(wheelZoomFactor(-10, true)).toBeGreaterThan(wheelZoomFactor(-10, false));
    expect(wheelZoomFactor(-1e6, false)).toBe(2);
    expect(wheelZoomFactor(1e6, true)).toBe(0.5);
    expect(wheelZoomFactor(0, false)).toBe(1);
  });
});

describe('candle geometry', () => {
  it('keeps the wick centred in the body and leaves a gap between bars', () => {
    for (const dpr of [1, 1.5, 2, 3]) {
      const wick = wickDevicePx(dpr);
      for (const spacing of [1, 2, 3, 4.5, 8, 13.7, 40, 80]) {
        const body = bodyWidthDevicePx(spacing, dpr);
        expect(body).toBeGreaterThanOrEqual(wick);
        expect((body - wick) % 2).toBe(0);
        if (Math.floor(spacing * dpr) > wick) expect(body).toBeLessThan(spacing * dpr);
      }
    }
  });
});

describe('crosshair state', () => {
  const candles = makeCandles(5);
  const indicator = (id: string, values: (number | null)[][]): ChartIndicator => ({
    instance: { id, type: 'sma', params: {}, colors: ['#fff'], visible: true },
    shortName: id,
    placement: 'overlay',
    result: { plots: values.map((v, i) => ({ key: `p${i}`, label: `P${i}`, style: 'line', colorSlot: 0, values: v })) },
  });

  it('reports the bar, previous close, price and aligned indicator values', () => {
    const inds = [indicator('a', [[null, 1, 2, 3, 4]]), indicator('b', [[10, 20, 30, 40, 50], [5, 4, 3, 2]])];
    const state = buildCrosshairState(candles, 3, 101.5, inds);
    expect(state).not.toBeNull();
    expect(state?.index).toBe(3);
    expect(state?.candle).toBe(candles[3]);
    expect(state?.prevClose).toBe(candles[2].close);
    expect(state?.price).toBe(101.5);
    expect(state?.indicatorValues).toEqual([
      { id: 'a', values: [3] },
      { id: 'b', values: [40, 3] },
    ]);
  });

  it('has no previous close on the first bar and tolerates bad input', () => {
    const first = buildCrosshairState(candles, 0, null, []);
    expect(first?.prevClose).toBeNull();
    expect(first?.price).toBeNull();
    expect(buildCrosshairState(candles, 0, NaN, [])?.price).toBeNull();
    expect(buildCrosshairState(candles, 9, 1, [])).toBeNull();
    expect(buildCrosshairState([], 0, 1, [])).toBeNull();
  });

  it('describes a bar for screen readers', () => {
    const text = describeBar(
      { time: Date.UTC(2026, 11, 10), open: 231.2, high: 231.9, low: 230.85, close: 231.4, volume: 1_200_000 },
      '1D',
      2,
    );
    expect(text).toBe('Dec 10, 2026. Open 231.20, high 231.90, low 230.85, close 231.40, volume 1.20M');
    const fx = describeBar({ time: 0, open: 1.08, high: 1.081, low: 1.079, close: 1.0805, volume: 0 }, '1D', 5);
    expect(fx).toContain('Open 1.08000, high 1.08100, low 1.07900, close 1.08050, volume 0');
  });
});
