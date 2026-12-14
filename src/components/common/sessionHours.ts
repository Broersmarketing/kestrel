/**
 * Regular trading hours as display text, in the exchange's time zone or the viewer's. Worked out
 * from the data layer's session calendar for the coming week, so daylight-saving time on either
 * side is reflected. Exchange holidays are not part of that calendar.
 */
import { nextSessionChange } from '../../data';
import type { SessionId } from '../../types';

/** The time zone the session calendar is defined in. */
export const EXCHANGE_TIME_ZONE = 'America/New_York';
/** How that zone is named in the interface. */
export const EXCHANGE_ZONE_NAME = 'New York time';

const DAY_MS = 86_400_000;
const MAX_STEPS = 16;

const exchangeWeekday = new Intl.DateTimeFormat('en-US', { weekday: 'short', timeZone: EXCHANGE_TIME_ZONE });

function formatters(timeZone?: string): { weekday: Intl.DateTimeFormat; time: Intl.DateTimeFormat } {
  return {
    weekday: new Intl.DateTimeFormat('en-US', { weekday: 'short', timeZone }),
    time: new Intl.DateTimeFormat('en-US', { hour: '2-digit', minute: '2-digit', hourCycle: 'h23', timeZone }),
  };
}

/**
 * A reference window after `now`: Monday's open and close for 'us-equity', the week's open and
 * close for 'fx'. Null when the session never closes or the calendar cannot be read.
 */
function referenceWindow(session: SessionId, now: number): { open: number; close: number } | null {
  let cursor = now;
  try {
    for (let step = 0; step < MAX_STEPS; step += 1) {
      const change = nextSessionChange(session, cursor);
      if (!change) return null;
      if (change.opens && (session !== 'us-equity' || exchangeWeekday.format(change.at) === 'Mon')) {
        const close = nextSessionChange(session, change.at);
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
 * The regular hours of `session`, e.g. 'Mon–Fri 09:30–16:00', 'Sun 17:00 – Fri 17:00' or
 * 'Always open', expressed in `timeZone` (default: the viewer's zone). '' when unknown.
 */
export function formatSessionHours(session: SessionId, now: number = Date.now(), timeZone?: string): string {
  if (session === 'crypto') return 'Always open';
  const window = referenceWindow(session, Number.isFinite(now) ? now : Date.now());
  if (!window) return '';
  const { weekday, time } = formatters(timeZone);
  if (session === 'us-equity') {
    const lastOpen = window.open + 4 * DAY_MS;
    return `${weekday.format(window.open)}–${weekday.format(lastOpen)} ${time.format(window.open)}–${time.format(window.close)}`;
  }
  return `${weekday.format(window.open)} ${time.format(window.open)} – ${weekday.format(window.close)} ${time.format(window.close)}`;
}
