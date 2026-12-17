/**
 * Checks on what a browser sends to the account service. Each returns either `{ value }` (the
 * cleaned input) or `{ error }` (a sentence for the person filling in the form).
 */

export const MAX_EMAIL_LENGTH = 254;
export const MIN_PASSWORD_LENGTH = 8;
export const MAX_PASSWORD_LENGTH = 200;
export const MAX_NAME_LENGTH = 40;
/** Most markets a profile lists. */
const MAX_MARKETS = 12;

/** Something@something.tld without spaces: enough to catch typing mistakes. No email is ever sent. */
const EMAIL_SHAPE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
/** A short lower-case identifier, e.g. 'dark', 'stocks', 'candles'. */
const TOKEN = /^[a-z][a-z0-9-]{0,23}$/;
/** An interval id, e.g. '15m', '1D'. */
const INTERVAL = /^[0-9]{1,2}[a-zA-Z]{1,2}$/;
/** A ticker as the app writes them, e.g. 'AAPL', 'BTC-PERP', 'ASML.AS', '1000PEPE-PERP'. */
const TICKER = /^[A-Z0-9][A-Z0-9._/=^-]{0,31}$/;

function isRecord(value) {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** The address trimmed and lower-cased: the form accounts are looked up by. */
export function cleanEmail(raw) {
  if (typeof raw !== 'string') return { error: 'Enter your email address.' };
  const value = raw.trim().toLowerCase();
  if (value === '') return { error: 'Enter your email address.' };
  if (value.length > MAX_EMAIL_LENGTH || !EMAIL_SHAPE.test(value)) return { error: 'Enter an email address like name@example.com.' };
  return { value };
}

export function cleanPassword(raw) {
  if (typeof raw !== 'string' || raw === '') return { error: 'Enter a password.' };
  if (raw.length < MIN_PASSWORD_LENGTH) return { error: `Use at least ${MIN_PASSWORD_LENGTH} characters.` };
  if (raw.length > MAX_PASSWORD_LENGTH) return { error: `Use at most ${MAX_PASSWORD_LENGTH} characters.` };
  return { value: raw };
}

export function cleanName(raw) {
  if (typeof raw !== 'string') return { error: 'Enter your name.' };
  // Control characters out, runs of white space down to one space.
  const value = raw.replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim();
  if (value === '') return { error: 'Enter your name.' };
  if (value.length > MAX_NAME_LENGTH) return { error: `Use at most ${MAX_NAME_LENGTH} characters.` };
  return { value };
}

function token(raw) {
  return typeof raw === 'string' && TOKEN.test(raw) ? raw : undefined;
}

/**
 * A profile's preferences, kept to their known shape: `theme`, `palette`, `markets` and
 * `chart` (`symbol`, `interval`, `chartType`). The service does not know the app's lists of
 * themes, markets or chart types (the app checks those when it reads a profile); it only makes
 * sure every field is a short, harmless string, so nothing else can be stored in a profile.
 * Fields that are missing or malformed are left out.
 */
export function cleanPreferences(raw) {
  const out = {};
  if (!isRecord(raw)) return out;
  const theme = token(raw.theme);
  if (theme) out.theme = theme;
  const palette = token(raw.palette);
  if (palette) out.palette = palette;
  if (Array.isArray(raw.markets)) {
    const markets = [];
    for (const entry of raw.markets) {
      const id = token(entry);
      if (id && !markets.includes(id) && markets.length < MAX_MARKETS) markets.push(id);
    }
    out.markets = markets;
  }
  if (isRecord(raw.chart)) {
    const chart = {};
    if (typeof raw.chart.symbol === 'string' && TICKER.test(raw.chart.symbol.trim().toUpperCase())) chart.symbol = raw.chart.symbol.trim().toUpperCase();
    if (typeof raw.chart.interval === 'string' && INTERVAL.test(raw.chart.interval)) chart.interval = raw.chart.interval;
    const chartType = token(raw.chart.chartType);
    if (chartType) chart.chartType = chartType;
    if (Object.keys(chart).length > 0) out.chart = chart;
  }
  return out;
}
