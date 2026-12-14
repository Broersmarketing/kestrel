/**
 * Number and time formatting shared by the UI and the canvas chart.
 * Pure functions; safe to call in render loops (Intl formatters are cached).
 */
import type { Interval } from '../types';
import { isIntraday } from '../types';

const MINUS = '−'; // true minus sign, same width as '+' in tabular fonts
const DASH = '—';

const numberFormatters = new Map<string, Intl.NumberFormat>();

function fixed(digits: number): Intl.NumberFormat {
  const key = `f${digits}`;
  let f = numberFormatters.get(key);
  if (!f) {
    f = new Intl.NumberFormat('en-US', { minimumFractionDigits: digits, maximumFractionDigits: digits });
    numberFormatters.set(key, f);
  }
  return f;
}

function clampDigits(digits: number): number {
  return Math.min(10, Math.max(0, Math.round(digits)));
}

/** '1,234.50'. Non-finite input renders as an em dash. */
export function formatPrice(value: number | null | undefined, precision = 2): string {
  if (value == null || !Number.isFinite(value)) return DASH;
  const s = fixed(clampDigits(precision)).format(Math.abs(value));
  return value < 0 ? MINUS + s : s;
}

/** '+1.25' / '−1.25' / '0.00'. */
export function formatSigned(value: number | null | undefined, precision = 2): string {
  if (value == null || !Number.isFinite(value)) return DASH;
  const s = fixed(clampDigits(precision)).format(Math.abs(value));
  if (Number(s.replace(/,/g, '')) === 0) return s;
  return (value > 0 ? '+' : MINUS) + s;
}

/** '+1.25%' / '−0.40%'. `value` is already in percent units. */
export function formatPercent(value: number | null | undefined, digits = 2, signed = true): string {
  if (value == null || !Number.isFinite(value)) return DASH;
  return (signed ? formatSigned(value, digits) : formatPrice(value, digits)) + '%';
}

/** 1234 -> '1.23K', 5.6e9 -> '5.60B'. Values under 1000 keep up to `smallDigits` decimals. */
export function formatCompact(value: number | null | undefined, smallDigits = 0): string {
  if (value == null || !Number.isFinite(value)) return DASH;
  const abs = Math.abs(value);
  const sign = value < 0 ? MINUS : '';
  const units: [number, string][] = [
    [1e12, 'T'],
    [1e9, 'B'],
    [1e6, 'M'],
    [1e3, 'K'],
  ];
  for (const [size, suffix] of units) {
    if (abs >= size) {
      const scaled = abs / size;
      const digits = scaled >= 100 ? 1 : 2;
      return sign + fixed(digits).format(scaled) + suffix;
    }
  }
  return sign + fixed(clampDigits(smallDigits)).format(abs);
}

const CURRENCY_SYMBOLS: Record<string, string> = { USD: '$', EUR: '€', GBP: '£', JPY: '¥', CHF: 'CHF ', CAD: 'C$', AUD: 'A$', NZD: 'NZ$' };

/** '$12,345.67' / '−$250.00'. Unknown currencies render as 'XYZ 1.00'. */
export function formatMoney(value: number | null | undefined, currency = 'USD', digits = 2): string {
  if (value == null || !Number.isFinite(value)) return DASH;
  const symbol = CURRENCY_SYMBOLS[currency] ?? `${currency} `;
  const s = fixed(clampDigits(digits)).format(Math.abs(value));
  return (value < 0 ? MINUS : '') + symbol + s;
}

/** Signed money: '+$120.00' / '−$35.10'. */
export function formatMoneySigned(value: number | null | undefined, currency = 'USD', digits = 2): string {
  if (value == null || !Number.isFinite(value)) return DASH;
  const body = formatMoney(Math.abs(value), currency, digits);
  if (Number(Math.abs(value).toFixed(clampDigits(digits))) === 0) return body;
  return (value > 0 ? '+' : MINUS) + body;
}

/** Quantity with up to `precision` decimals, trailing zeros trimmed: '10', '0.25'. */
export function formatQty(value: number | null | undefined, precision = 0): string {
  if (value == null || !Number.isFinite(value)) return DASH;
  const p = clampDigits(precision);
  const f = new Intl.NumberFormat('en-US', { minimumFractionDigits: 0, maximumFractionDigits: p });
  const s = f.format(Math.abs(value));
  return value < 0 ? MINUS + s : s;
}

/** -1 | 0 | 1 with a tolerance, for choosing up/down/flat styling. */
export function direction(value: number | null | undefined, epsilon = 1e-9): -1 | 0 | 1 {
  if (value == null || !Number.isFinite(value) || Math.abs(value) <= epsilon) return 0;
  return value > 0 ? 1 : -1;
}

/* ---------- Time ---------- */

const dateFormatters = new Map<string, Intl.DateTimeFormat>();

function dtf(key: string, options: Intl.DateTimeFormatOptions): Intl.DateTimeFormat {
  let f = dateFormatters.get(key);
  if (!f) {
    f = new Intl.DateTimeFormat('en-US', options);
    dateFormatters.set(key, f);
  }
  return f;
}

/**
 * Label for a bar's open time. Intraday bars use the viewer's local time zone
 * ('Dec 10, 15:35'); daily and weekly bars are session dates and are formatted in UTC so the date
 * never shifts ('Dec 10, 2026').
 */
export function formatBarTime(time: number, interval: Interval): string {
  if (!Number.isFinite(time)) return DASH;
  if (isIntraday(interval)) {
    return dtf('intraday', { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(time);
  }
  return dtf('daily', { month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC' }).format(time);
}

/** Local wall-clock time 'HH:MM:SS'. */
export function formatClock(time: number): string {
  if (!Number.isFinite(time)) return DASH;
  return dtf('clock', { hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23' }).format(time);
}

/** Local 'Dec 10, 15:35' for order and fill timestamps. */
export function formatDateTime(time: number): string {
  if (!Number.isFinite(time)) return DASH;
  return dtf('datetime', { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(time);
}

/** Short local time-zone label for the chart footer, e.g. 'UTC+1'. */
export function localTimeZoneLabel(at: number = Date.now()): string {
  const offsetMin = -new Date(at).getTimezoneOffset();
  if (offsetMin === 0) return 'UTC';
  const sign = offsetMin > 0 ? '+' : MINUS;
  const h = Math.floor(Math.abs(offsetMin) / 60);
  const m = Math.abs(offsetMin) % 60;
  return `UTC${sign}${h}${m ? ':' + String(m).padStart(2, '0') : ''}`;
}

/** 'in 2h 15m' / 'in 40s' style duration for "market opens in…" copy. */
export function formatDuration(ms: number): string {
  if (!Number.isFinite(ms) || ms <= 0) return '0s';
  const s = Math.floor(ms / 1000);
  const d = Math.floor(s / 86400);
  const h = Math.floor((s % 86400) / 3600);
  const m = Math.floor((s % 3600) / 60);
  if (d > 0) return `${d}d ${h}h`;
  if (h > 0) return `${h}h ${m}m`;
  if (m > 0) return `${m}m`;
  return `${s}s`;
}
