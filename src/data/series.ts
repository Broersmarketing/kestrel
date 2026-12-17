/**
 * Chart bars: loading, history paging, and keeping the newest bars fresh.
 *
 * Bars are cached per symbol and interval. `fetchCandles` extends the cache backwards in chunks
 * until it can answer; `getCandles` and `getLiveCandle` read the cache synchronously. While a
 * series is being read (the chart asks for its live candle on every quote tick), its newest bars
 * are re-fetched periodically so finished bars get their final values and new bars appear.
 *
 * How far back each interval goes is the source's limit, not ours. Yahoo Finance serves about 30
 * days of 1-minute bars, 60 days of 5- and 15-minute bars, two years of hourly bars, and full
 * history for daily and weekly bars. Binance serves every interval back to the contract's listing,
 * a page of bars at a time.
 *
 * While Binance's stream is connected (see stream.ts) it pushes the forming bar of a series that
 * is being read several times a second; the periodic re-read then only runs as an occasional
 * cross-check, and returns to its normal pace by itself when the stream stops delivering.
 *
 * Yahoo's stream pushes prices, not bars: the newest price is folded into the forming bar (see
 * `getLiveCandle`), and a price that belongs to a later bar than the newest one loaded makes the
 * series re-read its newest bars at once instead of at the next periodic refresh.
 */
import type { Candle, Interval } from '../types';
import { INTERVAL_MS, isIntraday } from '../types';
import { peekLastTrade } from './quotes';
import { notifyDataChanged, notifyDataChangedSoon, registerTask, want } from './scheduler';
import { isStreamLive, onStreamEvent, subscribeStreamState, wantStream, yahooStreamId } from './stream';
import type { StreamSource } from './stream';
import { request, withAbort } from './transport';
import { KLINE_LIMITS, klineStreamName, klinesPath, parseKlines, roundCandle } from './binance';
import { binanceMarket, findInstrument, findInstrumentByTicker, findYahooInstrumentByStreamId, requireInstrument, unknownSymbolMessage } from './universe';
import type { Instrument } from './universe';
import { pendingCheck } from './world';
import { chartPath, parseChart, repairDailyForexCloses } from './yahoo';

const DAY_MS = 86_400_000;
const MARGIN_MS = 3_600_000;
/** Requests end slightly in the future so the forming bar is always included. */
const AHEAD_MS = 60_000;
const MAX_ROUNDS = 10;
const WANTED_MS = 6_000;
const INTRADAY_TAIL_MS = 15_000;
const DAILY_TAIL_MS = 60_000;
const TAIL_RETRY_MS = 20_000;
/** Binance: bars in the first request of a series, how often its newest bars are re-read, and how soon a failed re-read is retried. */
const BINANCE_INITIAL_BARS = 1000;
const BINANCE_TAIL_MS = 5_000;
const BINANCE_TAIL_RETRY_MS = 10_000;
/** Binance: a series counts as streamed while its last pushed bar is younger than this. */
const STREAM_FRESH_MS = 5_000;
/** Binance: how often a streamed series is still re-read, as a cross-check. */
const BINANCE_STREAMED_TAIL_MS = 60_000;
/** Yahoo: a streamed price past the newest bar triggers a re-read, at most this often per series. */
const YAHOO_NEW_BAR_GAP_MS = 3_000;

/** Yahoo: calendar days fetched per request. */
const CHUNK_DAYS: Record<Interval, number> = { '1m': 7, '5m': 20, '15m': 59, '1h': 120, '4h': 365, '1D': 3650, '1W': Infinity };
/** Yahoo: how many days back the source serves each interval. */
const LIMIT_DAYS: Record<Interval, number> = { '1m': 29, '5m': 59, '15m': 59, '1h': 729, '4h': 729, '1D': Infinity, '1W': Infinity };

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
  /** The price decimals the bars are rounded to: the instrument's when the series was loaded. */
  precision: number;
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

/**
 * The cached series of `instrument`, which the caller has just looked up. A series rounded to
 * other decimals than the instrument has now is dropped, so that it is loaded again: a listing
 * found abroad gets its decimals from Yahoo Finance, and when that failed at first, its bars were
 * loaded before the decimals were known.
 */
function cachedSeries(key: string, instrument: Instrument): Series | undefined {
  const series = cache.get(key);
  if (series !== undefined && series.precision !== instrument.pricePrecision) {
    cache.delete(key);
    return undefined;
  }
  return series;
}

/** Oldest instant the instrument's source serves for this interval; 0 when it has no fixed limit. */
function limitStart(instrument: Instrument, interval: Interval, now: number): number {
  if (binanceMarket(instrument)) return 0;
  const days = LIMIT_DAYS[interval];
  return Number.isFinite(days) ? now - days * DAY_MS + MARGIN_MS : 0;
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

async function fetchWindow(instrument: Instrument, interval: Interval, from: number, to: number): Promise<Candle[]> {
  const json = await request(chartPath(instrument.ticker, interval, from, to));
  return parseChart(json, interval, instrument.pricePrecision).candles;
}

/** Binance bars: ascending from `startTime`, or the `limit` bars up to `endTime` (default: now). */
async function fetchKlines(instrument: Instrument, interval: Interval, window: { startTime?: number; endTime?: number; limit: number }): Promise<Candle[]> {
  return parseKlines(await request(klinesPath(instrument.ticker, interval, window, binanceMarket(instrument) ?? 'futures')), instrument.pricePrecision);
}

/** Applies source-specific corrections to a whole cached series (see `repairDailyForexCloses`). */
function corrected(instrument: Instrument, interval: Interval, bars: Candle[]): Candle[] {
  return instrument.assetClass === 'forex' && interval === '1D' ? repairDailyForexCloses(bars) : bars;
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
  if (binanceMarket(instrument)) {
    const bars = await fetchKlines(instrument, interval, { limit: BINANCE_INITIAL_BARS });
    // A short page means the contract is younger than the page: there is nothing older.
    cache.set(key, {
      bars,
      precision: instrument.pricePrecision,
      coveredFrom: bars[0]?.time ?? 0,
      exhausted: bars.length < BINANCE_INITIAL_BARS,
      tailAt: Date.now(),
      tailFailedAt: 0,
      streamAt: 0,
    });
    notifyDataChanged();
    return;
  }
  const now = Date.now();
  const floor = limitStart(instrument, interval, now);
  const chunk = CHUNK_DAYS[interval];
  const from = Number.isFinite(chunk) ? Math.max(floor, now - chunk * DAY_MS) : 0;
  const bars = await fetchWindow(instrument, interval, from, now + AHEAD_MS);
  cache.set(key, {
    bars: corrected(instrument, interval, bars),
    precision: instrument.pricePrecision,
    coveredFrom: from,
    exhausted: from <= floor,
    tailAt: Date.now(),
    tailFailedAt: 0,
    streamAt: 0,
  });
  notifyDataChanged();
}

async function loadOlder(instrument: Instrument, interval: Interval): Promise<void> {
  const key = keyOf(instrument.symbol, interval);
  const series = cache.get(key);
  // Bars rounded to other decimals are not mixed in: the series is loaded again when next read.
  if (!series || series.exhausted || series.precision !== instrument.pricePrecision) return;
  const market = binanceMarket(instrument);
  if (market) {
    const limit = KLINE_LIMITS[market];
    const page = await fetchKlines(instrument, interval, { endTime: series.coveredFrom - 1, limit });
    if (cache.get(key) !== series) return; // cache was reset meanwhile
    const firstTime = series.bars[0]?.time ?? Infinity;
    series.bars = merge(
      page.filter((bar) => bar.time < firstTime),
      series.bars,
    );
    series.coveredFrom = page[0]?.time ?? series.coveredFrom;
    series.exhausted = page.length < limit;
    return;
  }
  const floor = limitStart(instrument, interval, Date.now());
  const to = series.coveredFrom;
  if (to <= floor) {
    series.exhausted = true;
    return;
  }
  // Daily history: the first request covers ten years, the second everything before that.
  const chunk = interval === '1D' ? Infinity : CHUNK_DAYS[interval];
  const from = Number.isFinite(chunk) ? Math.max(floor, to - chunk * DAY_MS) : 0;
  const older = await fetchWindow(instrument, interval, from, to);
  const current = cache.get(key);
  if (current !== series) return; // cache was reset meanwhile
  const firstTime = series.bars[0]?.time ?? Infinity;
  series.bars = corrected(
    instrument,
    interval,
    merge(
      older.filter((bar) => bar.time < firstTime),
      series.bars,
    ),
  );
  series.coveredFrom = from;
  series.exhausted = from <= floor;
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
    // A listing found abroad gets its price decimals from Yahoo Finance first: bars are rounded to them.
    const checking = cache.has(key) ? null : pendingCheck(instrument.symbol);
    if (checking) await checking;
    for (let round = 0; round < MAX_ROUNDS; round += 1) {
      // Looked up each round: the decimals can be confirmed while pages are being loaded.
      const current = findInstrument(instrument.symbol) ?? instrument;
      const series = cachedSeries(key, current);
      if (!series) {
        await enqueue(key, () => loadInitial(current, interval));
        continue;
      }
      const available = Number.isFinite(before) ? lowerBound(series.bars, before) : series.bars.length;
      if (available >= count || series.exhausted) break;
      await enqueue(key, () => loadOlder(current, interval));
    }
    return sliceBefore(cache.get(key)?.bars ?? [], before, count);
  };
  return withAbort(work(), req?.signal);
}

/**
 * The bars already loaded for this series, synchronously: up to `count` bars before `before`.
 * Empty when nothing has been loaded yet, or when the loaded bars were dropped (after too long a
 * pause to bridge, or because the listing's price decimals turned out different): use
 * {@link fetchCandles} to load. Throws for an unknown symbol.
 */
export function getCandles(symbol: string, interval: Interval, req?: CandleRequest): Candle[] {
  const instrument = requireInstrument(symbol);
  const { before, count } = normaliseRequest(req);
  return sliceBefore(cachedSeries(keyOf(instrument.symbol, interval), instrument)?.bars ?? [], before, count);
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
  if (instrument.source === 'yahoo') wantStream(yahooStreamId(instrument.ticker), 'yahoo');
  else wantStream(klineStreamName(instrument.ticker, interval), instrument.source);
  const series = cachedSeries(key, instrument);
  const bars = series?.bars;
  const last = bars && bars.length > 0 ? bars[bars.length - 1] : undefined;
  if (!last) throw new Error(`No bars are loaded for ${instrument.symbol} ${interval}.`);
  const trade = peekLastTrade(instrument.symbol);
  // A Binance quote is stamped with the moment it was received, so it only improves on the bar
  // when it is newer than the bars themselves (their last re-read, or the last pushed bar).
  const newer = instrument.source === 'yahoo' || trade === null || trade.time > Math.max(series?.tailAt ?? 0, series?.streamAt ?? 0);
  if (trade && newer && trade.time >= last.time && trade.time < last.time + INTERVAL_MS[interval] && trade.price !== last.close) {
    return { ...last, close: trade.price, high: Math.max(last.high, trade.price), low: Math.min(last.low, trade.price) };
  }
  return { ...last };
}

/**
 * Oldest instant the source can serve for this interval (unix ms). Yahoo Finance: a rolling
 * window for intraday bars, 0 (everything) for daily and weekly bars. Binance: always 0, its
 * history runs back to the contract's listing. Throws for an unknown symbol.
 */
export function getHistoryStart(symbol: string, interval: Interval, now?: number): number {
  return limitStart(requireInstrument(symbol), interval, typeof now === 'number' && Number.isFinite(now) ? now : Date.now());
}

/** Binance: re-read the forming bar and the few before it, and append any new ones. */
async function refreshBinanceTail(instrument: Instrument, interval: Interval, key: string, series: Series): Promise<void> {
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

async function refreshTail(instrument: Instrument, interval: Interval): Promise<void> {
  const key = keyOf(instrument.symbol, interval);
  const series = cache.get(key);
  if (!series || series.precision !== instrument.pricePrecision) return;
  if (binanceMarket(instrument)) return refreshBinanceTail(instrument, interval, key, series);
  const now = Date.now();
  const last = series.bars[series.bars.length - 1];
  const step = INTERVAL_MS[interval];
  // Re-read a few finished bars too: their final values can arrive late.
  const overlap = isIntraday(interval) ? 3 * step : interval === '1D' ? 7 * DAY_MS : 21 * DAY_MS;
  const chunk = CHUNK_DAYS[interval];
  const earliest = Number.isFinite(chunk) ? now - chunk * DAY_MS : 0;
  const from = Math.max(limitStart(instrument, interval, now), earliest, (last?.time ?? now) - overlap);
  try {
    const fresh = await fetchWindow(instrument, interval, from, now + AHEAD_MS);
    if (cache.get(key) !== series) return;
    series.tailAt = Date.now();
    series.tailFailedAt = 0;
    if (fresh.length === 0) return;
    if (last && fresh[0].time > last.time + overlap) {
      // Too long since the last refresh to bridge the gap: start over on the next load.
      cache.delete(key);
    } else {
      series.bars = corrected(instrument, interval, merge(series.bars, fresh));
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
    // Decimals that differ: either is out of date, and the next read of the series sorts it out.
    if (!series || series.precision !== entry.instrument.pricePrecision || queues.has(key)) continue;
    const binance = binanceMarket(entry.instrument) !== null;
    const streamed = binance && now - series.streamAt < STREAM_FRESH_MS;
    const period = streamed ? BINANCE_STREAMED_TAIL_MS : binance ? BINANCE_TAIL_MS : isIntraday(entry.interval) ? INTRADAY_TAIL_MS : DAILY_TAIL_MS;
    if (now - series.tailAt < period || now - series.tailFailedAt < (binance ? BINANCE_TAIL_RETRY_MS : TAIL_RETRY_MS)) continue;
    void enqueue(key, () => refreshTail(entry.instrument, entry.interval));
  }
});

/** A Yahoo price past the newest loaded bar: a new bar has begun, so re-read the newest bars now. */
onStreamEvent((event, now, source) => {
  if (source !== 'yahoo' || event.type !== 'price' || event.marketHours !== 'regular') return;
  const instrument = findYahooInstrumentByStreamId(event.ticker);
  if (!instrument) return;
  for (const entry of wanted.values()) {
    if (entry.instrument !== instrument || !isIntraday(entry.interval)) continue;
    const series = cache.get(keyOf(instrument.symbol, entry.interval));
    const last = series?.bars[series.bars.length - 1];
    if (!series || !last || event.time < last.time + INTERVAL_MS[entry.interval]) continue;
    if (now - series.tailAt >= YAHOO_NEW_BAR_GAP_MS) series.tailAt = 0;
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
const wasLive: Record<Exclude<StreamSource, 'yahoo'>, boolean> = { binance: false, 'binance-spot': false };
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
