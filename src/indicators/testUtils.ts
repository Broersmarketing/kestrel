/**
 * Fixtures and assertions shared by the indicator tests. Not part of the public API.
 */
import type { Candle } from '../types';
import type { IndicatorInstance, IndicatorParamValue, IndicatorResult, IndicatorType } from './types';

/** One hour in ms; the default bar spacing of the fixtures. */
export const HOUR = 3_600_000;
/** One day in ms. */
export const DAY = 86_400_000;
/** 2026-03-02 00:00 UTC, a Monday. */
export const T0 = Date.UTC(2026, 2, 2);

/** A candle with explicit high / low / close; open defaults to the close, volume to 100. */
export function bar(time: number, high: number, low: number, close: number, volume = 100, open = close): Candle {
  return { time, open, high, low, close, volume };
}

/** Hourly candles whose open, high, low and close all equal the given value (volume 100). */
export function fromCloses(closes: readonly number[], start = T0, step = HOUR): Candle[] {
  return closes.map((close, i) => bar(start + i * step, close, close, close));
}

/** Hourly candles from [high, low, close] triples (volume 100). */
export function fromHlc(rows: readonly (readonly [number, number, number])[], start = T0, step = HOUR): Candle[] {
  return rows.map(([high, low, close], i) => bar(start + i * step, high, low, close));
}

/** Small deterministic PRNG (mulberry32) returning values in [0, 1). */
export function prng(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** A deterministic random-walk series of `n` well-formed candles (low <= open, close <= high). */
export function randomWalk(n: number, seed = 1, step = HOUR, start = T0): Candle[] {
  const next = prng(seed);
  const out: Candle[] = [];
  let price = 100;
  for (let i = 0; i < n; i++) {
    const open = price;
    const close = Math.max(1, open + (next() - 0.5) * 2);
    const high = Math.max(open, close) + next() * 0.5;
    const low = Math.min(open, close) - next() * 0.5;
    out.push({ time: start + i * step, open, high, low, close, volume: Math.round(next() * 10_000) });
    price = close;
  }
  return out;
}

/** An instance literal for tests (fixed id and colours). */
export function instanceOf(type: IndicatorType, params: Record<string, IndicatorParamValue> = {}): IndicatorInstance {
  return { id: `test_${type}`, type, params, colors: ['#111111', '#222222', '#333333'], visible: true };
}

/** The values of the plot with the given key; fails the test if the plot is missing. */
export function plotValues(result: IndicatorResult, key: string): (number | null)[] {
  const plot = result.plots.find((p) => p.key === key);
  if (!plot) throw new Error(`plot "${key}" not found; have: ${result.plots.map((p) => p.key).join(', ')}`);
  return plot.values;
}

/** Asserts two series match: nulls in the same places, numbers equal to `digits` decimals. */
export function expectSeries(actual: readonly (number | null)[], expected: readonly (number | null)[], digits = 9): void {
  expect(actual).toHaveLength(expected.length);
  expected.forEach((want, i) => {
    const got = actual[i];
    if (want === null) {
      expect(got, `index ${i}`).toBeNull();
    } else {
      expect(got, `index ${i}`).not.toBeNull();
      expect(got as number, `index ${i}`).toBeCloseTo(want, digits);
    }
  });
}

/** Number of leading nulls in a series. */
export function warmUp(values: readonly (number | null)[]): number {
  let count = 0;
  while (count < values.length && values[count] === null) count++;
  return count;
}
