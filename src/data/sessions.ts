/**
 * Regular trading hours as a calendar, in real exchange time (daylight saving included):
 *
 *  - 'us-equity': Monday to Friday, 09:30–16:00 New York time
 *  - 'fx':        Sunday 17:00 to Friday 17:00 New York time, continuous
 *  - 'crypto':    always open
 *  - every exchange outside the US that the app lists: its own days and hours in its own time
 *    zone, with the midday break where the exchange has one (Tokyo, Hong Kong, Shanghai,
 *    Shenzhen). The hours are the ones Yahoo Finance reports for the exchange, auctions included.
 *
 * Exchange holidays and early closes are NOT known here. Whether a market is actually trading
 * right now comes from the data source (`Quote.marketOpen`); this calendar is for describing
 * hours and for "opens in…" countdowns.
 */
import type { SessionId } from '../types';

const MINUTE_MS = 60_000;
const DAY_MIN = 24 * 60;
const WEEK_MIN = 7 * DAY_MIN;
/** Fallback scan step when looking for the next change; every session lasts longer than this. */
const SCAN_STEP_MS = 15 * MINUTE_MS;
const SCAN_STEPS = 8 * 96; // eight days of quarter hours

const FX_EDGE_MIN = 17 * 60;
const MON_FRI: readonly number[] = [1, 2, 3, 4, 5];

/** Regular hours of a session that opens and closes every trading day. Times are minutes after local midnight. */
export interface SessionSpec {
  /** IANA time zone the hours are given in, e.g. 'Europe/Amsterdam'. */
  readonly timeZone: string;
  /** How the zone is named in the interface: 'New York time', 'Amsterdam time'. */
  readonly zoneName: string;
  /** Trading weekdays, 0 = Sunday, consecutive. */
  readonly days: readonly number[];
  readonly open: number;
  readonly close: number;
  /** Midday breaks, [start, end) in minutes after midnight. */
  readonly breaks: readonly (readonly [number, number])[];
}

const at = (hours: number, minutes = 0): number => hours * 60 + minutes;

function spec(timeZone: string, city: string, open: number, close: number, breaks: readonly (readonly [number, number])[] = [], days: readonly number[] = MON_FRI): SessionSpec {
  return Object.freeze({ timeZone, zoneName: `${city} time`, days, open, close, breaks });
}

/** Every session that opens and closes daily. 'fx' (a continuous week) and 'crypto' (always open) have none. */
const SPECS: Readonly<Record<Exclude<SessionId, 'fx' | 'crypto'>, SessionSpec>> = {
  'us-equity': spec('America/New_York', 'New York', at(9, 30), at(16)),
  ams: spec('Europe/Amsterdam', 'Amsterdam', at(9), at(17, 30)),
  par: spec('Europe/Paris', 'Paris', at(9), at(17, 30)),
  bru: spec('Europe/Brussels', 'Brussels', at(9), at(17, 40)),
  lis: spec('Europe/Lisbon', 'Lisbon', at(8), at(16, 30)),
  ise: spec('Europe/Dublin', 'Dublin', at(8), at(16, 30)),
  mil: spec('Europe/Rome', 'Milan', at(9), at(17, 30)),
  mce: spec('Europe/Madrid', 'Madrid', at(9), at(17, 30)),
  ger: spec('Europe/Berlin', 'Frankfurt', at(9), at(17, 30)),
  lse: spec('Europe/London', 'London', at(8), at(16, 30)),
  ebs: spec('Europe/Zurich', 'Zurich', at(9), at(17, 30)),
  vie: spec('Europe/Vienna', 'Vienna', at(8, 55), at(17, 35)),
  sto: spec('Europe/Stockholm', 'Stockholm', at(9), at(17, 30)),
  hel: spec('Europe/Helsinki', 'Helsinki', at(10), at(18, 30)),
  cph: spec('Europe/Copenhagen', 'Copenhagen', at(9), at(17)),
  osl: spec('Europe/Oslo', 'Oslo', at(9), at(16, 20)),
  wse: spec('Europe/Warsaw', 'Warsaw', at(9), at(17, 5)),
  tor: spec('America/Toronto', 'Toronto', at(9, 30), at(16)),
  sao: spec('America/Sao_Paulo', 'São Paulo', at(10), at(17)),
  mex: spec('America/Mexico_City', 'Mexico City', at(7, 30), at(14)),
  jpx: spec('Asia/Tokyo', 'Tokyo', at(9), at(15, 30), [[at(11, 30), at(12, 30)]]),
  hkg: spec('Asia/Hong_Kong', 'Hong Kong', at(9, 30), at(16, 10), [[at(12), at(13)]]),
  shh: spec('Asia/Shanghai', 'Shanghai', at(9, 30), at(15), [[at(11, 30), at(13)]]),
  shz: spec('Asia/Shanghai', 'Shenzhen', at(9, 30), at(15), [[at(11, 30), at(13)]]),
  ksc: spec('Asia/Seoul', 'Seoul', at(9), at(15, 30)),
  tai: spec('Asia/Taipei', 'Taipei', at(9), at(13, 30)),
  nsi: spec('Asia/Kolkata', 'Mumbai', at(9, 15), at(15, 30)),
  bse: spec('Asia/Kolkata', 'Mumbai', at(9, 15), at(15, 30)),
  ses: spec('Asia/Singapore', 'Singapore', at(9), at(17)),
  asx: spec('Australia/Sydney', 'Sydney', at(10), at(16, 12)),
  nze: spec('Pacific/Auckland', 'Auckland', at(10), at(17)),
  jnb: spec('Africa/Johannesburg', 'Johannesburg', at(9), at(17)),
  tlv: spec('Asia/Jerusalem', 'Tel Aviv', at(9, 50), at(17, 30)),
  sau: spec('Asia/Riyadh', 'Riyadh', at(10), at(15), [], [0, 1, 2, 3, 4]),
};

const WEEKDAYS: Record<string, number> = { Sun: 0, Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6 };
const WEEKDAY_NAMES = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

const clocks = new Map<string, Intl.DateTimeFormat>();

/** Weekday (0 = Sunday) and minutes since midnight in `timeZone` at `time`. */
function localClock(timeZone: string, time: number): { weekday: number; minutes: number } {
  let format = clocks.get(timeZone);
  if (!format) {
    format = new Intl.DateTimeFormat('en-US', { timeZone, weekday: 'short', hour: 'numeric', minute: 'numeric', hourCycle: 'h23' });
    clocks.set(timeZone, format);
  }
  let weekday = 0;
  let hour = 0;
  let minute = 0;
  for (const part of format.formatToParts(time)) {
    if (part.type === 'weekday') weekday = WEEKDAYS[part.value] ?? 0;
    else if (part.type === 'hour') hour = Number(part.value) % 24;
    else if (part.type === 'minute') minute = Number(part.value);
  }
  return { weekday, minutes: hour * 60 + minute };
}

/** The latest (and, negated, the earliest) instant a Date can hold. */
const MAX_TIME = 8.64e15;

function resolveTime(time?: number): number {
  return typeof time === 'number' && Number.isFinite(time) ? Math.min(MAX_TIME, Math.max(-MAX_TIME, time)) : Date.now();
}

/**
 * The daily hours of `session`, or null for 'fx' (one continuous week) and 'crypto' (always open).
 * Throws for an unknown session.
 */
export function getSessionSpec(session: SessionId): SessionSpec | null {
  if (session === 'fx' || session === 'crypto') return null;
  const found = Object.hasOwn(SPECS, session) ? SPECS[session] : undefined;
  if (!found) throw new Error(`Unknown session "${String(session)}".`);
  return found;
}

/** Whether `session` has a calendar here. */
export function isKnownSession(session: unknown): session is SessionId {
  return session === 'fx' || session === 'crypto' || (typeof session === 'string' && Object.hasOwn(SPECS, session));
}

/**
 * Whether `session` is inside its regular hours at `time` (default: now). Opens are inclusive and
 * closes exclusive. Holidays are not taken into account.
 */
export function isMarketOpen(session: SessionId, time?: number): boolean {
  if (session === 'crypto') return true;
  const when = resolveTime(time);
  if (session === 'fx') {
    const { weekday, minutes } = localClock('America/New_York', when);
    if (weekday === 6) return false;
    if (weekday === 0) return minutes >= FX_EDGE_MIN;
    if (weekday === 5) return minutes < FX_EDGE_MIN;
    return true;
  }
  const hours = getSessionSpec(session);
  if (!hours) return true;
  const { weekday, minutes } = localClock(hours.timeZone, when);
  if (!hours.days.includes(weekday) || minutes < hours.open || minutes >= hours.close) return false;
  return !hours.breaks.some(([start, end]) => minutes >= start && minutes < end);
}

/** The zone a session's hours are kept in, and its boundaries as minutes of the week (0 = Sunday 00:00), in order. */
function weeklyBoundaries(session: Exclude<SessionId, 'crypto'>): { timeZone: string; points: readonly number[] } {
  if (session === 'fx') return { timeZone: 'America/New_York', points: [FX_EDGE_MIN, 5 * DAY_MIN + FX_EDGE_MIN] };
  const hours = getSessionSpec(session);
  if (!hours) return { timeZone: 'UTC', points: [] };
  const daily = [hours.open, ...hours.breaks.flat(), hours.close];
  const points = hours.days.flatMap((day) => daily.map((minute) => day * DAY_MIN + minute));
  return { timeZone: hours.timeZone, points: points.sort((a, b) => a - b) };
}

/** The old way, kept for anything the direct way cannot settle: scan in quarter hours, then narrow down to the minute. */
function scanForChange(session: SessionId, from: number, openNow: boolean): { at: number; opens: boolean } | null {
  let previous = Math.floor(from / MINUTE_MS) * MINUTE_MS;
  for (let step = 0; step < SCAN_STEPS; step += 1) {
    const probe = previous + SCAN_STEP_MS;
    if (isMarketOpen(session, probe) !== openNow) {
      let lo = previous; // same state as now
      let hi = probe; // changed
      while (hi - lo > MINUTE_MS) {
        const mid = lo + Math.floor((hi - lo) / 2 / MINUTE_MS) * MINUTE_MS;
        if (isMarketOpen(session, mid) === openNow) lo = mid;
        else hi = mid;
      }
      return { at: hi, opens: !openNow };
    }
    previous = probe;
  }
  return null;
}

/**
 * Next time (unix ms, strictly after `time`) at which the session's regular hours start or end,
 * midday breaks included. `null` for 'crypto', which never closes. Holidays are not taken into account.
 *
 * Every boundary is a known minute of the exchange's week (an open, a close, a break), so the
 * next one is worked out from the local clock now and confirmed at that instant: a handful of
 * clock readings, rather than a scan through the week. A daylight-saving change before it moves
 * the instant by the change, which the confirmation corrects.
 */
export function nextSessionChange(session: SessionId, time?: number): { at: number; opens: boolean } | null {
  if (session === 'crypto') return null;
  const from = resolveTime(time);
  const openNow = isMarketOpen(session, from);
  const { timeZone, points } = weeklyBoundaries(session);
  const base = Math.floor(from / MINUTE_MS) * MINUTE_MS;
  const now = localClock(timeZone, base);
  const nowOfWeek = now.weekday * DAY_MIN + now.minutes;
  // Minutes until each boundary, nearest first; one exactly now has passed (strictly after `time`).
  const ahead = points.map((point) => (point - nowOfWeek + WEEK_MIN) % WEEK_MIN || WEEK_MIN).sort((a, b) => a - b);
  for (const minutes of ahead) {
    let at = base + minutes * MINUTE_MS;
    // Past the last instant a clock can be read at, and so are the boundaries after this one.
    if (at > MAX_TIME) break;
    // Across a daylight-saving change the local clock reads an hour off there: move by that.
    const local = localClock(timeZone, at);
    const wanted = (nowOfWeek + minutes) % WEEK_MIN;
    const drift = ((wanted - (local.weekday * DAY_MIN + local.minutes) + WEEK_MIN + WEEK_MIN / 2) % WEEK_MIN) - WEEK_MIN / 2;
    at += drift * MINUTE_MS;
    if (at <= from || at > MAX_TIME) continue;
    if (isMarketOpen(session, at) !== openNow && isMarketOpen(session, at - MINUTE_MS) === openNow) return { at, opens: !openNow };
  }
  return scanForChange(session, from, openNow);
}

function clockText(minutes: number): string {
  return `${String(Math.floor(minutes / 60)).padStart(2, '0')}:${String(minutes % 60).padStart(2, '0')}`;
}

function describe(hours: SessionSpec): string {
  const first = WEEKDAY_NAMES[hours.days[0]];
  const last = WEEKDAY_NAMES[hours.days[hours.days.length - 1]];
  const breaks = hours.breaks.map(([start, end]) => `, closed ${clockText(start)}–${clockText(end)}`).join('');
  return `${first} to ${last}, ${clockText(hours.open)}–${clockText(hours.close)}${breaks} ${hours.zoneName}`;
}

/** Plain-language regular hours of each session, in exchange time. */
export const SESSION_HOURS: Readonly<Record<SessionId, string>> = Object.freeze({
  ...(Object.fromEntries(Object.entries(SPECS).map(([id, hours]) => [id, describe(hours)])) as Record<Exclude<SessionId, 'fx' | 'crypto'>, string>),
  fx: 'Sunday 17:00 to Friday 17:00 New York time',
  crypto: 'Around the clock, every day',
});
