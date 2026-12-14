/**
 * Extents of the visible data and index alignment for indicator values. Pure; iterates only the
 * requested index window.
 */
import type { Candle } from '../../types';

/** A running min/max. `min > max` means "nothing accumulated yet". */
export interface Extent {
  min: number;
  max: number;
}

/** A fresh, empty extent. */
export function emptyExtent(): Extent {
  return { min: Infinity, max: -Infinity };
}

/** Reset an extent to empty so the object can be reused across frames. */
export function resetExtent(e: Extent): void {
  e.min = Infinity;
  e.max = -Infinity;
}

/** True when nothing has been accumulated. */
export function isEmptyExtent(e: Extent): boolean {
  return !(e.min <= e.max);
}

/** Widen `e` to include `value` (ignored unless finite). */
export function includeValue(e: Extent, value: number): void {
  if (!Number.isFinite(value)) return;
  if (value < e.min) e.min = value;
  if (value > e.max) e.max = value;
}

/**
 * Widen `e` by candles[first..last] (inclusive, clamped to the array). Uses high/low, or only the
 * close when `closeOnly` (line and area charts). Non-finite values are skipped.
 */
export function includeCandles(e: Extent, candles: readonly Candle[], first: number, last: number, closeOnly: boolean): void {
  const a = Math.max(0, first);
  const b = Math.min(candles.length - 1, last);
  for (let i = a; i <= b; i++) {
    const c = candles[i];
    if (closeOnly) {
      includeValue(e, c.close);
    } else {
      includeValue(e, c.high);
      includeValue(e, c.low);
    }
  }
}

/**
 * Offset that right-aligns an indicator's value array with the candle array: the value for candle
 * `i` lives at `values[i - offset]`. Zero when the lengths match; non-zero only transiently while
 * a streamed bar or a history prepend is ahead of the recomputed indicators.
 */
export function alignOffset(candleCount: number, valueCount: number): number {
  return candleCount - valueCount;
}

/** The indicator value for candle `index`, or null when out of range, null, or not finite. */
export function valueAt(values: readonly (number | null)[], index: number, candleCount: number): number | null {
  const j = index - (candleCount - values.length);
  if (j < 0 || j >= values.length) return null;
  const v = values[j];
  return v != null && Number.isFinite(v) ? v : null;
}

/** Widen `e` by the indicator values for candles first..last (inclusive), skipping nulls. */
export function includeValues(
  e: Extent,
  values: readonly (number | null)[],
  candleCount: number,
  first: number,
  last: number,
): void {
  const offset = alignOffset(candleCount, values.length);
  const a = Math.max(0, first - offset);
  const b = Math.min(values.length - 1, last - offset);
  for (let j = a; j <= b; j++) {
    const v = values[j];
    if (v != null) includeValue(e, v);
  }
}
