/**
 * Test support for the market-data layer: a stand-in for the Yahoo Finance and Binance APIs, and
 * (`installFakeStream`) for Binance's WebSocket stream.
 *
 * `installFakeSources()` replaces the network transport with a generator that answers Yahoo chart,
 * spark and search requests and Binance klines and premium-index requests, each in its provider's
 * response format, with deterministic prices (a smooth function of symbol and time). The real
 * parsing, caching, paging and polling code therefore runs in tests without a network. Nothing in
 * here is used by the application.
 */
import type { Candle, DataSourceId, Interval } from '../../types';
import { INTERVAL_MS, isIntraday } from '../../types';
import { KLINE_LIMITS, klineStreamName, markPriceStreamName, parseKlines } from '../binance';
import { resetDataCaches } from '../index';
import { getQuote } from '../quotes';
import { runTasksNow, setPollingEnabled } from '../scheduler';
import { getHistoryStart } from '../series';
import { isMarketOpen } from '../sessions';
import { setStreamSocketFactory } from '../stream';
import type { StreamSocket, StreamSource } from '../stream';
import { DataError, setDataTransport, sourceOfPath } from '../transport';
import type { DataErrorKind } from '../transport';
import { findInstrumentByTicker, isGeneratedUsListing, listSymbols, findInstrument, requireInstrument } from '../universe';
import type { Instrument } from '../universe';
import { parseChart, repairDailyForexCloses } from '../yahoo';

/** Thursday 10 December 2026, 11:00 in New York: US stocks, forex and crypto are all open. */
export const NOW_OPEN = Date.UTC(2026, 11, 10, 16, 0, 0);
/** Saturday 12 December 2026, noon UTC: only crypto is open. */
export const NOW_WEEKEND = Date.UTC(2026, 11, 12, 12, 0, 0);
/** The fake Yahoo source has no data before this instant. */
export const FAKE_HISTORY_START = Date.UTC(2010, 0, 1);
/** The fake Binance contracts were all listed at this instant. */
export const FAKE_PERP_START = Date.UTC(2025, 0, 1);

const MINUTE = 60_000;
const HOUR = 3_600_000;
const DAY = 86_400_000;
const US_SESSION_MS = 6.5 * HOUR;

const YAHOO_TO_INTERVAL: Record<string, Interval> = { '1m': '1m', '5m': '5m', '15m': '15m', '1h': '1h', '4h': '4h', '1d': '1D', '1wk': '1W' };
const BINANCE_TO_INTERVAL: Record<string, Interval> = { '1m': '1m', '5m': '5m', '15m': '15m', '1h': '1h', '4h': '4h', '1d': '1D', '1w': '1W' };

interface RawBar {
  /** Bar timestamp as Yahoo reports it (unix ms). */
  ts: number;
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number;
}

function hash(text: string): number {
  let h = 2166136261;
  for (let i = 0; i < text.length; i += 1) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

function basePrice(instrument: Instrument): number {
  const seed = hash(instrument.ticker);
  if (instrument.assetClass === 'forex') return 0.8 + (seed % 100) / 100;
  if (instrument.assetClass === 'crypto' || instrument.assetClass === 'perp') return 20_000 + (seed % 50_000);
  return 50 + (seed % 400);
}

/** The fake price of `instrument` at `time`: smooth, positive and deterministic. */
export function fakePrice(instrument: Instrument, time: number): number {
  const phase = hash(instrument.ticker) % 7;
  const wave =
    0.08 * Math.sin(time / (40 * DAY) + phase) +
    0.02 * Math.sin(time / (3 * DAY) + 1) +
    0.005 * Math.sin(time / (2 * HOUR) + 2) +
    0.004 * Math.sin(time / MINUTE);
  return basePrice(instrument) * (1 + wave);
}

function utcMidnight(time: number): number {
  return Math.floor(time / DAY) * DAY;
}

/** The first instant the fake source has data for `instrument`. */
function historyStart(instrument: Instrument): number {
  return instrument.source === 'yahoo' ? FAKE_HISTORY_START : FAKE_PERP_START;
}

/** Open of the US regular session on the UTC day starting at `day`, or null on a weekend. */
function usOpen(day: number): number | null {
  if (isMarketOpen('us-equity', day + 13.5 * HOUR)) return day + 13.5 * HOUR;
  if (isMarketOpen('us-equity', day + 14.5 * HOUR)) return day + 14.5 * HOUR;
  return null;
}

function makeBar(instrument: Instrument, ts: number, start: number, end: number, now: number): RawBar {
  const open = fakePrice(instrument, start);
  const close = fakePrice(instrument, Math.min(end, now));
  const wick = basePrice(instrument) * 0.0004 * (1 + (hash(`${instrument.ticker}${start}`) % 5));
  return {
    ts,
    open,
    high: Math.max(open, close) + wick,
    low: Math.min(open, close) - wick,
    close,
    volume: instrument.assetClass === 'forex' ? 0 : 1000 * (1 + (hash(`v${instrument.ticker}${start}`) % 50)),
  };
}

/** Every bar of the fake source whose timestamp lies in [from, to) and that has started by `now`. */
function generate(instrument: Instrument, interval: Interval, from: number, to: number, now: number): RawBar[] {
  const out: RawBar[] = [];
  const step = INTERVAL_MS[interval];
  const first = historyStart(instrument);
  const lo = Math.max(from, first);
  const hi = Math.min(to, now + 1);
  const session = instrument.session;

  if (interval === '1D' || interval === '1W') {
    let week: RawBar | null = null;
    let weekKey = -1;
    const firstDay = interval === '1W' ? utcMidnight(lo) - 7 * DAY : utcMidnight(lo);
    for (let day = Math.max(utcMidnight(first), firstDay); day < hi; day += DAY) {
      let start: number | null;
      let end: number;
      if (session === 'us-equity') {
        start = usOpen(day);
        end = (start ?? day) + US_SESSION_MS;
      } else if (session === 'fx') {
        const weekday = new Date(day).getUTCDay();
        start = weekday >= 1 && weekday <= 5 ? day : null;
        end = day + DAY;
      } else {
        start = day;
        end = day + DAY;
      }
      if (start === null || start > now) continue;
      const bar = makeBar(instrument, start, start, end, now);
      if (interval === '1D') {
        if (start >= lo && start < hi) out.push(bar);
        continue;
      }
      const key = Math.floor((day - 4 * DAY) / (7 * DAY)); // weeks starting on Monday
      if (week === null || key !== weekKey) {
        if (week !== null && week.ts >= lo && week.ts < hi) out.push(week);
        week = { ...bar };
        weekKey = key;
      } else {
        week.high = Math.max(week.high, bar.high);
        week.low = Math.min(week.low, bar.low);
        week.close = bar.close;
        week.volume += bar.volume;
      }
    }
    if (week !== null && week.ts >= lo && week.ts < hi) out.push(week);
    return out;
  }

  if (session === 'us-equity') {
    for (let day = utcMidnight(lo); day < hi; day += DAY) {
      const open = usOpen(day);
      if (open === null) continue;
      for (let t = open; t < open + US_SESSION_MS; t += step) {
        if (t >= lo && t < hi && t <= now) out.push(makeBar(instrument, t, t, Math.min(t + step, open + US_SESSION_MS), now));
      }
    }
    return out;
  }

  for (let t = Math.ceil(lo / step) * step; t < hi; t += step) {
    if (t > now) break;
    if (session === 'fx' && !isMarketOpen('fx', t)) continue;
    out.push(makeBar(instrument, t, t, t + step, now));
  }
  return out;
}

/** Start and end of the latest regular session at `now`, as the spark and chart metadata report it. */
function latestSession(instrument: Instrument, now: number): { start: number; end: number } {
  const today = utcMidnight(now);
  if (instrument.session === 'crypto') return { start: today, end: today + DAY };
  if (instrument.session === 'fx') {
    if (isMarketOpen('fx', now)) return { start: today, end: today + DAY };
    let last = Math.floor(now / (30 * MINUTE)) * 30 * MINUTE;
    while (!isMarketOpen('fx', last)) last -= 30 * MINUTE;
    return { start: utcMidnight(last), end: last + 30 * MINUTE };
  }
  for (let day = today; day > today - 10 * DAY; day -= DAY) {
    const open = usOpen(day);
    if (open !== null && open <= now) return { start: open, end: open + US_SESSION_MS };
  }
  return { start: today, end: today };
}

function gmtOffsetSeconds(instrument: Instrument, now: number): number {
  if (instrument.session !== 'us-equity') return 0;
  const { start } = latestSession(instrument, now);
  return (9.5 * HOUR - (start - utcMidnight(start))) / 1000;
}

function chartJson(instrument: Instrument, interval: Interval, from: number, to: number, now: number): unknown {
  const bars = generate(instrument, interval, from, to, now);
  const session = latestSession(instrument, now);
  const lastTrade = Math.min(now, session.end);
  return {
    chart: {
      result: [
        {
          meta: {
            symbol: instrument.ticker,
            gmtoffset: gmtOffsetSeconds(instrument, now),
            regularMarketPrice: fakePrice(instrument, lastTrade),
            regularMarketTime: Math.floor(lastTrade / 1000),
            firstTradeDate: FAKE_HISTORY_START / 1000,
            currentTradingPeriod: { regular: { start: session.start / 1000, end: session.end / 1000 } },
            currency: Object.hasOwn(FAKE_LISTING_FACTS, instrument.ticker) ? FAKE_LISTING_FACTS[instrument.ticker].currency : instrument.currency,
            priceHint: FAKE_LISTING_FACTS[instrument.ticker]?.priceHint ?? instrument.pricePrecision,
          },
          timestamp: bars.map((bar) => bar.ts / 1000),
          indicators: {
            quote: [
              {
                open: bars.map((bar) => bar.open),
                high: bars.map((bar) => bar.high),
                low: bars.map((bar) => bar.low),
                close: bars.map((bar) => bar.close),
                volume: bars.map((bar) => bar.volume),
              },
            ],
          },
        },
      ],
      error: null,
    },
  };
}

function sparkJson(instruments: readonly Instrument[], now: number): unknown {
  const out: Record<string, unknown> = {};
  for (const instrument of instruments) {
    const session = latestSession(instrument, now);
    const timestamps: number[] = [];
    const closes: number[] = [];
    for (let t = session.start; t < session.end && t <= now; t += 5 * MINUTE) {
      timestamps.push(t / 1000);
      closes.push(fakePrice(instrument, Math.min(t + 5 * MINUTE, now, session.end)));
    }
    // Like Yahoo, end with the latest trade at its own time.
    const lastTrade = Math.min(now, session.end);
    if (timestamps.length > 0 && lastTrade > timestamps[timestamps.length - 1] * 1000) {
      timestamps.push(Math.floor(lastTrade / 1000));
      closes.push(fakePrice(instrument, lastTrade));
    }
    out[instrument.ticker] = {
      symbol: instrument.ticker,
      timestamp: timestamps,
      close: closes,
      previousClose: fakePrice(instrument, session.start - HOUR),
      start: session.start / 1000,
      end: session.end / 1000,
    };
  }
  return out;
}

const RANGE_DAYS: Record<string, number> = { '1d': 1, '5d': 5, '1mo': 30, '3mo': 91, '6mo': 182, '1y': 365, '2y': 730, '5y': 1826, '10y': 3652 };

function bySourceTicker(source: DataSourceId, ticker: string): Instrument | undefined {
  return findInstrumentByTicker(source, ticker);
}

const byYahooTicker = (ticker: string): Instrument | undefined => bySourceTicker('yahoo', ticker);

/** Bars the fake Binance serves for a klines request, with the real API's paging rules. */
function binanceBars(instrument: Instrument, interval: Interval, params: URLSearchParams, now: number): RawBar[] {
  const step = INTERVAL_MS[interval];
  const limit = Math.min(KLINE_LIMITS[instrument.source === 'binance-spot' ? 'spot' : 'futures'], Math.max(1, Number(params.get('limit') ?? 500)));
  const end = params.has('endTime') ? Number(params.get('endTime')) : now;
  if (params.has('startTime')) {
    // Ascending from startTime, at most `limit` bars.
    const start = Number(params.get('startTime'));
    return generate(instrument, interval, start, Math.min(end + 1, start + (limit + 2) * step), now).slice(0, limit);
  }
  // The `limit` bars up to endTime (or now).
  return generate(instrument, interval, end - (limit + 2) * step, end + 1, now).slice(-limit);
}

function klineRows(instrument: Instrument, interval: Interval, bars: readonly RawBar[]): unknown[] {
  const step = INTERVAL_MS[interval];
  const price = (value: number): string => value.toFixed(instrument.pricePrecision);
  return bars.map((bar) => [
    bar.ts,
    price(bar.open),
    price(bar.high),
    price(bar.low),
    price(bar.close),
    bar.volume.toFixed(3),
    bar.ts + step - 1,
    (bar.volume * bar.close).toFixed(5),
    100,
    '0',
    '0',
    '0',
  ]);
}

/** The fake funding rate of every contract: 0.01 % per period. */
export const FAKE_FUNDING_RATE = 0.0001;

/** Fake market activity of every contract: open interest, splits and taker volume. */
export const FAKE_OPEN_INTEREST = 1_000;
/** Open interest a day ago in the fake, so the 24-hour change is +25 %. */
export const FAKE_OPEN_INTEREST_DAY_AGO = 800;
export const FAKE_TRADES_24H = 123_456;
/** Funding payments of the fake: every 8 hours, alternating 0.01 % and -0.005 %. */
export const FAKE_FUNDING_RATES = [0.0001, -0.00005] as const;

function answerBinanceStats(instrument: Instrument, url: URL, now: number): unknown {
  const last = fakePrice(instrument, now);
  const hourStart = Math.floor(now / HOUR) * HOUR;
  switch (url.pathname) {
    case '/fapi/v1/ticker/24hr':
      return { symbol: instrument.ticker, lastPrice: last.toFixed(instrument.pricePrecision), quoteVolume: (last * 50_000).toFixed(2), count: FAKE_TRADES_24H };
    case '/fapi/v1/openInterest':
      return { symbol: instrument.ticker, openInterest: FAKE_OPEN_INTEREST.toFixed(3), time: now };
    case '/futures/data/openInterestHist': {
      const limit = Number(url.searchParams.get('limit') ?? 30);
      return Array.from({ length: limit }, (_, i) => {
        const time = hourStart - (limit - 1 - i) * HOUR;
        const value = time <= now - 24 * HOUR + HOUR / 2 ? FAKE_OPEN_INTEREST_DAY_AGO : FAKE_OPEN_INTEREST;
        return { symbol: instrument.ticker, sumOpenInterest: value.toFixed(8), sumOpenInterestValue: (value * last).toFixed(8), timestamp: time };
      });
    }
    case '/futures/data/globalLongShortAccountRatio':
      return [{ symbol: instrument.ticker, longAccount: '0.6000', shortAccount: '0.4000', longShortRatio: '1.5000', timestamp: hourStart }];
    case '/futures/data/topLongShortPositionRatio':
      return [{ symbol: instrument.ticker, longAccount: '0.4000', shortAccount: '0.6000', longShortRatio: '0.6667', timestamp: hourStart }];
    case '/futures/data/takerlongshortRatio':
      return Array.from({ length: Number(url.searchParams.get('limit') ?? 30) }, (_, i) => ({
        buySellRatio: '1.2500',
        buyVol: '125.0000',
        sellVol: '100.0000',
        timestamp: hourStart - (i + 1) * HOUR,
      }));
    case '/fapi/v1/fundingRate': {
      const start = Number(url.searchParams.get('startTime') ?? now - 7 * DAY);
      const rows: unknown[] = [];
      for (let time = Math.ceil(start / (8 * HOUR)) * 8 * HOUR, i = 0; time <= now; time += 8 * HOUR, i += 1) {
        rows.push({ symbol: instrument.ticker, fundingTime: time, fundingRate: FAKE_FUNDING_RATES[i % 2].toFixed(8), markPrice: last.toFixed(8) });
      }
      return rows;
    }
    default:
      return undefined;
  }
}

/** Binance spot: candlesticks only, in the same shape as the futures ones. */
function answerBinanceSpot(url: URL, now: number): unknown {
  const instrument = bySourceTicker('binance-spot', url.searchParams.get('symbol') ?? '');
  if (!instrument) throw new DataError('request', 'Invalid symbol.');
  const interval = BINANCE_TO_INTERVAL[url.searchParams.get('interval') ?? ''];
  if (url.pathname !== '/api/v3/klines' || !interval) throw new DataError('request', 'Invalid interval.');
  return klineRows(instrument, interval, binanceBars(instrument, interval, url.searchParams, now));
}

function answerBinance(url: URL, now: number): unknown {
  const instrument = bySourceTicker('binance', url.searchParams.get('symbol') ?? '');
  if (!instrument) throw new DataError('request', 'Invalid symbol.');
  const stats = answerBinanceStats(instrument, url, now);
  if (stats !== undefined) return stats;
  if (url.pathname === '/fapi/v1/premiumIndex') {
    const last = fakePrice(instrument, now);
    return {
      symbol: instrument.ticker,
      markPrice: (last * 1.0002).toFixed(8),
      indexPrice: (last * 1.0005).toFixed(8),
      estimatedSettlePrice: (last * 1.0005).toFixed(8),
      lastFundingRate: FAKE_FUNDING_RATE.toFixed(8),
      interestRate: '0.00010000',
      nextFundingTime: (Math.floor(now / (8 * HOUR)) + 1) * 8 * HOUR,
      time: now,
    };
  }
  const interval = BINANCE_TO_INTERVAL[url.searchParams.get('interval') ?? ''];
  if (url.pathname !== '/fapi/v1/klines' || !interval) throw new DataError('request', 'Invalid interval.');
  return klineRows(instrument, interval, binanceBars(instrument, interval, url.searchParams, now));
}

/**
 * The listings the fake Yahoo search knows, in Yahoo's search format: a few on exchanges outside
 * the US, and one US listing (which the worldwide search must leave out).
 */
export const FAKE_SEARCH_LISTINGS: readonly Record<string, string>[] = [
  { symbol: 'ASML', longname: 'ASML Holding N.V.', exchange: 'NMS', quoteType: 'EQUITY', sector: 'Technology' },
  { symbol: 'ASML.AS', longname: 'ASML Holding N.V.', exchange: 'AMS', quoteType: 'EQUITY', sector: 'Technology' },
  { symbol: 'CSPX.L', longname: 'iShares Core S&P 500 UCITS ETF USD (Acc)', exchange: 'LSE', quoteType: 'ETF' },
  { symbol: 'SAP.DE', longname: 'SAP SE', exchange: 'GER', quoteType: 'EQUITY', sector: 'Technology' },
  { symbol: 'SIE.F', longname: 'Siemens Aktiengesellschaft', exchange: 'FRA', quoteType: 'EQUITY', sector: 'Industrials' },
  { symbol: 'SHEL.L', longname: 'Shell plc', exchange: 'LSE', quoteType: 'EQUITY', sector: 'Energy' },
  { symbol: '7203.T', longname: 'Toyota Motor Corporation', exchange: 'JPX', quoteType: 'EQUITY', sector: 'Consumer Cyclical' },
  { symbol: 'TD.TO', longname: 'The Toronto-Dominion Bank', exchange: 'TOR', quoteType: 'EQUITY', sector: 'Financial Services' },
  { symbol: 'AMZ.DE', longname: 'Amazon.com, Inc.', exchange: 'GER', quoteType: 'EQUITY', sector: 'Consumer Cyclical' },
  { symbol: 'JNJ.DE', longname: 'Johnson & Johnson', exchange: 'GER', quoteType: 'EQUITY', sector: 'Healthcare' },
  { symbol: 'NOVO-B.CO', longname: 'Novo Nordisk A/S', exchange: 'CPH', quoteType: 'EQUITY', sector: 'Healthcare' },
  { symbol: 'ASMLF', longname: 'ASML Holding N.V.', exchange: 'PNK', quoteType: 'EQUITY', sector: 'Technology' },
];

/**
 * What the fake chart metadata reports for listings whose currency or decimals differ from what the
 * search implies: CSPX trades in US dollars on the London Stock Exchange, not in pence (as Yahoo Finance reports it),
 * Toyota is quoted to one decimal, not two, and the answer for Novo Nordisk names no currency at all.
 */
export const FAKE_LISTING_FACTS: Readonly<Record<string, { currency: string | null; priceHint: number }>> = {
  'CSPX.L': { currency: 'USD', priceHint: 2 },
  '7203.T': { currency: 'JPY', priceHint: 1 },
  'NOVO-B.CO': { currency: null, priceHint: 1 },
};

function searchJson(query: string): unknown {
  const text = query.toLowerCase();
  const quotes = FAKE_SEARCH_LISTINGS.filter((listing) => listing.symbol.toLowerCase().includes(text) || listing.longname.toLowerCase().includes(text));
  return { explains: [], count: quotes.length, quotes, news: [] };
}

function answer(path: string, now: number): unknown {
  const url = new URL(path, 'http://fake.invalid');
  if (sourceOfPath(path) === 'binance') return answerBinance(url, now);
  if (sourceOfPath(path) === 'binance-spot') return answerBinanceSpot(url, now);
  if (url.pathname === '/v1/finance/search') return searchJson(url.searchParams.get('q') ?? '');
  if (url.pathname === '/v8/finance/spark') {
    const tickers = (url.searchParams.get('symbols') ?? '').split(',').filter(Boolean);
    return sparkJson(tickers.map(byYahooTicker).filter((instrument): instrument is Instrument => instrument !== undefined), now);
  }
  const match = /^\/v8\/finance\/chart\/(.+)$/.exec(url.pathname);
  const instrument = match ? byYahooTicker(decodeURIComponent(match[1])) : undefined;
  const interval = YAHOO_TO_INTERVAL[url.searchParams.get('interval') ?? ''];
  if (!instrument || !interval) {
    return { chart: { result: null, error: { code: 'Not Found', description: 'No data found, symbol may be delisted' } } };
  }
  const range = url.searchParams.get('range');
  const from = range ? now - (RANGE_DAYS[range] ?? 365) * DAY : Number(url.searchParams.get('period1')) * 1000;
  const to = range ? now + MINUTE : Number(url.searchParams.get('period2')) * 1000;
  return chartJson(instrument, interval, from, to, now);
}

/** Handle on the installed fake sources. */
export interface FakeSources {
  /** Every path requested so far, in order ('/fapi/...' paths are Binance, the rest Yahoo Finance). */
  readonly requests: string[];
  /**
   * Makes every request (or only those to `source`) fail with this kind of error; null restores
   * normal answers.
   */
  failWith(kind: DataErrorKind | null, source?: DataSourceId): void;
  /** Removes the fake transport and clears every cache, and forgets symbols the worldwide search added. */
  uninstall(): void;
}

/**
 * Replaces the network with the fake sources and clears every cache. The fake reads the clock
 * (`Date.now()`) on every request, so tests control "now" with fake timers. Automatic polling
 * stays off unless `polling` is true; use `runTasksNow()` to poll by hand.
 */
export function installFakeSources(options: { polling?: boolean } = {}): FakeSources {
  const failures: Record<DataSourceId, DataErrorKind | null> = { yahoo: null, binance: null, 'binance-spot': null };
  const requests: string[] = [];
  resetDataCaches({ instruments: true });
  setDataTransport(async (path) => {
    requests.push(path);
    const failure = failures[sourceOfPath(path)];
    if (failure !== null) throw new DataError(failure, `Fake ${failure} failure.`);
    return answer(path, Date.now());
  });
  setPollingEnabled(options.polling === true);
  return {
    requests,
    failWith(kind, source) {
      if (source === undefined || source === 'yahoo') failures.yahoo = kind;
      if (source === undefined || source === 'binance') failures.binance = kind;
      if (source === undefined || source === 'binance-spot') failures['binance-spot'] = kind;
    },
    uninstall() {
      setPollingEnabled(false);
      setDataTransport(null);
      resetDataCaches({ instruments: true });
    },
  };
}

/**
 * The bars `fetchCandles(symbol, interval, { count, before })` resolves with against the fake
 * source at `now`: produced from one unpaged response, so it also checks the paging code.
 */
export function fakeCandles(symbol: string, interval: Interval, count: number, before?: number, now: number = Date.now()): Candle[] {
  const instrument = requireInstrument(symbol);
  if (instrument.source !== 'yahoo') {
    const end = Math.min(before ?? Infinity, now + 1);
    const from = Math.max(FAKE_PERP_START, end - (count + 2) * INTERVAL_MS[interval]);
    const bars = generate(instrument, interval, from, end, now);
    const candles = parseKlines(klineRows(instrument, interval, bars), instrument.pricePrecision);
    return candles.slice(Math.max(0, candles.length - count));
  }
  const to = Math.min(before ?? Infinity, now + MINUTE);
  const from = Math.max(getHistoryStart(symbol, interval, now), FAKE_HISTORY_START - 8 * DAY);
  // Daily and weekly bars are relabelled to midnight, so ask a little further and cut afterwards.
  const pad = isIntraday(interval) ? 0 : 8 * DAY;
  const candles = parseChart(chartJson(instrument, interval, from, to + pad, now), interval, instrument.pricePrecision).candles;
  if (instrument.assetClass === 'forex' && interval === '1D') repairDailyForexCloses(candles);
  const kept = before === undefined ? candles : candles.filter((candle) => candle.time < before);
  return kept.slice(Math.max(0, kept.length - count));
}

/**
 * Loads quotes for `symbols` (default: every instrument except the thousands of generated US
 * listings) from the installed fake source, so that `getQuote` answers at once, as it does in the
 * app once the first poll has come back.
 */
export async function loadFakeQuotes(
  symbols: readonly string[] = listSymbols()
    .filter((info) => !isGeneratedUsListing(info.symbol))
    .map((info) => info.symbol),
): Promise<void> {
  for (const symbol of symbols) getQuote(symbol);
  runTasksNow();
  for (let turn = 0; turn < 20_000 && symbols.some((symbol) => getQuote(symbol) === null); turn += 1) await Promise.resolve();
  // With hundreds of perpetuals the requests queue behind the per-provider concurrency limit, and
  // each quote also asks for its sparkline: let that queue drain so it does not spill into the test.
  for (let turn = 0; turn < 2_000; turn += 1) await Promise.resolve();
}

/** One control message the app sent over a fake socket. */
export interface FakeStreamRequest {
  method: string;
  params: string[];
  id: number;
}

/** A socket the app opened to the fake stream. The test plays the exchange's side of it. */
export interface FakeSocket {
  readonly url: string;
  /** Every control message the app sent, in order. */
  readonly sent: FakeStreamRequest[];
  /** True once the app closed the socket or the test dropped it. */
  readonly closed: boolean;
  /** The exchange accepts the connection. Nothing is delivered before this. */
  accept(): void;
  /** Delivers one message, as the exchange would send it (an object; it is serialised here). */
  push(message: unknown): void;
  /** Delivers a candlestick event for the bar `candle` of `symbol` (an app symbol such as 'BTC-PERP'). */
  pushKline(symbol: string, interval: Interval, candle: Candle, closed?: boolean): void;
  /** Delivers a mark-price event. Figures that are left out follow the fake REST source. */
  pushMarkPrice(symbol: string, figures?: { markPrice?: number; indexPrice?: number; fundingRate?: number; nextFundingTime?: number }): void;
  /** The connection is lost: the app is told the socket closed. */
  drop(): void;
  /** The streams the app is subscribed to right now, sorted. */
  streams(): string[];
}

/** Handle on the installed fake stream. */
export interface FakeStream {
  /** Every socket the app opened so far, oldest first. */
  readonly sockets: FakeSocket[];
  /** The newest socket. Throws when the app has not opened one. */
  socket(): FakeSocket;
  /** Turns the stream off again (the default under test). */
  uninstall(): void;
}

/**
 * Lets the data layer open its market-data stream against a fake exchange. Without this, tests
 * have no stream at all and everything is polled. The app connects when a Binance figure is
 * wanted and the scheduler runs (`runTasksNow()`); the test then accepts the connection and
 * pushes events. Install it after `installFakeSources()`. `source` picks the market (default:
 * futures); install it twice to fake both.
 */
export function installFakeStream(source: StreamSource = 'binance'): FakeStream {
  const sockets: FakeSocket[] = [];
  setStreamSocketFactory((url) => {
    const sent: FakeStreamRequest[] = [];
    let accepted = false;
    let closed = false;
    const wire: StreamSocket = {
      send(data) {
        if (!accepted || closed) throw new Error('The fake socket is not open.');
        const message = JSON.parse(data) as FakeStreamRequest;
        sent.push(message);
        // The exchange acknowledges every request.
        queueMicrotask(() => {
          if (!closed) wire.onmessage?.(JSON.stringify({ result: null, id: message.id }));
        });
      },
      close() {
        closed = true;
      },
      onopen: null,
      onmessage: null,
      onclose: null,
      onerror: null,
    };
    const socket: FakeSocket = {
      url,
      sent,
      get closed() {
        return closed;
      },
      accept() {
        if (accepted || closed) return;
        accepted = true;
        wire.onopen?.();
      },
      push(message) {
        if (accepted && !closed) wire.onmessage?.(JSON.stringify(message));
      },
      pushKline(symbol, interval, candle, final = false) {
        const instrument = requireInstrument(symbol);
        const stream = klineStreamName(instrument.ticker, interval);
        socket.push({
          stream,
          data: {
            e: 'kline',
            E: Date.now(),
            s: instrument.ticker,
            k: {
              t: candle.time,
              T: candle.time + INTERVAL_MS[interval] - 1,
              s: instrument.ticker,
              i: stream.slice(stream.indexOf('_') + 1),
              o: String(candle.open),
              c: String(candle.close),
              h: String(candle.high),
              l: String(candle.low),
              v: String(candle.volume),
              n: 100,
              x: final,
              q: String(candle.volume * candle.close),
            },
          },
        });
      },
      pushMarkPrice(symbol, figures = {}) {
        const instrument = requireInstrument(symbol);
        const now = Date.now();
        const last = fakePrice(instrument, now);
        socket.push({
          stream: markPriceStreamName(instrument.ticker),
          data: {
            e: 'markPriceUpdate',
            E: now,
            s: instrument.ticker,
            p: String(figures.markPrice ?? last * 1.0002),
            ap: String(last),
            P: String(last * 1.0005),
            i: String(figures.indexPrice ?? last * 1.0005),
            r: String(figures.fundingRate ?? FAKE_FUNDING_RATE),
            T: figures.nextFundingTime ?? (Math.floor(now / (8 * HOUR)) + 1) * 8 * HOUR,
          },
        });
      },
      drop() {
        if (closed) return;
        closed = true;
        wire.onclose?.();
      },
      streams() {
        const active = new Set<string>();
        for (const message of sent) {
          for (const name of message.params) {
            if (message.method === 'SUBSCRIBE') active.add(name);
            if (message.method === 'UNSUBSCRIBE') active.delete(name);
          }
        }
        return Array.from(active).sort();
      },
    };
    sockets.push(socket);
    return wire;
  }, source);
  return {
    sockets,
    socket() {
      const newest = sockets[sockets.length - 1];
      if (!newest) throw new Error('The app has not opened a stream socket.');
      return newest;
    },
    uninstall() {
      setStreamSocketFactory(null, source);
    },
  };
}

/** A price Yahoo's stream pushes; see {@link encodePricingMessage}. */
export interface FakePricing {
  /** The stream's id: Yahoo's ticker (JPY=X for USDJPY=X). */
  ticker: string;
  price: number;
  /** Trade time, unix ms. */
  time: number;
  /** 0 pre-market, 1 regular, 2 after hours (Yahoo's codes). Default 1. */
  marketHours?: number;
  dayVolume?: number;
}

/** Encodes a price the way Yahoo's stream sends it: a base64 protocol-buffer record in a JSON envelope. */
export function encodePricingMessage(pricing: FakePricing): string {
  const bytes: number[] = [];
  const varint = (value: number): void => {
    let rest = value;
    while (rest >= 128) {
      bytes.push((rest % 128) | 0x80);
      rest = Math.floor(rest / 128);
    }
    bytes.push(rest);
  };
  const zigzag = (value: number): number => (value >= 0 ? value * 2 : -value * 2 - 1);
  const id = new TextEncoder().encode(pricing.ticker);
  bytes.push(0x0a);
  varint(id.length);
  bytes.push(...id);
  const float = new DataView(new ArrayBuffer(4));
  float.setFloat32(0, pricing.price, true);
  bytes.push(0x15, float.getUint8(0), float.getUint8(1), float.getUint8(2), float.getUint8(3));
  bytes.push(0x18);
  varint(zigzag(pricing.time));
  bytes.push(0x38);
  varint(pricing.marketHours ?? 1);
  if (pricing.dayVolume !== undefined) {
    bytes.push(0x48);
    varint(zigzag(pricing.dayVolume));
  }
  return JSON.stringify({ type: 'pricing', message: btoa(String.fromCharCode(...bytes)) });
}

/** One connection to the fake Yahoo stream. */
export interface FakeYahooSocket {
  readonly url: string;
  /** Every message the app sent, parsed. */
  readonly sent: readonly { subscribe?: string[]; unsubscribe?: string[] }[];
  readonly closed: boolean;
  /** Completes the connection (the app subscribes then). */
  accept(): void;
  /** Pushes a price for one of our symbols, by default at its fake price now, in regular hours. */
  pushPrice(symbol: string, pricing?: Partial<Omit<FakePricing, 'ticker'>>): void;
  /** Pushes a raw text message. */
  pushRaw(data: string): void;
  /** Closes the connection from the server's side. */
  drop(): void;
  /** The ids subscribed right now, sorted. */
  ids(): string[];
}

/** Handle returned by {@link installFakeYahooStream}. */
export interface FakeYahooStream {
  readonly sockets: readonly FakeYahooSocket[];
  /** The newest socket; throws if the app has not opened one. */
  socket(): FakeYahooSocket;
  uninstall(): void;
}

/** Replaces Yahoo's price stream with a fake the test drives: accept the connection, then push prices. */
export function installFakeYahooStream(): FakeYahooStream {
  const sockets: FakeYahooSocket[] = [];
  setStreamSocketFactory((url) => {
    const sent: { subscribe?: string[]; unsubscribe?: string[] }[] = [];
    let accepted = false;
    let closed = false;
    const wire: StreamSocket = {
      send(data) {
        if (!accepted || closed) throw new Error('The fake socket is not open.');
        sent.push(JSON.parse(data) as { subscribe?: string[]; unsubscribe?: string[] });
      },
      close() {
        closed = true;
      },
      onopen: null,
      onmessage: null,
      onclose: null,
      onerror: null,
    };
    const socket: FakeYahooSocket = {
      url,
      sent,
      get closed() {
        return closed;
      },
      accept() {
        if (accepted || closed) return;
        accepted = true;
        wire.onopen?.();
      },
      pushRaw(data) {
        if (accepted && !closed) wire.onmessage?.(data);
      },
      pushPrice(symbol, pricing = {}) {
        // A round-the-clock heartbeat (BTC-USD) is a Yahoo ticker with no symbol of its own.
        const instrument = findInstrument(symbol) ?? { ...requireInstrument('AAPL'), ticker: symbol };
        const time = pricing.time ?? Date.now();
        const id = /^USD([A-Z]{3})=X$/.exec(instrument.ticker)?.[1];
        socket.pushRaw(
          encodePricingMessage({
            ticker: id ? `${id}=X` : instrument.ticker,
            price: pricing.price ?? fakePrice(instrument, time),
            time,
            marketHours: pricing.marketHours,
            dayVolume: pricing.dayVolume,
          }),
        );
      },
      drop() {
        if (closed) return;
        closed = true;
        wire.onclose?.();
      },
      ids() {
        const active = new Set<string>();
        for (const message of sent) {
          for (const id of message.subscribe ?? []) active.add(id);
          for (const id of message.unsubscribe ?? []) active.delete(id);
        }
        return Array.from(active).sort();
      },
    };
    sockets.push(socket);
    return wire;
  }, 'yahoo');
  return {
    sockets,
    socket() {
      const newest = sockets[sockets.length - 1];
      if (!newest) throw new Error('The app has not opened a Yahoo stream socket.');
      return newest;
    },
    uninstall() {
      setStreamSocketFactory(null, 'yahoo');
    },
  };
}
