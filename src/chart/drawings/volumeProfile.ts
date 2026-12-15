/**
 * Volume profile: how much volume traded at each price over a run of bars. Pure.
 *
 * Only bar data is available (no trades), so a bar's volume is spread evenly over the price rows
 * between its low and its high, which is the usual approximation.
 */
import type { DrawingBar } from './types';

/** Share of the volume inside the value area. */
export const VALUE_AREA_SHARE = 0.7;
/** Price rows of a profile. */
export const PROFILE_ROWS = 24;

export interface VolumeProfile {
  /** Lowest low and highest high of the bars. */
  low: number;
  high: number;
  /** Height of one row in price. */
  step: number;
  /** Volume per row, lowest price first, from bars that closed at or above their open. */
  up: number[];
  /** Volume per row from bars that closed below their open. */
  down: number[];
  /** Largest row volume (up + down). */
  max: number;
  /** All volume. */
  total: number;
  /** Row with the most volume (point of control). */
  poc: number;
  /** First and last row of the value area (inclusive). */
  valueLow: number;
  valueHigh: number;
}

/** The profile of `bars`, or null when there are no bars or none of them has volume. */
export function volumeProfile(bars: readonly DrawingBar[], rows = PROFILE_ROWS): VolumeProfile | null {
  let low = Infinity;
  let high = -Infinity;
  for (const bar of bars) {
    if (!Number.isFinite(bar.low) || !Number.isFinite(bar.high)) continue;
    low = Math.min(low, bar.low);
    high = Math.max(high, bar.high);
  }
  if (!Number.isFinite(low) || !Number.isFinite(high) || rows < 1) return null;
  const count = high > low ? Math.floor(rows) : 1;
  const step = (high - low) / count;
  const up = new Array<number>(count).fill(0);
  const down = new Array<number>(count).fill(0);
  const rowOf = (price: number): number => (step > 0 ? Math.min(count - 1, Math.max(0, Math.floor((price - low) / step))) : 0);
  let total = 0;
  for (const bar of bars) {
    const volume = bar.volume;
    if (!Number.isFinite(volume) || volume <= 0 || !Number.isFinite(bar.low) || !Number.isFinite(bar.high)) continue;
    const from = rowOf(bar.low);
    const to = rowOf(bar.high);
    const share = volume / (to - from + 1);
    const target = bar.close >= bar.open ? up : down;
    for (let row = from; row <= to; row++) target[row] += share;
    total += volume;
  }
  if (total <= 0) return null;
  let poc = 0;
  let max = 0;
  for (let row = 0; row < count; row++) {
    const sum = up[row] + down[row];
    if (sum > max) {
      max = sum;
      poc = row;
    }
  }
  // Grow the value area from the point of control, taking the busier neighbour each time.
  let valueLow = poc;
  let valueHigh = poc;
  let inside = max;
  while (inside < total * VALUE_AREA_SHARE && (valueLow > 0 || valueHigh < count - 1)) {
    const below = valueLow > 0 ? up[valueLow - 1] + down[valueLow - 1] : -1;
    const above = valueHigh < count - 1 ? up[valueHigh + 1] + down[valueHigh + 1] : -1;
    if (above >= below) {
      valueHigh += 1;
      inside += above;
    } else {
      valueLow -= 1;
      inside += below;
    }
  }
  return { low, high, step, up, down, max, total, poc, valueLow, valueHigh };
}
