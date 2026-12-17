/**
 * Quotes and sparklines: polled, and streamed where a stream is connected.
 *
 * `getQuote` never waits: it returns what is cached (null until the first answer arrives) and
 * marks the symbol as wanted. A wanted symbol costs one small request every three seconds (its two
 * newest daily bars, which carry the last price, the previous day's close and the day's range and
 * volume), plus the last 24 hours of 15-minute closes about once a minute for the sparkline. The
 * prices are current when fetched.
 *
 * While Binance's stream is connected (see stream.ts) it pushes each wanted market's daily bar
 * several times a second, and that is what the quote then follows. The three-second request is
 * skipped for as long as the stream keeps a market fresh, and resumes by itself when it does not.
 */
import type { DataSourceId, Quote } from '../types';
import { klineStreamName, klinesPath, parseKlines, roundCandle } from './binance';
import { notifyDataChanged, notifyDataChangedSoon, registerTask, want } from './scheduler';
import { DATA_SOURCES } from './sources';
import { onStreamEvent, wantStream } from './stream';
import { DataError, request } from './transport';
import { binanceMarket, findInstrument, findInstrumentByTicker, requireInstrument } from './universe';
import type { Instrument } from './universe';

/** How often a wanted quote is refreshed. */
export const PERP_QUOTE_POLL_MS = DATA_SOURCES.binance.refreshMs;
const PERP_SPARK_MS = 60_000;
/** 24 hours of 15-minute bars. */
const PERP_SPARK_BARS = 96;
const WANTED_MS = 6_000;
const MAX_BACKOFF_MS = 60_000;
/** Shortest pause after the source said it is rate limiting. */
const RATE_LIMIT_PAUSE_MS = 30_000;
/** The pump runs about once a second; without this slack a period would stretch by a whole run. */
const TIMER_SLACK_MS = 150;

interface Entry {
  price: number;
  time: number;
  previousClose: number;
  /** The current UTC day's figures. */
  day: DayFigures;
  /** When the daily bar these figures come from opened, unix ms. */
  dayStart: number;
  /** When the stream last confirmed or changed this quote; 0 if it never did. */
  streamAt: number;
}

/** The session's figures, as a quote carries them. */
interface DayFigures {
  open: number;
  high: number;
  low: number;
  volume: number;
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
/** One per Binance market: futures and spot are separate hosts that fail separately. */
const binanceBackoffs: Record<DataSourceId, Backoff> = {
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

/** The newest two daily bars of a contract: today's is the quote, yesterday's close the reference. */
async function fetchPerpQuote(instrument: Instrument): Promise<void> {
  const bars = parseKlines(await request(klinesPath(instrument.ticker, '1D', { limit: 2 }, binanceMarket(instrument))), instrument.pricePrecision);
  const today = bars[bars.length - 1];
  if (!today) return;
  const previous = bars.length > 1 ? bars[bars.length - 2] : null;
  entries.set(instrument.symbol, {
    price: today.close,
    // The exchange does not say when the last trade happened; the bar was current when fetched.
    time: Date.now(),
    // On a contract's first day there is no earlier close: measure the day from its open.
    previousClose: previous?.close ?? today.open,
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
  if (!instrument || !entry || event.candle.time < entry.dayStart) return;
  if (event.candle.time > entry.dayStart) {
    // A new UTC day began. The reference close changes with it: let the next request set both.
    entry.streamAt = 0;
    const state = perpPolls.get(instrument.symbol);
    if (state && !state.quoteInflight) state.quoteStartedAt = 0;
    return;
  }
  const bar = roundCandle(event.candle, instrument.pricePrecision);
  const day = entry.day;
  const changed = bar.close !== entry.price || bar.open !== day.open || bar.high !== day.high || bar.low !== day.low || bar.volume !== day.volume;
  entry.time = now;
  entry.streamAt = now;
  if (!changed) return;
  entry.price = bar.close;
  entry.day = { open: bar.open, high: bar.high, low: bar.low, volume: bar.volume };
  notifyDataChangedSoon();
});

async function fetchPerpSpark(instrument: Instrument): Promise<void> {
  const bars = parseKlines(await request(klinesPath(instrument.ticker, '15m', { limit: PERP_SPARK_BARS }, binanceMarket(instrument))), instrument.pricePrecision);
  if (bars.length > 0) perpSparks.set(instrument.symbol, Object.freeze(bars.map((bar) => bar.close)));
}

function pollBinance(active: readonly Instrument[], now: number): void {
  for (const instrument of active) {
    const binanceBackoff = binanceBackoffs[instrument.source];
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
  const active: Instrument[] = [];
  for (const [symbol, at] of wanted) {
    if (now - at > WANTED_MS) {
      wanted.delete(symbol);
      continue;
    }
    const instrument = findInstrument(symbol);
    if (instrument) active.push(instrument);
  }
  pollBinance(active, now);
}

registerTask(poll);

/**
 * The latest known quote for `symbol`, or null while none has been received yet. Throws for an
 * unknown symbol. Calling this is what keeps the symbol polled, so call it for as long as the
 * quote is on screen (the store's quote service does).
 *
 *  - `price` is the last trade the exchange reports, and `time` is when it was received (fetched,
 *    or pushed by the stream).
 *  - The request carries no order book, so `bid` and `ask` both equal `price`.
 *  - `dayOpen` / `dayHigh` / `dayLow` / `dayVolume` cover the current UTC day.
 *  - `prevClose` is the close of the previous UTC day.
 *  - `marketOpen` is always true: Binance trades around the clock.
 */
export function getQuote(symbol: string, _now?: number): Quote | null {
  const instrument = requireInstrument(symbol);
  wanted.set(instrument.symbol, Date.now());
  want();
  wantStream(klineStreamName(instrument.ticker, '1D'), instrument.source);
  const entry = entries.get(instrument.symbol);
  if (!entry) return null;
  const { day } = entry;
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
    dayOpen: day.open,
    dayHigh: Math.max(day.high, entry.price),
    dayLow: Math.min(day.low, entry.price),
    dayVolume: day.volume,
    marketOpen: true,
  };
}

/** The latest cached price and its time for `symbol`, without marking it wanted. */
export function peekLastTrade(symbol: string): { price: number; time: number } | null {
  const entry = entries.get(findInstrument(symbol)?.symbol ?? '');
  return entry ? { price: entry.price, time: entry.time } : null;
}

/**
 * Up to `points` prices, oldest first, for a sparkline: across the last 24 hours, ending at the
 * latest price. Empty until the data has arrived. Throws for an unknown symbol.
 */
export function getSparkline(symbol: string, points = 24): number[] {
  const instrument = requireInstrument(symbol);
  const entry = entries.get(instrument.symbol);
  const spark = perpSparks.get(instrument.symbol) ?? [];
  const closes = entry && spark.length > 0 ? [...spark.slice(0, -1), entry.price] : spark;
  const wantedPoints = Math.max(2, Math.floor(points));
  if (closes.length <= wantedPoints) return closes.slice();
  const out: number[] = [];
  const step = (closes.length - 1) / (wantedPoints - 1);
  for (let i = 0; i < wantedPoints; i += 1) out.push(closes[Math.round(i * step)]);
  return out;
}

/** Skip any back-off and refresh wanted quotes on the next run (for a manual "retry"). */
export function retryQuotesNow(): void {
  for (const backoff of Object.values(binanceBackoffs)) backoff.notBefore = 0;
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
  for (const backoff of Object.values(binanceBackoffs)) succeeded(backoff);
}
