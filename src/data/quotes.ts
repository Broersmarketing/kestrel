/**
 * Quotes and sparklines: polled, and streamed where a stream is connected.
 *
 * `getQuote` never waits: it returns what is cached (null until the first answer arrives) and
 * marks the symbol as wanted. How wanted symbols are refreshed depends on their source:
 *
 *  - Yahoo Finance: together, a batch per request, every fifteen seconds (the latest session's
 *    prices, the previous close and the session's start and end). While Yahoo's stream is
 *    connected it also pushes each wanted symbol's last price as it trades, and the quote follows
 *    it between requests. Only regular-hours prices are used: pre-market and after-hours prices
 *    are ignored, as they are everywhere in the app. US exchanges, currencies and coins arrive in
 *    real time; exchanges elsewhere with the delay Yahoo applies to them.
 *  - Binance (futures and spot alike): one small request per market every three seconds (its two newest daily bars, which
 *    carry the last price, the previous day's close and the day's range and volume), plus the last
 *    24 hours of 15-minute closes about once a minute for the sparkline. The prices are current
 *    when fetched.
 *
 * While Binance's stream is connected (see stream.ts) it pushes each wanted contract's daily bar
 * several times a second, and that is what the quote then follows. The three-second request is
 * skipped for as long as the stream keeps a contract fresh, and resumes by itself when it does not.
 */
import type { DataSourceId, Quote } from '../types';
import { klineStreamName, klinesPath, parseKlines, roundCandle } from './binance';
import { notifyDataChanged, notifyDataChangedSoon, registerTask, want } from './scheduler';
import { DATA_SOURCES } from './sources';
import { onStreamEvent, wantStream, yahooStreamId } from './stream';
import { peekDayFigures } from './stats';
import type { DayFigures } from './stats';
import { DataError, request } from './transport';
import { binanceMarket, findInstrument, findInstrumentByTicker, findYahooInstrumentByStreamId, requireInstrument } from './universe';
import type { Instrument } from './universe';
import { parseSpark, sparkPath } from './yahoo';
import { float32Step } from './yahooStream';

/** How often wanted Yahoo Finance quotes are refreshed. */
export const QUOTE_POLL_MS = DATA_SOURCES.yahoo.refreshMs;
/** How often a wanted Binance quote is refreshed. */
export const PERP_QUOTE_POLL_MS = DATA_SOURCES.binance.refreshMs;
const PERP_SPARK_MS = 60_000;
/** 24 hours of 15-minute bars. */
const PERP_SPARK_BARS = 96;
const WANTED_MS = 6_000;
const BATCH = 15;
const MAX_BACKOFF_MS = 60_000;
/** Shortest pause after the source said it is rate limiting. */
const RATE_LIMIT_PAUSE_MS = 30_000;
/** The pump runs about once a second; without this slack a period would stretch by a whole run. */
const TIMER_SLACK_MS = 150;

interface Entry {
  price: number;
  time: number;
  previousClose: number;
  closes: readonly number[];
  start: number | null;
  end: number | null;
  /** The session's figures when the quote itself carries them (Binance). */
  day: DayFigures | null;
  /** Binance: when the daily bar these figures come from opened, unix ms. */
  dayStart: number | null;
  /** When the stream last confirmed or changed this quote; 0 if it never did. */
  streamAt: number;
}

/** Polling state of one Binance contract. */
interface PerpPoll {
  quoteInflight: boolean;
  quoteStartedAt: number;
  sparkInflight: boolean;
  sparkStartedAt: number;
}

/** Failure tracking shared by all requests to one source. */
interface Backoff {
  failures: number;
  notBefore: number;
}

const entries = new Map<string, Entry>();
const wanted = new Map<string, number>();
const perpPolls = new Map<string, PerpPoll>();
const perpSparks = new Map<string, readonly number[]>();
let inflight = false;
let lastFetchAt = 0;
const yahooBackoff: Backoff = { failures: 0, notBefore: 0 };
/** One per Binance market: futures and spot are separate hosts that fail separately. */
const binanceBackoffs: Record<Exclude<DataSourceId, 'yahoo'>, Backoff> = {
  binance: { failures: 0, notBefore: 0 },
  'binance-spot': { failures: 0, notBefore: 0 },
};

function roundTo(value: number, precision: number): number {
  const factor = 10 ** precision;
  return Math.round(value * factor) / factor;
}

function succeeded(backoff: Backoff): void {
  backoff.failures = 0;
  backoff.notBefore = 0;
}

function failed(backoff: Backoff, error: unknown): void {
  // Requests that were already under way when the pause began fail together: count them once.
  if (Date.now() < backoff.notBefore) return;
  backoff.failures += 1;
  const pause = Math.min(MAX_BACKOFF_MS, 5_000 * 2 ** (backoff.failures - 1));
  const limited = error instanceof DataError && (error.kind === 'rate-limit' || error.kind === 'blocked');
  backoff.notBefore = Date.now() + (limited ? Math.max(pause, RATE_LIMIT_PAUSE_MS) : pause);
}

async function fetchBatch(symbols: readonly string[]): Promise<void> {
  const instruments = symbols.map((symbol) => requireInstrument(symbol));
  const parsed = parseSpark(await request(sparkPath(instruments.map((instrument) => instrument.ticker))));
  for (const instrument of instruments) {
    const spark = parsed.get(instrument.ticker);
    if (!spark) continue;
    // A price the stream pushed after the batch's last point is newer: keep it.
    const previous = entries.get(instrument.symbol);
    const streamed = previous !== undefined && previous.streamAt > 0 && previous.time > spark.time && (spark.end === null || previous.time < spark.end);
    entries.set(instrument.symbol, {
      price: streamed ? previous.price : roundTo(spark.price, instrument.pricePrecision),
      time: streamed ? previous.time : spark.time,
      previousClose: roundTo(spark.previousClose, instrument.pricePrecision),
      closes: Object.freeze(spark.closes.slice()),
      start: spark.start,
      end: spark.end,
      day: null,
      dayStart: null,
      streamAt: streamed ? previous.streamAt : 0,
    });
  }
}

/**
 * A price pushed by Yahoo's stream. Only an existing quote is updated (the previous close and the
 * session come from the batch request), only with regular-hours prices, and only within the
 * session the quote describes: the first trade of a new session asks for a new batch instead.
 */
onStreamEvent((event, now, source) => {
  if (source !== 'yahoo' || event.type !== 'price' || event.marketHours !== 'regular') return;
  const instrument = findYahooInstrumentByStreamId(event.ticker);
  const entry = instrument ? entries.get(instrument.symbol) : undefined;
  if (!instrument || !entry || event.time < entry.time) return;
  if (entry.end !== null && event.time >= entry.end) {
    lastFetchAt = 0;
    return;
  }
  // The stream's prices are single-precision floats: one within a float's step of the price shown
  // is that same price, not a move (BRK-A near 700,000 arrives as 700000.0625, not 700000.00).
  const same = Math.abs(event.price - entry.price) <= float32Step(event.price);
  const price = same ? entry.price : roundTo(event.price, instrument.pricePrecision);
  entry.streamAt = now;
  if (price === entry.price && event.time === entry.time) return;
  entry.time = event.time;
  if (price === entry.price) return;
  entry.price = price;
  notifyDataChangedSoon();
});

function pollYahoo(active: readonly string[], now: number): void {
  if (active.length === 0 || inflight || now < yahooBackoff.notBefore) return;
  const hasNew = active.some((symbol) => !entries.has(symbol));
  if (!hasNew && now - lastFetchAt < QUOTE_POLL_MS) return;

  inflight = true;
  const batches: string[][] = [];
  for (let i = 0; i < active.length; i += BATCH) batches.push(active.slice(i, i + BATCH));
  Promise.all(batches.map(fetchBatch))
    .then(
      () => {
        succeeded(yahooBackoff);
        lastFetchAt = Date.now();
      },
      (error: unknown) => failed(yahooBackoff, error),
    )
    .finally(() => {
      inflight = false;
      notifyDataChanged();
    });
}

/** The newest two daily bars of a contract: today's is the quote, yesterday's close the reference. */
async function fetchPerpQuote(instrument: Instrument): Promise<void> {
  const bars = parseKlines(await request(klinesPath(instrument.ticker, '1D', { limit: 2 }, binanceMarket(instrument) ?? 'futures')), instrument.pricePrecision);
  const today = bars[bars.length - 1];
  if (!today) return;
  const previous = bars.length > 1 ? bars[bars.length - 2] : null;
  entries.set(instrument.symbol, {
    price: today.close,
    // The exchange does not say when the last trade happened; the bar was current when fetched.
    time: Date.now(),
    // On a contract's first day there is no earlier close: measure the day from its open.
    previousClose: previous?.close ?? today.open,
    closes: [],
    start: null,
    end: null,
    day: { open: today.open, high: today.high, low: today.low, volume: today.volume },
    dayStart: today.time,
    streamAt: entries.get(instrument.symbol)?.streamAt ?? 0,
  });
}

/**
 * A daily bar pushed by the stream: the contract's quote as of this instant. Only an existing
 * quote is updated, because the previous day's close comes from the request.
 */
onStreamEvent((event, now, source) => {
  if (event.type !== 'kline' || event.interval !== '1D') return;
  const instrument = findInstrumentByTicker(source, event.ticker);
  const entry = instrument ? entries.get(instrument.symbol) : undefined;
  if (!instrument || !entry || entry.dayStart === null || event.candle.time < entry.dayStart) return;
  if (event.candle.time > entry.dayStart) {
    // A new UTC day began. The reference close changes with it: let the next request set both.
    entry.streamAt = 0;
    const state = perpPolls.get(instrument.symbol);
    if (state && !state.quoteInflight) state.quoteStartedAt = 0;
    return;
  }
  const bar = roundCandle(event.candle, instrument.pricePrecision);
  const day = entry.day;
  const changed = bar.close !== entry.price || !day || bar.open !== day.open || bar.high !== day.high || bar.low !== day.low || bar.volume !== day.volume;
  entry.time = now;
  entry.streamAt = now;
  if (!changed) return;
  entry.price = bar.close;
  entry.day = { open: bar.open, high: bar.high, low: bar.low, volume: bar.volume };
  notifyDataChangedSoon();
});

async function fetchPerpSpark(instrument: Instrument): Promise<void> {
  const bars = parseKlines(await request(klinesPath(instrument.ticker, '15m', { limit: PERP_SPARK_BARS }, binanceMarket(instrument) ?? 'futures')), instrument.pricePrecision);
  if (bars.length > 0) perpSparks.set(instrument.symbol, Object.freeze(bars.map((bar) => bar.close)));
}

function pollBinance(active: readonly Instrument[], now: number): void {
  for (const instrument of active) {
    const binanceBackoff = binanceBackoffs[instrument.source === 'binance-spot' ? 'binance-spot' : 'binance'];
    if (now < binanceBackoff.notBefore) continue;
    let poll = perpPolls.get(instrument.symbol);
    if (!poll) {
      poll = { quoteInflight: false, quoteStartedAt: 0, sparkInflight: false, sparkStartedAt: 0 };
      perpPolls.set(instrument.symbol, poll);
    }
    const state = poll;
    // While the stream keeps this contract's quote fresh there is nothing to fetch.
    const streamed = now - (entries.get(instrument.symbol)?.streamAt ?? 0) < PERP_QUOTE_POLL_MS;
    if (!streamed && !state.quoteInflight && now - state.quoteStartedAt >= PERP_QUOTE_POLL_MS - TIMER_SLACK_MS) {
      state.quoteInflight = true;
      state.quoteStartedAt = now;
      fetchPerpQuote(instrument)
        .then(
          () => succeeded(binanceBackoff),
          (error: unknown) => failed(binanceBackoff, error),
        )
        .finally(() => {
          state.quoteInflight = false;
          notifyDataChanged();
        });
    }
    if (!state.sparkInflight && now - state.sparkStartedAt >= PERP_SPARK_MS - TIMER_SLACK_MS) {
      state.sparkInflight = true;
      state.sparkStartedAt = now;
      fetchPerpSpark(instrument)
        .then(
          () => notifyDataChanged(),
          // The quote requests track the source's health; a missed sparkline is retried a little sooner.
          () => {
            state.sparkStartedAt = Date.now() - PERP_SPARK_MS + 15_000;
          },
        )
        .finally(() => {
          state.sparkInflight = false;
        });
    }
  }
}

function poll(now: number): void {
  const yahoo: string[] = [];
  const binance: Instrument[] = [];
  for (const [symbol, at] of wanted) {
    if (now - at > WANTED_MS) {
      wanted.delete(symbol);
      continue;
    }
    const instrument = findInstrument(symbol);
    if (!instrument) continue;
    if (binanceMarket(instrument)) binance.push(instrument);
    else yahoo.push(symbol);
  }
  pollYahoo(yahoo, now);
  pollBinance(binance, now);
}

registerTask(poll);

/**
 * The latest known quote for `symbol`, or null while none has been received yet. Throws for an
 * unknown symbol. Calling this is what keeps the symbol polled, so call it for as long as the
 * quote is on screen (the store's quote service does).
 *
 *  - `price` is the last trade the source reports. From Yahoo Finance `time` is when the trade
 *    happened (exchanges outside the US are delayed); from Binance it is current and `time` is
 *    when it was received (fetched, or pushed by the stream).
 *  - Neither request carries an order book, so `bid` and `ask` both equal `price`.
 *  - `dayOpen` / `dayHigh` / `dayLow` / `dayVolume`: for Yahoo Finance symbols NaN until the
 *    symbol's detail has been loaded (see `fetchStats`; formatters render NaN as a dash); for
 *    Binance contracts always present, covering the current UTC day.
 *  - `prevClose` is the previous session's close; for Binance, the close of the previous UTC day.
 *  - `marketOpen` says whether `now` falls inside the session the prices belong to.
 */
export function getQuote(symbol: string, now?: number): Quote | null {
  const instrument = requireInstrument(symbol);
  wanted.set(instrument.symbol, Date.now());
  want();
  if (instrument.source === 'yahoo') wantStream(yahooStreamId(instrument.ticker), 'yahoo');
  else wantStream(klineStreamName(instrument.ticker, '1D'), instrument.source);
  const entry = entries.get(instrument.symbol);
  if (!entry) return null;
  const at = typeof now === 'number' && Number.isFinite(now) ? now : Date.now();
  const day = entry.day ?? peekDayFigures(instrument.symbol);
  const change = roundTo(entry.price - entry.previousClose, instrument.pricePrecision);
  return {
    symbol: instrument.symbol,
    price: entry.price,
    bid: entry.price,
    ask: entry.price,
    time: entry.time,
    prevClose: entry.previousClose,
    change,
    changePct: (change / entry.previousClose) * 100,
    dayOpen: day?.open ?? NaN,
    dayHigh: day ? Math.max(day.high, entry.price) : NaN,
    dayLow: day ? Math.min(day.low, entry.price) : NaN,
    dayVolume: day?.volume ?? NaN,
    marketOpen: instrument.session === 'crypto' || (entry.start !== null && entry.end !== null && at >= entry.start && at < entry.end),
  };
}

/** The latest cached price and its time for `symbol`, without marking it wanted. */
export function peekLastTrade(symbol: string): { price: number; time: number } | null {
  const entry = entries.get(findInstrument(symbol)?.symbol ?? '');
  return entry ? { price: entry.price, time: entry.time } : null;
}

/**
 * Up to `points` prices, oldest first, for a sparkline: across the latest session for Yahoo
 * Finance symbols, across the last 24 hours (ending at the latest price) for Binance contracts.
 * Empty until the data has arrived. Throws for an unknown symbol.
 */
export function getSparkline(symbol: string, points = 24): number[] {
  const instrument = requireInstrument(symbol);
  const entry = entries.get(instrument.symbol);
  let closes: readonly number[];
  if (binanceMarket(instrument)) {
    const spark = perpSparks.get(instrument.symbol) ?? [];
    closes = entry && spark.length > 0 ? [...spark.slice(0, -1), entry.price] : spark;
  } else {
    closes = entry?.closes ?? [];
    // The stream has moved the price on since the batch: end the line there.
    if (entry && entry.streamAt > 0 && closes.length > 0) closes = [...closes.slice(0, -1), entry.price];
  }
  const wantedPoints = Math.max(2, Math.floor(points));
  if (closes.length <= wantedPoints) return closes.slice();
  const out: number[] = [];
  const step = (closes.length - 1) / (wantedPoints - 1);
  for (let i = 0; i < wantedPoints; i += 1) out.push(closes[Math.round(i * step)]);
  return out;
}

/** Skip any back-off and refresh wanted quotes on the next run (for a manual "retry"). */
export function retryQuotesNow(): void {
  yahooBackoff.notBefore = 0;
  for (const backoff of Object.values(binanceBackoffs)) backoff.notBefore = 0;
  lastFetchAt = 0;
  for (const state of perpPolls.values()) {
    if (!state.quoteInflight) state.quoteStartedAt = 0;
  }
}

/** Forget every cached quote. */
export function clearQuoteCache(): void {
  entries.clear();
  wanted.clear();
  perpPolls.clear();
  perpSparks.clear();
  inflight = false;
  lastFetchAt = 0;
  succeeded(yahooBackoff);
  for (const backoff of Object.values(binanceBackoffs)) succeeded(backoff);
}
