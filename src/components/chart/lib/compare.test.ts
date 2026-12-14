import type { Candle } from '../../../types';
import { alignCloses, barSlot, firstIndexAtOrAfter, rebase } from './compare';

const DAY = 86_400_000;
const bar = (time: number, close: number): Candle => ({ time, open: close, high: close, low: close, close, volume: 0 });

describe('barSlot', () => {
  it('puts a stock bar stamped at the exchange open and a crypto bar at midnight in the same day', () => {
    const midnight = Date.UTC(2026, 11, 10);
    expect(barSlot(midnight, '1D')).toBe(barSlot(midnight + 14.5 * 3_600_000, '1D'));
    expect(barSlot(midnight, '1D')).not.toBe(barSlot(midnight - 1, '1D'));
  });

  it('starts weekly slots on Monday', () => {
    const monday = Date.UTC(2026, 11, 7);
    const sunday = Date.UTC(2026, 11, 13, 23);
    expect(barSlot(monday, '1W')).toBe(barSlot(sunday, '1W'));
    expect(barSlot(monday - 1, '1W')).toBe(barSlot(monday, '1W') - 1);
  });
});

describe('alignCloses', () => {
  it('takes the latest close at or before each main bar and null before the first one', () => {
    const t0 = Date.UTC(2026, 11, 7);
    const main = [bar(t0, 10), bar(t0 + DAY, 11), bar(t0 + 2 * DAY, 12), bar(t0 + 3 * DAY, 13)];
    // Stock bars at 14:30 UTC, with a gap on the third day.
    const other = [bar(t0 + DAY + 52_200_000, 100), bar(t0 + 3 * DAY + 52_200_000, 110)];
    expect(alignCloses(main, other, '1D')).toEqual([null, 100, 100, 110]);
  });

  it('returns nulls when the other series is empty', () => {
    expect(alignCloses([bar(0, 1), bar(DAY, 2)], [], '1D')).toEqual([null, null]);
  });
});

describe('firstIndexAtOrAfter', () => {
  it('finds the first bar at or after a time', () => {
    const main = [bar(0, 1), bar(10, 1), bar(20, 1)];
    expect(firstIndexAtOrAfter(main, -5)).toBe(0);
    expect(firstIndexAtOrAfter(main, 10)).toBe(1);
    expect(firstIndexAtOrAfter(main, 11)).toBe(2);
    expect(firstIndexAtOrAfter(main, 99)).toBe(3);
  });
});

describe('rebase', () => {
  const main = [bar(0, 50), bar(10, 100), bar(20, 110)];

  it('makes the comparison line meet the main close at the first visible shared bar', () => {
    const result = rebase(main, [null, 20, 30], 5);
    expect(result.baseIndex).toBe(1);
    expect(result.values).toEqual([null, 100, 150]);
  });

  it('falls back to an earlier shared bar when none is visible', () => {
    const result = rebase(main, [10, 20, null], 15);
    expect(result.baseIndex).toBe(0);
    expect(result.values).toEqual([50, 100, null]);
  });

  it('returns no line when the series share no bar', () => {
    expect(rebase(main, [null, null, null], null)).toEqual({ values: [null, null, null], baseIndex: null });
  });
});
