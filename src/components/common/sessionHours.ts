/**
 * Regular trading hours as display text, in the exchange's time zone or the viewer's. Worked out
 * from the data layer's session calendar for the coming week, so daylight-saving time on either
 * side is reflected. Exchange holidays are not part of that calendar.
 */
import { getSessionSpec, nextSessionChange } from '../../data';
import type { SessionSpec } from '../../data';
import type { SessionId } from '../../types';

/** The time zone of the US sessions (stocks and forex). */
export const EXCHANGE_TIME_ZONE = 'America/New_York';
/** How that zone is named in the interface. */
export const EXCHANGE_ZONE_NAME = 'New York time';

const DAY_MS = 86_400_000;
const MINUTE_MS = 60_000;
const MAX_STEPS = 32;

/** The time zone a session's hours are given in, and its name in the interface ('Tokyo time'). */
export function sessionZone(session: SessionId): { timeZone: string; zoneName: string } {
  try {
    const spec = getSessionSpec(session);
    if (spec) return { timeZone: spec.timeZone, zoneName: spec.zoneName };
  } catch {
    // Unknown session: described in New York time like the US ones.
  }
  return { timeZone: EXCHANGE_TIME_ZONE, zoneName: EXCHANGE_ZONE_NAME };
}

/** Formatters by kind and exchange time zone: building one is far slower than using it. */
const cache = new Map<string, Intl.DateTimeFormat>();

/**
 * A formatter in `timeZone`, or in the viewer's own zone when none is given. Only those of a named
 * zone are kept: the viewer's zone is the system's, which can change during a visit (a laptop
 * taken abroad), and a formatter stays in the zone it was built in.
 */
function formatter(kind: 'weekday' | 'time' | 'clock', timeZone: string | undefined): Intl.DateTimeFormat {
  const key = `${kind}|${timeZone ?? ''}`;
  let format = timeZone === undefined ? undefined : cache.get(key);
  if (!format) {
    const options: Intl.DateTimeFormatOptions =
      kind === 'weekday'
        ? { weekday: 'short', timeZone }
        : kind === 'time'
          ? { hour: '2-digit', minute: '2-digit', hourCycle: 'h23', timeZone }
          : { weekday: 'short', hour: 'numeric', minute: 'numeric', hourCycle: 'h23', timeZone };
    format = new Intl.DateTimeFormat('en-US', options);
    if (timeZone !== undefined) cache.set(key, format);
  }
  return format;
}

function formatters(timeZone?: string): { weekday: Intl.DateTimeFormat; time: Intl.DateTimeFormat } {
  return { weekday: formatter('weekday', timeZone), time: formatter('time', timeZone) };
}

const WEEKDAY_SHORT = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

/** The first day open after `now` on the first trading day of the week (Monday for most exchanges), or null. */
function firstOpenOfWeek(session: SessionId, spec: SessionSpec, now: number): number | null {
  const clock = formatter('clock', spec.timeZone);
  let cursor = now;
  try {
    for (let step = 0; step < MAX_STEPS; step += 1) {
      const change = nextSessionChange(session, cursor);
      if (!change) return null;
      if (change.opens) {
        const parts = Object.fromEntries(clock.formatToParts(change.at).map((part) => [part.type, part.value]));
        const minutes = (Number(parts.hour) % 24) * 60 + Number(parts.minute);
        // The day's open, not the reopening after a midday break.
        if (parts.weekday === WEEKDAY_SHORT[spec.days[0]] && minutes === spec.open) return change.at;
      }
      cursor = change.at;
    }
  } catch {
    return null;
  }
  return null;
}

/** The forex week's open (Sunday 17:00) and close (Friday 17:00) after `now`, or null. */
function forexWeek(now: number): { open: number; close: number } | null {
  let cursor = now;
  try {
    for (let step = 0; step < MAX_STEPS; step += 1) {
      const change = nextSessionChange('fx', cursor);
      if (!change) return null;
      if (change.opens) {
        const close = nextSessionChange('fx', change.at);
        return close && !close.opens ? { open: change.at, close: close.at } : null;
      }
      cursor = change.at;
    }
  } catch {
    return null;
  }
  return null;
}

/**
 * The regular hours of `session`, e.g. 'Mon–Fri 09:30–16:00', 'Mon–Fri 09:00–15:30 (closed
 * 11:30–12:30)', 'Sun 17:00 – Fri 17:00' or 'Always open', expressed in `timeZone` (default: the
 * viewer's zone). '' when unknown.
 */
export function formatSessionHours(session: SessionId, now: number = Date.now(), timeZone?: string): string {
  if (session === 'crypto') return 'Always open';
  const at = Number.isFinite(now) ? now : Date.now();
  const { weekday, time } = formatters(timeZone);
  if (session === 'fx') {
    const week = forexWeek(at);
    return week ? `${weekday.format(week.open)} ${time.format(week.open)} – ${weekday.format(week.close)} ${time.format(week.close)}` : '';
  }
  let spec: SessionSpec | null;
  try {
    spec = getSessionSpec(session);
  } catch {
    return '';
  }
  if (!spec) return '';
  const open = firstOpenOfWeek(session, spec, at);
  if (open === null) return '';
  // Instants on the same exchange day as the open, `minutes` after local midnight.
  const instant = (minutes: number): number => open + (minutes - spec.open) * MINUTE_MS;
  const lastOpen = open + (spec.days.length - 1) * DAY_MS;
  const breaks = spec.breaks.map(([start, end]) => ` (closed ${time.format(instant(start))}–${time.format(instant(end))})`).join('');
  return `${weekday.format(open)}–${weekday.format(lastOpen)} ${time.format(open)}–${time.format(instant(spec.close))}${breaks}`;
}
