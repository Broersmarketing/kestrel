/**
 * Regular trading hours as a calendar, in real exchange time (daylight saving included):
 *
 *  - 'us-equity': Monday to Friday, 09:30–16:00 New York time
 *  - 'fx':        Sunday 17:00 to Friday 17:00 New York time, continuous
 *  - 'crypto':    always open
 *
 * Exchange holidays and early closes are NOT known here. Whether a market is actually trading
 * right now comes from the data source (`Quote.marketOpen`); this calendar is for describing
 * hours and for "opens in…" countdowns.
 */
import type { SessionId } from '../types';

const HALF_HOUR_MS = 1_800_000;
const SCAN_STEPS = 8 * 48; // eight days of half hours

const US_OPEN_MIN = 9 * 60 + 30;
const US_CLOSE_MIN = 16 * 60;
const FX_EDGE_MIN = 17 * 60;

const WEEKDAYS: Record<string, number> = { Sun: 0, Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6 };

let newYork: Intl.DateTimeFormat | null = null;

/** Weekday (0 = Sunday) and minutes since midnight in New York at `time`. */
function newYorkClock(time: number): { weekday: number; minutes: number } {
  if (!newYork) {
    newYork = new Intl.DateTimeFormat('en-US', {
      timeZone: 'America/New_York',
      weekday: 'short',
      hour: 'numeric',
      minute: 'numeric',
      hourCycle: 'h23',
    });
  }
  let weekday = 0;
  let hour = 0;
  let minute = 0;
  for (const part of newYork.formatToParts(time)) {
    if (part.type === 'weekday') weekday = WEEKDAYS[part.value] ?? 0;
    else if (part.type === 'hour') hour = Number(part.value) % 24;
    else if (part.type === 'minute') minute = Number(part.value);
  }
  return { weekday, minutes: hour * 60 + minute };
}

function resolveTime(time?: number): number {
  return typeof time === 'number' && Number.isFinite(time) ? Math.min(8.64e15, Math.max(-8.64e15, time)) : Date.now();
}

/**
 * Whether `session` is inside its regular hours at `time` (default: now). Opens are inclusive and
 * closes exclusive. Holidays are not taken into account.
 */
export function isMarketOpen(session: SessionId, time?: number): boolean {
  if (session === 'crypto') return true;
  const { weekday, minutes } = newYorkClock(resolveTime(time));
  if (session === 'us-equity') return weekday >= 1 && weekday <= 5 && minutes >= US_OPEN_MIN && minutes < US_CLOSE_MIN;
  if (session === 'fx') {
    if (weekday === 6) return false;
    if (weekday === 0) return minutes >= FX_EDGE_MIN;
    if (weekday === 5) return minutes < FX_EDGE_MIN;
    return true;
  }
  throw new Error(`Unknown session "${String(session)}".`);
}

/**
 * Next time (unix ms, strictly after `time`) at which the session's regular hours start or end.
 * `null` for 'crypto', which never closes. Holidays are not taken into account.
 */
export function nextSessionChange(session: SessionId, time?: number): { at: number; opens: boolean } | null {
  if (session === 'crypto') return null;
  const from = resolveTime(time);
  const openNow = isMarketOpen(session, from);
  // Every boundary falls on a half hour, and New York's UTC offset is a whole number of hours.
  let at = Math.floor(from / HALF_HOUR_MS) * HALF_HOUR_MS + HALF_HOUR_MS;
  for (let step = 0; step < SCAN_STEPS; step += 1, at += HALF_HOUR_MS) {
    if (isMarketOpen(session, at) !== openNow) return { at, opens: !openNow };
  }
  return null;
}

/** Plain-language regular hours of each session, in exchange time. */
export const SESSION_HOURS: Record<SessionId, string> = {
  'us-equity': 'Monday to Friday, 09:30–16:00 New York time',
  fx: 'Sunday 17:00 to Friday 17:00 New York time',
  crypto: 'Around the clock, every day',
};
