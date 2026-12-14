/**
 * Plain-language descriptions of the trading sessions for the details panel. Hours come from the
 * data layer's calendar of regular exchange hours (no holidays); whether a market is open right
 * now comes from the quote.
 */
import { nextSessionChange } from '../../data';
import { formatDuration, localTimeZoneLabel } from '../../lib/format';
import type { SessionId } from '../../types';
import { formatSessionHours, sessionZone } from '../common/sessionHours';

const MINUTE = 60_000;

/** What the status line under the price says. */
export interface SessionStatus {
  open: boolean;
  /** "Market open" or "Market closed". */
  label: string;
  /** "closes in 3h 10m", "opens in 14h 20m", "Trades around the clock", or '' when unknown. */
  detail: string;
}

/**
 * Status copy for a session. `marketOpen` comes from the quote (it flips on the tick the session
 * changes); the countdown is measured from `now` to the next session change.
 */
export function describeSession(session: SessionId, marketOpen: boolean, now: number): SessionStatus {
  if (session === 'crypto') return { open: true, label: 'Market open', detail: 'Trades around the clock' };
  const label = marketOpen ? 'Market open' : 'Market closed';
  let change: { at: number; opens: boolean } | null = null;
  try {
    change = nextSessionChange(session, now);
  } catch {
    change = null;
  }
  // Right at a boundary the quote and the clock can disagree for an instant: say nothing rather than something wrong.
  if (!change || change.opens === marketOpen) return { open: marketOpen, label, detail: '' };
  const remaining = change.at - now;
  const duration = remaining < MINUTE ? 'less than a minute' : formatDuration(remaining);
  return { open: marketOpen, label, detail: `${marketOpen ? 'closes' : 'opens'} in ${duration}` };
}

/** Regular hours in exchange time and in the viewer's time zone. `local` is null when it adds nothing (crypto). */
export interface SessionHours {
  exchange: string;
  local: string | null;
}

/**
 * The regular trading hours of an instrument, in its exchange's time zone and in the viewer's.
 * Both versions are worked out for the coming week, so they follow daylight-saving time. Exchange
 * holidays are not included.
 */
export function sessionHours(session: SessionId, now: number): SessionHours {
  if (session === 'crypto') return { exchange: 'Every day, around the clock', local: null };
  const at = Number.isFinite(now) ? now : Date.now();
  const zone = sessionZone(session);
  const exchange = formatSessionHours(session, at, zone.timeZone);
  const local = formatSessionHours(session, at);
  if (exchange === '') return { exchange: 'Not available', local: null };
  return {
    exchange: `${exchange} ${zone.zoneName}`,
    local: local === '' ? null : `${local} your time (${localTimeZoneLabel(at)})`,
  };
}
