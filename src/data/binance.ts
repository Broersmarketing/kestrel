/**
 * Binance request paths, stream names and message parsing, for its USDⓈ-M futures (the
 * perpetuals) and its spot market. Pure: no network, no caches.
 *
 * Spot candlesticks (REST /api/v3/klines, stream <symbol>@kline_<interval>) have the same shape as
 * the futures ones, so one parser serves both; a spot page holds at most 1000 bars.
 *
 * Only public market data is used (no account, no API key):
 *  - REST /fapi/v1/klines        candlesticks; daily bars open at 00:00 UTC, weekly bars on Monday
 *  - REST /fapi/v1/premiumIndex  mark price, index price and funding
 *  - REST /fapi/v1/ticker/24hr   rolling 24-hour turnover and trade count
 *  - REST /fapi/v1/openInterest  contracts outstanding right now
 *  - REST /fapi/v1/fundingRate   settled funding payments
 *  - REST /futures/data/...      exchange statistics in 5-minute or hourly periods: open interest
 *                                history, long/short splits, taker buy/sell volume (last 30 days only)
 *  - stream <symbol>@kline_<interval>   the forming candlestick, pushed about every 250 ms
 *  - stream <symbol>@markPrice@1s       mark price, index price and funding, every second
 *
 * Numbers arrive as decimal strings. Volume is in the contract's base asset (BTC for BTCUSDT).
 */
import type { Candle, FundingPayment, Interval, LongShortSplit, PerpInfo } from '../types';

const BINANCE_INTERVAL: Record<Interval, string> = {
  '1m': '1m',
  '5m': '5m',
  '15m': '15m',
  '1h': '1h',
  '4h': '4h',
  '1D': '1d',
  '1W': '1w',
};

const FROM_BINANCE_INTERVAL: Readonly<Record<string, Interval>> = Object.fromEntries(
  Object.entries(BINANCE_INTERVAL).map(([interval, name]) => [name, interval as Interval]),
);

/** Which Binance market a request is for. */
export type BinanceMarket = 'futures' | 'spot';

/** Most bars one futures klines request can return. */
export const KLINE_LIMIT = 1500;

/** Most bars one klines request can return, per market. */
export const KLINE_LIMITS: Readonly<Record<BinanceMarket, number>> = { futures: KLINE_LIMIT, spot: 1000 };

const KLINES_ROOT: Readonly<Record<BinanceMarket, string>> = { futures: '/fapi/v1/klines', spot: '/api/v3/klines' };

/** Which bars a klines request asks for. Times are bar OPEN times in unix ms, both inclusive. */
export interface KlineWindow {
  /** Oldest bar wanted. Bars are returned ascending from here. */
  startTime?: number;
  /** Newest bar wanted. Without `startTime`, the `limit` bars up to here are returned. */
  endTime?: number;
  /** Max bars, 1 to the market's limit ({@link KLINE_LIMITS}). */
  limit: number;
}

/** Candlestick request. With neither time set it returns the latest `limit` bars. */
export function klinesPath(ticker: string, interval: Interval, window: KlineWindow, market: BinanceMarket = 'futures'): string {
  const limit = Math.min(KLINE_LIMITS[market], Math.max(1, Math.floor(window.limit)));
  let path = `${KLINES_ROOT[market]}?symbol=${encodeURIComponent(ticker)}&interval=${BINANCE_INTERVAL[interval]}`;
  if (window.startTime !== undefined) path += `&startTime=${Math.max(0, Math.floor(window.startTime))}`;
  if (window.endTime !== undefined) path += `&endTime=${Math.max(0, Math.floor(window.endTime))}`;
  return `${path}&limit=${limit}`;
}

/** Mark price, index price and funding of one contract. */
export function premiumIndexPath(ticker: string): string {
  return `/fapi/v1/premiumIndex?symbol=${encodeURIComponent(ticker)}`;
}

function toNumber(value: unknown): number {
  if (typeof value === 'number') return value;
  if (typeof value === 'string' && value.trim() !== '') return Number(value);
  return NaN;
}

function roundTo(value: number, precision: number): number {
  const factor = 10 ** precision;
  return Math.round(value * factor) / factor;
}

/**
 * Bars from a klines response: ascending, unique times, prices rounded to `pricePrecision`.
 * Rows that are malformed or carry a non-positive price are skipped; anything that is not a
 * klines array yields an empty list.
 */
export function parseKlines(json: unknown, pricePrecision: number): Candle[] {
  if (!Array.isArray(json)) return [];
  const candles: Candle[] = [];
  let lastTime = -Infinity;
  for (const row of json) {
    if (!Array.isArray(row) || row.length < 6) continue;
    const time = toNumber(row[0]);
    const open = toNumber(row[1]);
    const high = toNumber(row[2]);
    const low = toNumber(row[3]);
    const close = toNumber(row[4]);
    const volume = toNumber(row[5]);
    if (!Number.isFinite(time) || time <= lastTime) continue;
    if (!(open > 0) || !(high > 0) || !(low > 0) || !(close > 0)) continue;
    lastTime = time;
    candles.push(roundCandle({ time, open, high, low, close, volume }, pricePrecision));
  }
  return candles;
}

/**
 * A bar with prices rounded to `pricePrecision`, high and low kept around open and close, and a
 * volume that is never negative or NaN. Used for REST rows and stream events alike, so a bar
 * looks the same whichever way it arrived.
 */
export function roundCandle(raw: Candle, pricePrecision: number): Candle {
  return {
    time: raw.time,
    open: roundTo(raw.open, pricePrecision),
    high: roundTo(Math.max(raw.high, raw.open, raw.close), pricePrecision),
    low: roundTo(Math.min(raw.low, raw.open, raw.close), pricePrecision),
    close: roundTo(raw.close, pricePrecision),
    volume: Number.isFinite(raw.volume) && raw.volume > 0 ? raw.volume : 0,
  };
}

/**
 * Funding and reference prices from a premiumIndex response, for the app symbol `symbol`. Returns
 * null when the response carries no usable mark price.
 */
export function parsePremiumIndex(json: unknown, symbol: string): PerpInfo | null {
  if (typeof json !== 'object' || json === null || Array.isArray(json)) return null;
  const raw = json as Record<string, unknown>;
  const markPrice = toNumber(raw.markPrice);
  if (!(markPrice > 0)) return null;
  const nextFunding = toNumber(raw.nextFundingTime);
  const time = toNumber(raw.time);
  return {
    symbol,
    markPrice,
    indexPrice: toNumber(raw.indexPrice),
    fundingRate: toNumber(raw.lastFundingRate),
    nextFundingTime: Number.isFinite(nextFunding) && nextFunding > 0 ? nextFunding : null,
    time: Number.isFinite(time) && time > 0 ? time : Date.now(),
  };
}

/** Stream that pushes the forming bar of `interval`, e.g. 'btcusdt@kline_1m'. */
export function klineStreamName(ticker: string, interval: Interval): string {
  return `${ticker.toLowerCase()}@kline_${BINANCE_INTERVAL[interval]}`;
}

/** Stream that pushes mark price, index price and funding every second, e.g. 'btcusdt@markPrice@1s'. */
export function markPriceStreamName(ticker: string): string {
  return `${ticker.toLowerCase()}@markPrice@1s`;
}

/** A market-data message from a stream, reduced to what the app uses. Prices are not rounded yet. */
export type StreamEvent =
  | {
      type: 'kline';
      /** Exchange ticker in upper case, e.g. 'BTCUSDT'. */
      ticker: string;
      interval: Interval;
      /** The bar as of this message; it keeps changing until `closed`. */
      candle: Candle;
      /** True for the last message of a bar. */
      closed: boolean;
    }
  | {
      type: 'markPrice';
      ticker: string;
      markPrice: number;
      indexPrice: number;
      fundingRate: number;
      nextFundingTime: number | null;
      /** When the exchange produced these figures, unix ms. */
      time: number;
    };

/**
 * Reads one stream message, either bare or wrapped as `{ stream, data }`. Returns null for
 * anything that is not a usable kline or mark-price event: replies to subscribe requests, error
 * messages, event types the app does not use, malformed payloads.
 */
export function parseStreamMessage(json: unknown): StreamEvent | null {
  if (typeof json !== 'object' || json === null) return null;
  const outer = json as Record<string, unknown>;
  const payload = typeof outer.data === 'object' && outer.data !== null ? (outer.data as Record<string, unknown>) : outer;
  const ticker = typeof payload.s === 'string' ? payload.s.toUpperCase() : '';
  if (ticker === '') return null;

  if (payload.e === 'kline' && typeof payload.k === 'object' && payload.k !== null) {
    const k = payload.k as Record<string, unknown>;
    const interval = typeof k.i === 'string' ? FROM_BINANCE_INTERVAL[k.i] : undefined;
    const candle: Candle = {
      time: toNumber(k.t),
      open: toNumber(k.o),
      high: toNumber(k.h),
      low: toNumber(k.l),
      close: toNumber(k.c),
      volume: toNumber(k.v),
    };
    if (!interval || !Number.isFinite(candle.time)) return null;
    if (!(candle.open > 0) || !(candle.high > 0) || !(candle.low > 0) || !(candle.close > 0)) return null;
    return { type: 'kline', ticker, interval, candle, closed: k.x === true };
  }

  if (payload.e === 'markPriceUpdate') {
    const markPrice = toNumber(payload.p);
    if (!(markPrice > 0)) return null;
    const nextFunding = toNumber(payload.T);
    const time = toNumber(payload.E);
    return {
      type: 'markPrice',
      ticker,
      markPrice,
      indexPrice: toNumber(payload.i),
      fundingRate: toNumber(payload.r),
      nextFundingTime: Number.isFinite(nextFunding) && nextFunding > 0 ? nextFunding : null,
      time: Number.isFinite(time) && time > 0 ? time : Date.now(),
    };
  }
  return null;
}

/** Rolling 24-hour statistics of one contract. */
export function ticker24hPath(ticker: string): string {
  return `/fapi/v1/ticker/24hr?symbol=${encodeURIComponent(ticker)}`;
}

/** Contracts outstanding right now. */
export function openInterestPath(ticker: string): string {
  return `/fapi/v1/openInterest?symbol=${encodeURIComponent(ticker)}`;
}

/** Hourly open interest over the last day: 25 readings, so the oldest is about 24 hours back. */
export function openInterestHistoryPath(ticker: string): string {
  return `/futures/data/openInterestHist?symbol=${encodeURIComponent(ticker)}&period=1h&limit=25`;
}

/** Latest long/short split of all accounts with a position. */
export function accountRatioPath(ticker: string): string {
  return `/futures/data/globalLongShortAccountRatio?symbol=${encodeURIComponent(ticker)}&period=5m&limit=1`;
}

/** Latest long/short split of the largest traders' positions. */
export function topTraderRatioPath(ticker: string): string {
  return `/futures/data/topLongShortPositionRatio?symbol=${encodeURIComponent(ticker)}&period=5m&limit=1`;
}

/** Taker buy and sell volume of the last 24 complete hours. */
export function takerVolumePath(ticker: string): string {
  return `/futures/data/takerlongshortRatio?symbol=${encodeURIComponent(ticker)}&period=1h&limit=24`;
}

/** Funding payments settled since `startTime` (unix ms), oldest first. */
export function fundingHistoryPath(ticker: string, startTime: number): string {
  return `/fapi/v1/fundingRate?symbol=${encodeURIComponent(ticker)}&startTime=${Math.max(0, Math.floor(startTime))}&limit=1000`;
}

function record(json: unknown): Record<string, unknown> | null {
  return typeof json === 'object' && json !== null && !Array.isArray(json) ? (json as Record<string, unknown>) : null;
}

/** 24-hour turnover (quote currency) and trade count; null when neither is usable. */
export function parseTicker24h(json: unknown): { quoteVolume: number | null; trades: number | null } | null {
  const raw = record(json);
  if (!raw) return null;
  const quoteVolume = toNumber(raw.quoteVolume);
  const trades = toNumber(raw.count);
  const result = {
    quoteVolume: Number.isFinite(quoteVolume) && quoteVolume >= 0 ? quoteVolume : null,
    trades: Number.isFinite(trades) && trades >= 0 ? Math.round(trades) : null,
  };
  return result.quoteVolume === null && result.trades === null ? null : result;
}

/** Open interest in contracts (base asset); null when missing or negative. */
export function parseOpenInterest(json: unknown): number | null {
  const raw = record(json);
  const value = raw ? toNumber(raw.openInterest) : NaN;
  return Number.isFinite(value) && value >= 0 ? value : null;
}

/**
 * Percent change from the hourly reading closest to 24 hours before `now` to `current`. Null when
 * the history holds no usable reading from between 20 and 28 hours back.
 */
export function openInterestChange(json: unknown, current: number, now: number): number | null {
  if (!Array.isArray(json) || !(current >= 0)) return null;
  const target = now - 24 * 3_600_000;
  let best: { distance: number; value: number } | null = null;
  for (const row of json) {
    const raw = record(row);
    if (!raw) continue;
    const time = toNumber(raw.timestamp);
    const value = toNumber(raw.sumOpenInterest);
    if (!Number.isFinite(time) || !(value > 0)) continue;
    const distance = Math.abs(time - target);
    if (distance > 4 * 3_600_000) continue;
    if (best === null || distance < best.distance) best = { distance, value };
  }
  return best === null ? null : ((current - best.value) / best.value) * 100;
}

/** The newest long/short split in a ratio response; null when there is none. */
export function parseLongShort(json: unknown): LongShortSplit | null {
  if (!Array.isArray(json)) return null;
  let latest: LongShortSplit | null = null;
  for (const row of json) {
    const raw = record(row);
    if (!raw) continue;
    const long = toNumber(raw.longAccount);
    const short = toNumber(raw.shortAccount);
    const time = toNumber(raw.timestamp);
    if (!(long >= 0) || !(short >= 0) || long + short <= 0 || !Number.isFinite(time)) continue;
    const reported = toNumber(raw.longShortRatio);
    const ratio = reported > 0 ? reported : short > 0 ? long / short : NaN;
    if (!Number.isFinite(ratio)) continue;
    if (latest === null || time > latest.time) latest = { long, short, ratio, time };
  }
  return latest;
}

/** Taker buy and sell volume summed over every period in the response; null when empty. */
export function parseTakerVolume(json: unknown): { buyVolume: number; sellVolume: number; ratio: number } | null {
  if (!Array.isArray(json)) return null;
  let buyVolume = 0;
  let sellVolume = 0;
  let rows = 0;
  for (const row of json) {
    const raw = record(row);
    if (!raw) continue;
    const buy = toNumber(raw.buyVol);
    const sell = toNumber(raw.sellVol);
    if (!(buy >= 0) || !(sell >= 0)) continue;
    buyVolume += buy;
    sellVolume += sell;
    rows += 1;
  }
  if (rows === 0 || sellVolume <= 0) return null;
  return { buyVolume, sellVolume, ratio: buyVolume / sellVolume };
}

/** Settled funding payments, oldest first, without repeats; malformed rows are skipped. */
export function parseFundingHistory(json: unknown): FundingPayment[] {
  if (!Array.isArray(json)) return [];
  const payments: FundingPayment[] = [];
  for (const row of json) {
    const raw = record(row);
    if (!raw) continue;
    const time = toNumber(raw.fundingTime);
    const rate = toNumber(raw.fundingRate);
    if (!Number.isFinite(time) || time <= 0 || !Number.isFinite(rate)) continue;
    payments.push({ time, rate });
  }
  payments.sort((a, b) => a.time - b.time);
  return payments.filter((payment, i) => i === 0 || payment.time !== payments[i - 1].time);
}
