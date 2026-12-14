/**
 * Pure maths for loading "enough" bars: how many bars cover a span of wall-clock time for an
 * interval and session, and which time window a range preset should show.
 */
import { getSessionSpec } from '../../../data';
import { rangePresetDef, rangePresetWindow } from '../../../store';
import type { Interval, RangePreset, SessionId } from '../../../types';
import { INTERVAL_MS } from '../../../types';

/** Bars loaded when no range preset is pending. */
export const DEFAULT_BAR_COUNT = 600;
/** Most bars requested in one go, however long the preset window is. */
export const MAX_BAR_COUNT = 3000;
/** Bars fetched per history page when the user scrolls back. */
export const HISTORY_PAGE_SIZE = 600;

const HOUR_MS = 3_600_000;
const WEEK_MS = 7 * 24 * HOUR_MS;

interface SessionShape {
  /** Open time per session day (a midday break counts as open: bars can straddle it). */
  dayMs: number;
  daysPerWeek: number;
  continuous: boolean;
}

const CONTINUOUS: Record<'fx' | 'crypto', SessionShape> = {
  fx: { dayMs: 24 * HOUR_MS, daysPerWeek: 5, continuous: true },
  crypto: { dayMs: 24 * HOUR_MS, daysPerWeek: 7, continuous: true },
};

/** Open time per session day and session days per week of a session. Unknown sessions count as crypto (the most bars). */
function sessionShape(session: SessionId): SessionShape {
  if (session === 'fx' || session === 'crypto') return CONTINUOUS[session];
  try {
    const spec = getSessionSpec(session);
    if (spec) return { dayMs: (spec.close - spec.open) * 60_000, daysPerWeek: spec.days.length, continuous: false };
  } catch {
    // Unknown session.
  }
  return CONTINUOUS.crypto;
}

/** Bars one calendar week holds (upper bound: a session day's last bar may be short). */
export function barsPerWeek(interval: Interval, session: SessionId): number {
  const shape = sessionShape(session);
  if (interval === '1W') return 1;
  if (interval === '1D') return shape.daysPerWeek;
  const step = INTERVAL_MS[interval];
  if (shape.continuous) {
    // One run per week; the fx week starts and ends off the bar grid, hence the two spare bars.
    return Math.ceil((shape.dayMs * shape.daysPerWeek) / step) + (session === 'fx' ? 2 : 0);
  }
  return Math.ceil(shape.dayMs / step) * shape.daysPerWeek;
}

/** Upper estimate of the bars inside `spanMs` of wall-clock time. Never negative. */
export function barsForSpan(interval: Interval, session: SessionId, spanMs: number): number {
  if (!(spanMs > 0)) return 0;
  return Math.ceil((spanMs / WEEK_MS) * barsPerWeek(interval, session));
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
export function initialBarCount(interval: Interval, session: SessionId, preset: RangePreset | null, now: number): number {
  const def = preset ? rangePresetDef(preset) : undefined;
  if (!def || def.interval !== interval) return DEFAULT_BAR_COUNT;
  const window = rangePresetWindow(def.id, now);
  if (window.from === null) return MAX_BAR_COUNT;
  return withMargin(barsForSpan(interval, session, window.to - window.from));
}

/** Bars to request to extend loaded history back from `oldestLoaded` to `from`. */
export function missingBarCount(interval: Interval, session: SessionId, oldestLoaded: number, from: number | null): number {
  if (from === null) return MAX_BAR_COUNT;
  return withMargin(barsForSpan(interval, session, oldestLoaded - from));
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
 * clock: while the session is open those are the same instant, and while it is closed (a weekend,
 * overnight) "1D" still shows the most recent session instead of an empty stretch of time.
 * 'YTD' starts on 1 January UTC of the current year; 'ALL' has no start.
 */
export function presetWindow(preset: RangePreset, interval: Interval, lastBarTime: number, now: number): PresetWindow {
  const window = rangePresetWindow(preset, now);
  const def = rangePresetDef(preset);
  if (window.from === null || !def || def.days === null || !Number.isFinite(lastBarTime)) return window;
  const end = Math.min(now, lastBarTime + INTERVAL_MS[interval]);
  return { from: window.from - (now - end), to: end };
}
