/**
 * Pure maths for loading "enough" bars: how many bars cover a span of wall-clock time for an
 * interval, and which time window a range preset should show. The markets trade around the clock.
 */
import { rangePresetDef, rangePresetWindow } from '../../../store';
import type { Interval, RangePreset } from '../../../types';
import { INTERVAL_MS } from '../../../types';

/** Bars loaded when no range preset is pending. */
export const DEFAULT_BAR_COUNT = 600;
/** Most bars requested in one go, however long the preset window is. */
export const MAX_BAR_COUNT = 3000;
/** Bars fetched per history page when the user scrolls back. */
export const HISTORY_PAGE_SIZE = 600;

const WEEK_MS = 7 * 24 * 3_600_000;

/** Bars one calendar week holds. */
export function barsPerWeek(interval: Interval): number {
  return Math.ceil(WEEK_MS / INTERVAL_MS[interval]);
}

/** Upper estimate of the bars inside `spanMs` of wall-clock time. Never negative. */
export function barsForSpan(interval: Interval, spanMs: number): number {
  if (!(spanMs > 0)) return 0;
  return Math.ceil((spanMs / WEEK_MS) * barsPerWeek(interval));
}

/** `needed` bars plus a margin, kept within DEFAULT_BAR_COUNT..MAX_BAR_COUNT. */
function withMargin(needed: number): number {
  const padded = Math.ceil(needed * 1.15) + 30;
  return Math.min(MAX_BAR_COUNT, Math.max(DEFAULT_BAR_COUNT, padded));
}

/**
 * Bars to request for a first load. Without a pending preset (or when the preset belongs to
 * another interval) this is DEFAULT_BAR_COUNT; with one it is the count that covers the preset
 * window with a margin, capped at MAX_BAR_COUNT. 'ALL' asks for the cap.
 */
export function initialBarCount(interval: Interval, preset: RangePreset | null, now: number): number {
  const def = preset ? rangePresetDef(preset) : undefined;
  if (!def || def.interval !== interval) return DEFAULT_BAR_COUNT;
  const window = rangePresetWindow(def.id, now);
  if (window.from === null) return MAX_BAR_COUNT;
  return withMargin(barsForSpan(interval, window.to - window.from));
}

/** Bars to request to extend loaded history back from `oldestLoaded` to `from`. */
export function missingBarCount(interval: Interval, oldestLoaded: number, from: number | null): number {
  if (from === null) return MAX_BAR_COUNT;
  return withMargin(barsForSpan(interval, oldestLoaded - from));
}

/** The window a range preset shows. `from: null` means "fit every loaded bar". */
export interface PresetWindow {
  from: number | null;
  to: number;
}

/**
 * Window for `preset` on a series whose newest bar opens at `lastBarTime`.
 *
 * Look-back presets count calendar days back from the end of the data rather than from the wall
 * clock: when the newest loaded bar is old, "1D" still shows the most recent day of data instead of an
 * empty stretch of time.
 * 'YTD' starts on 1 January UTC of the current year; 'ALL' has no start.
 */
export function presetWindow(preset: RangePreset, interval: Interval, lastBarTime: number, now: number): PresetWindow {
  const window = rangePresetWindow(preset, now);
  const def = rangePresetDef(preset);
  if (window.from === null || !def || def.days === null || !Number.isFinite(lastBarTime)) return window;
  const end = Math.min(now, lastBarTime + INTERVAL_MS[interval]);
  return { from: window.from - (now - end), to: end };
}
