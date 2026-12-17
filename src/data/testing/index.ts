/**
 * Test support for the market-data layer: a stand-in for Binance's APIs, and (`installFakeStream`)
 * for its WebSocket streams.
 *
 * `installFakeSources()` replaces the network transport with a generator that answers klines,
 * premium-index and statistics requests in Binance's response format, with deterministic prices
 * (a smooth function of symbol and time). The real parsing, caching, paging and polling code
 * therefore runs in tests without a network. Nothing in here is used by the application.
 */
import type { Candle, DataSourceId, Interval } from '../../types';
import { INTERVAL_MS } from '../../types';
import { KLINE_LIMITS, klineStreamName, markPriceStreamName, parseKlines } from '../binance';
import { resetDataCaches } from '../index';
import { getQuote } from '../quotes';
import { runTasksNow, setPollingEnabled } from '../scheduler';
import { setStreamSocketFactory } from '../stream';
import type { StreamSocket, StreamSource } from '../stream';
import { DataError, setDataTransport, sourceOfPath } from '../transport';
import type { DataErrorKind } from '../transport';
import { findInstrumentByTicker, listSymbols, requireInstrument } from '../universe';
import type { Instrument } from '../universe';

/** Thursday 10 December 2026, 16:00 UTC. */
export const NOW_OPEN = Date.UTC(2026, 11, 10, 16, 0, 0);
/** Saturday 12 December 2026, noon UTC. */
export const NOW_WEEKEND = Date.UTC(2026, 11, 12, 12, 0, 0);
/** The fake Binance contracts were all listed at this instant. */
export const FAKE_PERP_START = Date.UTC(2025, 0, 1);

const MINUTE = 60_000;
const HOUR = 3_600_000;
const DAY = 86_400_000;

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
  return 20_000 + (hash(instrument.ticker) % 50_000);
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
    volume: 1000 * (1 + (hash(`v${instrument.ticker}${start}`) % 50)),
  };
}

/** Every bar of the fake source whose timestamp lies in [from, to) and that has started by `now`. */
function generate(instrument: Instrument, interval: Interval, from: number, to: number, now: number): RawBar[] {
  const out: RawBar[] = [];
  const step = INTERVAL_MS[interval];
  const lo = Math.max(from, FAKE_PERP_START);
  const hi = Math.min(to, now + 1);

  if (interval === '1D' || interval === '1W') {
    let week: RawBar | null = null;
    let weekKey = -1;
    const firstDay = interval === '1W' ? utcMidnight(lo) - 7 * DAY : utcMidnight(lo);
    for (let day = Math.max(utcMidnight(FAKE_PERP_START), firstDay); day < hi; day += DAY) {
      if (day > now) continue;
      const bar = makeBar(instrument, day, day, day + DAY, now);
      if (interval === '1D') {
        if (day >= lo && day < hi) out.push(bar);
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

  for (let t = Math.ceil(lo / step) * step; t < hi; t += step) {
    if (t > now) break;
    out.push(makeBar(instrument, t, t, t + step, now));
  }
  return out;
}

function bySourceTicker(source: DataSourceId, ticker: string): Instrument | undefined {
  return findInstrumentByTicker(source, ticker);
}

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

function answer(path: string, now: number): unknown {
  const url = new URL(path, 'http://fake.invalid');
  return sourceOfPath(path) === 'binance' ? answerBinance(url, now) : answerBinanceSpot(url, now);
}

/** Handle on the installed fake sources. */
export interface FakeSources {
  /** Every path requested so far, in order ('/api/v3/...' paths are spot, the rest futures). */
  readonly requests: string[];
  /**
   * Makes every request (or only those to `source`) fail with this kind of error; null restores
   * normal answers.
   */
  failWith(kind: DataErrorKind | null, source?: DataSourceId): void;
  /** Removes the fake transport and clears every cache. */
  uninstall(): void;
}

/**
 * Replaces the network with the fake sources and clears every cache. The fake reads the clock
 * (`Date.now()`) on every request, so tests control "now" with fake timers. Automatic polling
 * stays off unless `polling` is true; use `runTasksNow()` to poll by hand.
 */
export function installFakeSources(options: { polling?: boolean } = {}): FakeSources {
  const failures: Record<DataSourceId, DataErrorKind | null> = { binance: null, 'binance-spot': null };
  const requests: string[] = [];
  resetDataCaches();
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
      if (source === undefined || source === 'binance') failures.binance = kind;
      if (source === undefined || source === 'binance-spot') failures['binance-spot'] = kind;
    },
    uninstall() {
      setPollingEnabled(false);
      setDataTransport(null);
      resetDataCaches();
    },
  };
}

/**
 * The bars `fetchCandles(symbol, interval, { count, before })` resolves with against the fake
 * source at `now`: produced from one unpaged response, so it also checks the paging code.
 */
export function fakeCandles(symbol: string, interval: Interval, count: number, before?: number, now: number = Date.now()): Candle[] {
  const instrument = requireInstrument(symbol);
  const end = Math.min(before ?? Infinity, now + 1);
  const from = Math.max(FAKE_PERP_START, end - (count + 2) * INTERVAL_MS[interval]);
  const bars = generate(instrument, interval, from, end, now);
  const candles = parseKlines(klineRows(instrument, interval, bars), instrument.pricePrecision);
  return candles.slice(Math.max(0, candles.length - count));
}

/**
 * Loads quotes for `symbols` (default: every instrument) from the installed fake source, so that
 * `getQuote` answers at once, as it does in the app once the first poll has come back.
 */
export async function loadFakeQuotes(symbols: readonly string[] = listSymbols().map((info) => info.symbol)): Promise<void> {
  for (const symbol of symbols) getQuote(symbol);
  runTasksNow();
  for (let turn = 0; turn < 20_000 && symbols.some((symbol) => getQuote(symbol) === null); turn += 1) await Promise.resolve();
  // With hundreds of markets the requests queue behind the per-provider concurrency limit, and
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
