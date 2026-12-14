/**
 * Pure helpers for the time-range presets under the chart ('1D', '1M', 'YTD', 'All'…).
 */
import type { RangePreset, RangePresetDef } from '../types';
import { RANGE_PRESETS } from '../types';

const DAY_MS = 86_400_000;

/** The definition of a range preset, or undefined for a value that is not a preset id. */
export function rangePresetDef(preset: unknown): RangePresetDef | undefined {
  return RANGE_PRESETS.find((def) => def.id === preset);
}

/** The time window a range preset asks the chart to show. */
export interface RangeWindow {
  /** Start of the window, unix ms. `null` means "from the oldest bar available" (the ALL preset). */
  from: number | null;
  /** End of the window, unix ms (the `now` that was passed in). */
  to: number;
}

/**
 * The window for `preset` ending at `now`:
 *  - presets with a look-back start `days` calendar days before `now`;
 *  - 'YTD' starts at 00:00 UTC on 1 January of `now`'s UTC year;
 *  - 'ALL' has `from: null`, meaning the chart should fit everything it has.
 * The chart component passes the result to `ChartApi.setVisibleTimeRange` (or `fitAll` for a null
 * `from`) once the bars for the preset's interval have loaded. Bars only exist while a session is
 * open, so the window is expressed in wall-clock time, not in bar counts.
 */
export function rangePresetWindow(preset: RangePreset, now: number): RangeWindow {
  const def = rangePresetDef(preset);
  if (!def || preset === 'ALL') return { from: null, to: now };
  if (def.days !== null) return { from: now - def.days * DAY_MS, to: now };
  return { from: Date.UTC(new Date(now).getUTCFullYear(), 0, 1), to: now };
}
