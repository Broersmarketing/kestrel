/**
 * Pure helpers for comparison symbols: lining another symbol's bars up with the charted series,
 * and rebasing its closes so both lines start from the same point on screen.
 */
import type { Candle, Interval } from '../../../types';
import { INTERVAL_MS } from '../../../types';

/** 1970-01-01 was a Thursday; weekly bars start on Monday (UTC), four days later. */
const WEEK_OFFSET_MS = 4 * 86_400_000;

/**
 * The bar slot `time` falls in at `interval`, counted in UTC. Sources stamp the same bar
 * differently (Yahoo's daily stock bar opens at the exchange's open, a crypto bar at midnight UTC),
 * so bars are matched by slot rather than by exact time.
 */
export function barSlot(time: number, interval: Interval): number {
  const size = INTERVAL_MS[interval];
  if (interval === '1W') return Math.floor((time - WEEK_OFFSET_MS) / size);
  return Math.floor(time / size);
}

/**
 * The close of `other` for every bar of `main`: the close of the latest bar of `other` in the same
 * slot or an earlier one (an "as of" join), or null before `other` has any bar. Both lists are
 * oldest first.
 */
export function alignCloses(main: readonly Candle[], other: readonly Candle[], interval: Interval): (number | null)[] {
  const out: (number | null)[] = new Array<number | null>(main.length).fill(null);
  let j = 0;
  let last: number | null = null;
  for (let i = 0; i < main.length; i++) {
    const slot = barSlot(main[i].time, interval);
    while (j < other.length && barSlot(other[j].time, interval) <= slot) {
      last = other[j].close;
      j++;
    }
    out[i] = last;
  }
  return out;
}

/** Index of the first bar at or after `time` (binary search), or `candles.length`. */
export function firstIndexAtOrAfter(candles: readonly Candle[], time: number): number {
  let lo = 0;
  let hi = candles.length;
  while (lo < hi) {
    const mid = (lo + hi) >>> 1;
    if (candles[mid].time < time) lo = mid + 1;
    else hi = mid;
  }
  return lo;
}

/** Comparison closes rescaled onto the main series' price scale. */
export interface Rebased {
  /** One value per main bar; null where the comparison symbol has no close. */
  values: (number | null)[];
  /** The bar both lines start from (they meet there), or null when there is none. */
  baseIndex: number | null;
}

/**
 * Rescales `closes` so that at the first bar at or after `from` where both series have a price,
 * the comparison line sits on the main close. Moves on both lines then read as the same
 * percentage. Without such a bar (or with `from` null) the first shared bar is used.
 */
export function rebase(main: readonly Candle[], closes: readonly (number | null)[], from: number | null): Rebased {
  const start = from === null ? 0 : firstIndexAtOrAfter(main, from);
  let base = -1;
  for (let i = start; i < main.length; i++) {
    const value = closes[i];
    if (value !== null && value !== undefined && value > 0 && main[i].close > 0) {
      base = i;
      break;
    }
  }
  if (base === -1) {
    for (let i = 0; i < Math.min(start, main.length); i++) {
      const value = closes[i];
      if (value !== null && value !== undefined && value > 0 && main[i].close > 0) {
        base = i;
        break;
      }
    }
  }
  if (base === -1) return { values: closes.map(() => null), baseIndex: null };
  const factor = main[base].close / (closes[base] as number);
  return {
    values: closes.map((value) => (value === null || value === undefined ? null : value * factor)),
    baseIndex: base,
  };
}
