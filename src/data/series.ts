/**
 * Chart bars: loading, history paging, and keeping the newest bars fresh.
 *
 * Bars are cached per symbol and interval. `fetchCandles` extends the cache backwards in chunks
 * until it can answer; `getCandles` and `getLiveCandle` read the cache synchronously. While a
 * series is being read (the chart asks for its live candle on every quote tick), its newest bars
 * are re-fetched periodically so finished bars get their final values and new bars appear.
 *
 * Binance serves every interval back to the market's listing, a page of bars at a time.
 *
 * While Binance's stream is connected (see stream.ts) it pushes the forming bar of a series that
 * is being read several times a second; the periodic re-read then only runs as an occasional
 * cross-check, and returns to its normal pace by itself when the stream stops delivering.
 */
import type { Candle, Interval } from '../types';
import { INTERVAL_MS } from '../types';
import { peekLastTrade } from './quotes';
import { notifyDataChanged, notifyDataChangedSoon, registerTask, want } from './scheduler';
import { isStreamLive, onStreamEvent, subscribeStreamState, wantStream } from './stream';
import type { StreamSource } from './stream';
import { request, withAbort } from './transport';
import { KLINE_LIMITS, klineStreamName, klinesPath, parseKlines, roundCandle } from './binance';
import { binanceMarket, findInstrument, findInstrumentByTicker, requireInstrument, unknownSymbolMessage } from './universe';
import type { Instrument } from './universe';

const MAX_ROUNDS = 10;
const WANTED_MS = 6_000;
/** Bars in the first request of a series, how often its newest bars are re-read, and how soon a failed re-read is retried. */
const INITIAL_BARS = 1000;
const TAIL_MS = 5_000;
const TAIL_RETRY_MS = 10_000;
/** A series counts as streamed while its last pushed bar is younger than this. */
const STREAM_FRESH_MS = 5_000;
/** How often a streamed series is still re-read, as a cross-check. */
const STREAMED_TAIL_MS = 60_000;

/** Options for reading bars. */
export interface CandleRequest {
  /** Return bars whose open time is strictly before this (unix ms). Default: no limit (includes the forming bar). */
  before?: number;
  /** Max bars to return, newest last. Default 600. */
  count?: number;
  /** Accepted for compatibility; real data is always read as of the present. */
  now?: number;
}

interface Series {
  bars: Candle[];
  /** Everything from this instant onwards has been requested. */
  coveredFrom: number;
  /** No older bars can be loaded. */
  exhausted: boolean;
  /** When the newest bars were last fetched. */
  tailAt: number;
  tailFailedAt: number;
  /** When the stream last pushed a bar of this series; 0 if it never did. */
  streamAt: number;
}

const cache = new Map<string, Series>();
/** One load at a time per series, so pages cannot interleave. */
const queues = new Map<string, Promise<void>>();
const wanted = new Map<string, { instrument: Instrument; interval: Interval; at: number }>();

function keyOf(symbol: string, interval: Interval): string {
  return `${symbol}|${interval}`;
}

/** Index of the first bar with time >= `time`. */
function lowerBound(bars: readonly Candle[], time: number): number {
  let lo = 0;
  let hi = bars.length;
  while (lo < hi) {
    const mid = (lo + hi) >>> 1;
    if (bars[mid].time < time) lo = mid + 1;
    else hi = mid;
  }
  return lo;
}

/** Union of two ascending bar lists; inside the window `incoming` covers, it replaces `bars`. */
function merge(bars: readonly Candle[], incoming: readonly Candle[]): Candle[] {
  if (incoming.length === 0) return bars.slice();
  if (bars.length === 0) return incoming.slice();
  const head = bars.slice(0, lowerBound(bars, incoming[0].time));
  const tail = bars.slice(lowerBound(bars, incoming[incoming.length - 1].time + 1));
  return head.concat(incoming, tail);
}

/** Binance bars: ascending from `startTime`, or the `limit` bars up to `endTime` (default: now). */
async function fetchKlines(instrument: Instrument, interval: Interval, window: { startTime?: number; endTime?: number; limit: number }): Promise<Candle[]> {
  return parseKlines(await request(klinesPath(instrument.ticker, interval, window, binanceMarket(instrument))), instrument.pricePrecision);
}

function enqueue(key: string, job: () => Promise<void>): Promise<void> {
  const previous = queues.get(key) ?? Promise.resolve();
  const next = previous.then(job, job);
  const tracked: Promise<void> = next
    .catch(() => undefined)
    .finally(() => {
      if (queues.get(key) === tracked) queues.delete(key);
    });
  queues.set(key, tracked);
  return next;
}

async function loadInitial(instrument: Instrument, interval: Interval): Promise<void> {
  const key = keyOf(instrument.symbol, interval);
  if (cache.has(key)) return;
  const bars = await fetchKlines(instrument, interval, { limit: INITIAL_BARS });
  // A short page means the market is younger than the page: there is nothing older.
  cache.set(key, {
    bars,
    coveredFrom: bars[0]?.time ?? 0,
    exhausted: bars.length < INITIAL_BARS,
    tailAt: Date.now(),
    tailFailedAt: 0,
    streamAt: 0,
  });
  notifyDataChanged();
}

async function loadOlder(instrument: Instrument, interval: Interval): Promise<void> {
  const key = keyOf(instrument.symbol, interval);
  const series = cache.get(key);
  if (!series || series.exhausted) return;
  const limit = KLINE_LIMITS[binanceMarket(instrument)];
  const page = await fetchKlines(instrument, interval, { endTime: series.coveredFrom - 1, limit });
  if (cache.get(key) !== series) return; // cache was reset meanwhile
  const firstTime = series.bars[0]?.time ?? Infinity;
  series.bars = merge(
    page.filter((bar) => bar.time < firstTime),
    series.bars,
  );
  series.coveredFrom = page[0]?.time ?? series.coveredFrom;
  series.exhausted = page.length < limit;
}

function sliceBefore(bars: readonly Candle[], before: number, count: number): Candle[] {
  const end = Number.isFinite(before) ? lowerBound(bars, before) : bars.length;
  return bars.slice(Math.max(0, end - count), end).map((bar) => ({ ...bar }));
}

function normaliseRequest(req?: CandleRequest): { before: number; count: number } {
  const rawCount = req?.count;
  const count = typeof rawCount === 'number' && Number.isFinite(rawCount) ? Math.min(20_000, Math.max(0, Math.floor(rawCount))) : 600;
  const rawBefore = req?.before;
  const before = typeof rawBefore === 'number' && Number.isFinite(rawBefore) ? rawBefore : Infinity;
  return { before, count };
}

/**
 * Loads bars from the data source. Resolves with up to `count` bars before `before`, ascending,
 * the last one being the forming bar when the market is open. Fewer than `count` bars means
 * there is no older history for this interval. Rejects with an Error for an unknown symbol or
 * when the source cannot be reached, and with an AbortError when `signal` aborts.
 */
export function fetchCandles(symbol: string, interval: Interval, req?: CandleRequest & { signal?: AbortSignal }): Promise<Candle[]> {
  const instrument = findInstrument(symbol);
  if (!instrument) return Promise.reject(new Error(unknownSymbolMessage(symbol)));
  if (!(interval in INTERVAL_MS)) return Promise.reject(new Error(`Unknown interval "${String(interval)}".`));
  const { before, count } = normaliseRequest(req);
  const key = keyOf(instrument.symbol, interval);

  const work = async (): Promise<Candle[]> => {
    for (let round = 0; round < MAX_ROUNDS; round += 1) {
      const series = cache.get(key);
      if (!series) {
        await enqueue(key, () => loadInitial(instrument, interval));
        continue;
      }
      const available = Number.isFinite(before) ? lowerBound(series.bars, before) : series.bars.length;
      if (available >= count || series.exhausted) break;
      await enqueue(key, () => loadOlder(instrument, interval));
    }
    return sliceBefore(cache.get(key)?.bars ?? [], before, count);
  };
  return withAbort(work(), req?.signal);
}

/**
 * The bars already loaded for this series, synchronously: up to `count` bars before `before`.
 * Empty when nothing has been loaded yet: use {@link fetchCandles} to load. Throws for an unknown
 * symbol.
 */
export function getCandles(symbol: string, interval: Interval, req?: CandleRequest): Candle[] {
  const instrument = requireInstrument(symbol);
  const { before, count } = normaliseRequest(req);
  return sliceBefore(cache.get(keyOf(instrument.symbol, interval))?.bars ?? [], before, count);
}

/**
 * The newest loaded bar of the series, with the latest quote folded in (close moved to the last
 * trade, high / low widened) when that trade belongs to the bar. Calling this is what keeps the
 * series' newest bars refreshed, so the chart calls it on every quote tick. Throws for an unknown
 * symbol and when the series has no bars loaded.
 */
export function getLiveCandle(symbol: string, interval: Interval, _now?: number): Candle {
  const instrument = requireInstrument(symbol);
  const key = keyOf(instrument.symbol, interval);
  wanted.set(key, { instrument, interval, at: Date.now() });
  want();
  wantStream(klineStreamName(instrument.ticker, interval), instrument.source);
  const series = cache.get(key);
  const bars = series?.bars;
  const last = bars && bars.length > 0 ? bars[bars.length - 1] : undefined;
  if (!last) throw new Error(`No bars are loaded for ${instrument.symbol} ${interval}.`);
  const trade = peekLastTrade(instrument.symbol);
  // A quote is stamped with the moment it was received, so it only improves on the bar
  // when it is newer than the bars themselves (their last re-read, or the last pushed bar).
  const newer = trade === null || trade.time > Math.max(series?.tailAt ?? 0, series?.streamAt ?? 0);
  if (trade && newer && trade.time >= last.time && trade.time < last.time + INTERVAL_MS[interval] && trade.price !== last.close) {
    return { ...last, close: trade.price, high: Math.max(last.high, trade.price), low: Math.min(last.low, trade.price) };
  }
  return { ...last };
}

/**
 * Oldest instant the source can serve for this interval (unix ms): always 0, Binance's history
 * runs back to the market's listing. Throws for an unknown symbol.
 */
export function getHistoryStart(symbol: string, _interval: Interval, _now?: number): number {
  requireInstrument(symbol);
  return 0;
}

/** Re-reads the forming bar and the few before it, and appends any new ones. */
async function refreshTail(instrument: Instrument, interval: Interval): Promise<void> {
  const key = keyOf(instrument.symbol, interval);
  const series = cache.get(key);
  if (!series) return;
  const step = INTERVAL_MS[interval];
  const last = series.bars[series.bars.length - 1];
  const now = Date.now();
  try {
    // After a long pause more bars are missing than one request returns; each run then appends the
    // next page, oldest first, until the series has caught up.
    const fresh = last
      ? await fetchKlines(instrument, interval, { startTime: last.time - 3 * step, limit: Math.ceil((now - last.time) / step) + 5 })
      : await fetchKlines(instrument, interval, { limit: 10 });
    if (cache.get(key) !== series) return;
    series.tailAt = Date.now();
    series.tailFailedAt = 0;
    if (fresh.length === 0) return;
    // A bar the stream pushed while this request was under way is newer than the answer.
    const current = series.bars[series.bars.length - 1];
    const streamed = current !== undefined && Date.now() - series.streamAt < STREAM_FRESH_MS;
    series.bars = merge(series.bars, fresh);
    if (streamed) {
      const at = lowerBound(series.bars, current.time);
      if (series.bars[at]?.time === current.time) series.bars[at] = current;
    }
    notifyDataChanged();
  } catch {
    series.tailFailedAt = Date.now();
  }
}

registerTask((now) => {
  for (const [key, entry] of wanted) {
    if (now - entry.at > WANTED_MS) {
      wanted.delete(key);
      continue;
    }
    const series = cache.get(key);
    if (!series || queues.has(key)) continue;
    const streamed = now - series.streamAt < STREAM_FRESH_MS;
    if (now - series.tailAt < (streamed ? STREAMED_TAIL_MS : TAIL_MS) || now - series.tailFailedAt < TAIL_RETRY_MS) continue;
    void enqueue(key, () => refreshTail(entry.instrument, entry.interval));
  }
});

/** A bar pushed by the stream: the newest bar of its series as of this instant. */
onStreamEvent((event, now, source) => {
  if (event.type !== 'kline') return;
  const instrument = findInstrumentByTicker(source, event.ticker);
  const series = instrument ? cache.get(keyOf(instrument.symbol, event.interval)) : undefined;
  if (!instrument || !series || series.bars.length === 0) return;
  const bars = series.bars;
  const bar = roundCandle(event.candle, instrument.pricePrecision);
  const last = bars[bars.length - 1];
  const step = INTERVAL_MS[event.interval];
  series.streamAt = now;
  let at: number;
  if (bar.time === last.time) at = bars.length - 1;
  else if (bar.time === last.time + step) at = bars.length;
  else if (bar.time > last.time) {
    // Bars are missing in between (the connection was down for a while): re-read them first.
    series.streamAt = 0;
    series.tailAt = 0;
    return;
  } else {
    // The final values of a bar that is no longer the newest.
    at = lowerBound(bars, bar.time);
    if (bars[at]?.time !== bar.time) return;
  }
  const old = bars[at];
  if (old && old.open === bar.open && old.high === bar.high && old.low === bar.low && old.close === bar.close && old.volume === bar.volume) return;
  bars[at] = bar;
  notifyDataChangedSoon();
});

// After a stream (re)connects, bars may have been missed while it was away: re-read every tail of
// that market once.
const wasLive: Record<StreamSource, boolean> = { binance: false, 'binance-spot': false };
subscribeStreamState(() => {
  for (const source of ['binance', 'binance-spot'] as const) {
    const live = isStreamLive(source);
    const connected = live && !wasLive[source];
    wasLive[source] = live;
    if (!connected) continue;
    for (const [key, series] of cache) {
      if (findInstrument(key.slice(0, key.indexOf('|')))?.source === source) series.tailAt = 0;
    }
  }
});

/** Forget every loaded bar. */
export function clearSeriesCache(): void {
  cache.clear();
  queues.clear();
  wanted.clear();
}
