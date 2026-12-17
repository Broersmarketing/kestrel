/**
 * The regular trading hours of each market, in exchange time and in the viewer's local time, for
 * the "about the data" dialog.
 */
import { localTimeZoneLabel } from '../../lib/format';
import type { SessionId } from '../../types';
import { EXCHANGE_TIME_ZONE, formatSessionHours } from '../common/sessionHours';

/** One market's regular hours, ready to display. */
export interface SessionSummary {
  id: SessionId;
  /** Which instruments follow it. */
  market: string;
  /** Hours in New York time, e.g. 'Mon–Fri 09:30–16:00'. */
  exchange: string;
  /** The same hours in the viewer's time zone. */
  local: string;
}

const MARKETS: readonly { id: SessionId; market: string }[] = [
  { id: 'us-equity', market: 'US stocks, ETFs and indices' },
  { id: 'fx', market: 'Forex' },
  { id: 'crypto', market: 'Crypto' },
];

/**
 * The three markets with their regular hours in New York time and in local time. `timeZone`
 * overrides the viewer's zone (tests); `now` picks the week used for the conversion, so
 * daylight-saving time is reflected. Exchange holidays are not included.
 */
export function describeSessions(now: number = Date.now(), timeZone?: string): SessionSummary[] {
  return MARKETS.map(({ id, market }) => ({
    id,
    market,
    exchange: formatSessionHours(id, now, EXCHANGE_TIME_ZONE),
    local: formatSessionHours(id, now, timeZone),
  }));
}

/** Label of the viewer's time zone, e.g. 'UTC+1'. */
export function localZoneLabel(now: number = Date.now()): string {
  return localTimeZoneLabel(now);
}
