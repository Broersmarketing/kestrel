/**
 * Yahoo Finance request paths and response parsing. Pure: no network, no caches.
 *
 * Yahoo's chart API is unofficial and undocumented; everything here is defensive about missing
 * fields, null gaps and the extra "latest trade" point it appends to a series.
 */
import type { Candle, Interval } from '../types';
import { INTERVAL_MS, isIntraday } from '../types';
import { DataError } from './transport';

const DAY_MS = 86_400_000;

const YAHOO_INTERVAL: Record<Interval, string> = {
  '1m': '1m',
  '5m': '5m',
  '15m': '15m',
  '1h': '1h',
  '4h': '4h',
  '1D': '1d',
  '1W': '1wk',
};

/** Chart request for bars between two instants (unix ms). */
export function chartPath(yahooSymbol: string, interval: Interval, fromMs: number, toMs: number): string {
  const from = Math.max(0, Math.floor(fromMs / 1000));
  const to = Math.max(from + 1, Math.ceil(toMs / 1000));
  return `/v8/finance/chart/${encodeURIComponent(yahooSymbol)}?interval=${YAHOO_INTERVAL[interval]}&period1=${from}&period2=${to}&includePrePost=false&events=`;
}

/** Chart request for a named look-back range such as '1y'. */
export function chartRangePath(yahooSymbol: string, interval: Interval, range: string): string {
  return `/v8/finance/chart/${encodeURIComponent(yahooSymbol)}?interval=${YAHOO_INTERVAL[interval]}&range=${range}&includePrePost=false&events=`;
}

/** Batched request for the latest session of several symbols (closing prices every five minutes). */
export function sparkPath(yahooSymbols: readonly string[]): string {
  return `/v8/finance/spark?symbols=${yahooSymbols.map(encodeURIComponent).join(',')}&range=1d&interval=5m`;
}

/** The parts of a chart response's metadata the app uses. Every field may be missing. */
export interface ChartMeta {
  /** Seconds to add to UTC to get exchange-local time. */
  gmtoffset: number;
  regularMarketPrice: number | null;
  /** Time of the last trade, unix ms. */
  regularMarketTime: number | null;
  dayHigh: number | null;
  dayLow: number | null;
  dayVolume: number | null;
  week52High: number | null;
  week52Low: number | null;
  /** First date with data, unix ms. */
  firstTradeDate: number | null;
  /** Start and end of the current (or next) regular session, unix ms. */
  regularStart: number | null;
  regularEnd: number | null;
}

type Json = Record<string, unknown>;

function isObject(value: unknown): value is Json {
  return typeof value === 'object' && value !== null;
}

function num(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) ? value : null;
}

function roundTo(value: number, precision: number): number {
  const factor = 10 ** precision;
  return Math.round(value * factor) / factor;
}

function utcMidnight(ms: number): number {
  return Math.floor(ms / DAY_MS) * DAY_MS;
}

/** Monday 00:00 UTC of the week that contains `ms`. */
function utcMonday(ms: number): number {
  const day = utcMidnight(ms);
  const weekday = new Date(day).getUTCDay(); // 0 = Sunday
  return day - ((weekday + 6) % 7) * DAY_MS;
}

function parseMeta(raw: unknown): ChartMeta {
  const meta = isObject(raw) ? raw : {};
  const period = isObject(meta.currentTradingPeriod) && isObject(meta.currentTradingPeriod.regular) ? meta.currentTradingPeriod.regular : {};
  const seconds = (value: unknown): number | null => {
    const n = num(value);
    return n === null ? null : n * 1000;
  };
  return {
    gmtoffset: num(meta.gmtoffset) ?? 0,
    regularMarketPrice: num(meta.regularMarketPrice),
    regularMarketTime: seconds(meta.regularMarketTime),
    dayHigh: num(meta.regularMarketDayHigh),
    dayLow: num(meta.regularMarketDayLow),
    dayVolume: num(meta.regularMarketVolume),
    week52High: num(meta.fiftyTwoWeekHigh),
    week52Low: num(meta.fiftyTwoWeekLow),
    firstTradeDate: seconds(meta.firstTradeDate),
    regularStart: seconds(period.start),
    regularEnd: seconds(period.end),
  };
}

/** Result of {@link parseChart}. */
export interface ParsedChart {
  /** Ascending, unique times, prices rounded to the symbol's precision. */
  candles: Candle[];
  meta: ChartMeta;
}

/**
 * Turns a chart response into candles.
 *
 *  - Bars with a missing open, high, low or close (Yahoo uses null for gaps) are dropped.
 *  - Intraday bars keep Yahoo's bar-open timestamps. Daily bars are labelled 00:00 UTC of their
 *    exchange-local session date and weekly bars 00:00 UTC of that week's Monday, so dates never
 *    shift with the viewer's time zone.
 *  - Yahoo appends the latest trade as an extra point. It is folded into the bar it belongs to, or
 *    becomes the forming bar when it starts a new one.
 *
 * A response that says there is no data for the window yields an empty list. Any other error in
 * the response throws a {@link DataError}.
 */
export function parseChart(json: unknown, interval: Interval, pricePrecision: number): ParsedChart {
  const chart = isObject(json) && isObject(json.chart) ? json.chart : null;
  if (!chart) throw new DataError('server', 'The market data service sent an unexpected response.');
  if (isObject(chart.error)) {
    const description = typeof chart.error.description === 'string' ? chart.error.description : 'The request was rejected.';
    if (/no data found/i.test(description)) return { candles: [], meta: parseMeta(null) };
    throw new DataError(chart.error.code === 'Not Found' ? 'not-found' : 'request', description);
  }
  const result = Array.isArray(chart.result) && isObject(chart.result[0]) ? chart.result[0] : null;
  if (!result) return { candles: [], meta: parseMeta(null) };

  const meta = parseMeta(result.meta);
  const timestamps = Array.isArray(result.timestamp) ? (result.timestamp as unknown[]) : [];
  const indicators = isObject(result.indicators) ? result.indicators : {};
  const quote = Array.isArray(indicators.quote) && isObject(indicators.quote[0]) ? indicators.quote[0] : {};
  const column = (key: string): unknown[] => (Array.isArray(quote[key]) ? (quote[key] as unknown[]) : []);
  const opens = column('open');
  const highs = column('high');
  const lows = column('low');
  const closes = column('close');
  const volumes = column('volume');

  const intraday = isIntraday(interval);
  const step = INTERVAL_MS[interval];
  const offsetMs = meta.gmtoffset * 1000;
  const candles: Candle[] = [];
  const count = timestamps.length;

  for (let i = 0; i < count; i += 1) {
    const ts = num(timestamps[i]);
    const open = num(opens[i]);
    const high = num(highs[i]);
    const low = num(lows[i]);
    const close = num(closes[i]);
    if (ts === null || open === null || high === null || low === null || close === null) continue;
    const volume = Math.max(0, num(volumes[i]) ?? 0);
    const rawMs = ts * 1000;
    const previous = candles[candles.length - 1];

    let time: number;
    if (!intraday) {
      time = interval === '1W' ? utcMonday(rawMs + offsetMs) : utcMidnight(rawMs + offsetMs);
    } else {
      time = rawMs;
      if (previous && i === count - 1) {
        // The trailing "latest trade" point.
        const gap = rawMs - previous.time;
        const isClosingPrint = meta.regularEnd !== null && (((rawMs - meta.regularEnd) % DAY_MS) + DAY_MS) % DAY_MS === 0;
        if (gap < step || (isClosingPrint && gap <= step)) time = previous.time;
        else if (ts % 60 !== 0) time = previous.time + Math.floor(gap / step) * step;
      }
    }

    const bar: Candle = {
      time,
      open: roundTo(open, pricePrecision),
      high: roundTo(Math.max(high, open, close), pricePrecision),
      low: roundTo(Math.min(low, open, close), pricePrecision),
      close: roundTo(close, pricePrecision),
      volume,
    };

    if (previous && time <= previous.time) {
      // Same bar reported twice (or the latest trade folded in): keep the first open, widen the
      // range, take the newest close.
      previous.high = Math.max(previous.high, bar.high);
      previous.low = Math.min(previous.low, bar.low);
      previous.close = bar.close;
      previous.volume = intraday ? previous.volume + bar.volume : Math.max(previous.volume, bar.volume);
      continue;
    }
    candles.push(bar);
  }
  return { candles, meta };
}

/**
 * Corrects the closing prices of daily currency-pair bars, in place.
 *
 * Yahoo's daily bars for currency pairs carry a "close" that is not the day's last trade: it is
 * nearly the day's opening price, while its intraday bars and quotes are right. A currency pair
 * trades around the clock, so one day's close is the next day's open; each completed bar therefore
 * takes the following bar's open as its close (and its range is widened to contain it). The newest
 * bar keeps its own close, which is the latest trade. Across a weekend the correction includes the
 * weekend gap. Applying it twice changes nothing.
 */
export function repairDailyForexCloses(candles: Candle[]): Candle[] {
  for (let i = 0; i < candles.length - 1; i += 1) {
    const bar = candles[i];
    const close = candles[i + 1].open;
    if (bar.close === close) continue;
    bar.close = close;
    if (close > bar.high) bar.high = close;
    if (close < bar.low) bar.low = close;
  }
  return candles;
}

/** One symbol of a spark response. */
export interface ParsedSpark {
  /** Latest price. */
  price: number;
  /** Time of that price, unix ms. */
  time: number;
  /** Close of the previous session. */
  previousClose: number;
  /** Closing prices of the latest session, oldest first. */
  closes: number[];
  /** Start and end of the session those prices belong to, unix ms. */
  start: number | null;
  end: number | null;
}

/** Parses a spark response into one entry per Yahoo ticker. Symbols without usable prices are omitted. */
export function parseSpark(json: unknown): Map<string, ParsedSpark> {
  const out = new Map<string, ParsedSpark>();
  if (!isObject(json)) return out;
  for (const [ticker, raw] of Object.entries(json)) {
    if (!isObject(raw)) continue;
    const timestamps = Array.isArray(raw.timestamp) ? (raw.timestamp as unknown[]) : [];
    const values = Array.isArray(raw.close) ? (raw.close as unknown[]) : [];
    const closes: number[] = [];
    let price: number | null = null;
    let time: number | null = null;
    for (let i = 0; i < values.length; i += 1) {
      const value = num(values[i]);
      if (value === null) continue;
      closes.push(value);
      price = value;
      time = (num(timestamps[i]) ?? 0) * 1000;
    }
    const previousClose = num(raw.previousClose) ?? num(raw.chartPreviousClose);
    if (price === null || time === null || previousClose === null || previousClose <= 0) continue;
    const start = num(raw.start);
    const end = num(raw.end);
    out.set(ticker, {
      price,
      time,
      previousClose,
      closes,
      start: start === null ? null : start * 1000,
      end: end === null ? null : end * 1000,
    });
  }
  return out;
}

/** Search request for tickers and names worldwide (Yahoo Finance's own search box). */
export function searchPath(query: string, count = 20): string {
  return `/v1/finance/search?q=${encodeURIComponent(query)}&quotesCount=${count}&newsCount=0&listsCount=0&enableFuzzyQuery=false`;
}

/** One listing a search found. */
export interface SearchHit {
  /** Yahoo's ticker, e.g. 'ASML.AS'. */
  ticker: string;
  name: string;
  /** Yahoo's exchange code, e.g. 'AMS'. */
  exchange: string;
  kind: 'stock' | 'etf';
  /** Sector of a company, when Yahoo knows it. */
  sector: string | null;
}

/** The shares and funds of a search response, in Yahoo's order. Other kinds (options, futures, funds) are left out. */
export function parseSearch(json: unknown): SearchHit[] {
  const quotes = isObject(json) && Array.isArray(json.quotes) ? (json.quotes as unknown[]) : [];
  const out: SearchHit[] = [];
  for (const raw of quotes) {
    if (!isObject(raw)) continue;
    const kind = raw.quoteType === 'EQUITY' ? 'stock' : raw.quoteType === 'ETF' ? 'etf' : null;
    const ticker = typeof raw.symbol === 'string' ? raw.symbol.trim() : '';
    const exchange = typeof raw.exchange === 'string' ? raw.exchange : '';
    if (!kind || ticker === '' || exchange === '') continue;
    const text = (value: unknown): string => (typeof value === 'string' ? value.replace(/\s+/g, ' ').trim() : '');
    const name = text(raw.longname) || text(raw.shortname) || ticker;
    const sector = text(raw.sectorDisp) || text(raw.sector);
    out.push({ ticker, name, exchange, kind, sector: sector === '' ? null : sector });
  }
  return out;
}

/** What a chart response says about a listing: its currency and the decimals its prices use. */
export interface ListingFacts {
  currency: string | null;
  /** Decimals Yahoo shows prices with. */
  priceHint: number | null;
  exchange: string | null;
}

/** The listing facts in a chart response's metadata. */
export function parseListingFacts(json: unknown): ListingFacts {
  const chart = isObject(json) && isObject(json.chart) ? json.chart : null;
  const result = chart && Array.isArray(chart.result) && isObject(chart.result[0]) ? chart.result[0] : null;
  const meta = result && isObject(result.meta) ? result.meta : {};
  const hint = num(meta.priceHint);
  return {
    currency: typeof meta.currency === 'string' && /^[A-Za-z]{3}$/.test(meta.currency) ? meta.currency : null,
    priceHint: hint !== null && hint >= 0 && hint <= 6 ? Math.round(hint) : null,
    exchange: typeof meta.exchangeName === 'string' ? meta.exchangeName : null,
  };
}
