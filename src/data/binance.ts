/**
 * Binance USDⓈ-M futures request paths, stream names and message parsing. Pure: no network, no
 * caches.
 *
 * Only public market data is used (no account, no API key):
 *  - REST /fapi/v1/klines        candlesticks; daily bars open at 00:00 UTC, weekly bars on Monday
 *  - REST /fapi/v1/premiumIndex  mark price, index price and funding
 *  - stream <symbol>@kline_<interval>   the forming candlestick, pushed about every 250 ms
 *  - stream <symbol>@markPrice@1s       mark price, index price and funding, every second
 *
 * Numbers arrive as decimal strings. Volume is in the contract's base asset (BTC for BTCUSDT).
 */
import type { Candle, Interval, PerpInfo } from '../types';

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

/** Most bars one klines request can return. */
export const KLINE_LIMIT = 1500;

/** Which bars a klines request asks for. Times are bar OPEN times in unix ms, both inclusive. */
export interface KlineWindow {
  /** Oldest bar wanted. Bars are returned ascending from here. */
  startTime?: number;
  /** Newest bar wanted. Without `startTime`, the `limit` bars up to here are returned. */
  endTime?: number;
  /** Max bars, 1 to {@link KLINE_LIMIT}. */
  limit: number;
}

/** Candlestick request. With neither time set it returns the latest `limit` bars. */
export function klinesPath(ticker: string, interval: Interval, window: KlineWindow): string {
  const limit = Math.min(KLINE_LIMIT, Math.max(1, Math.floor(window.limit)));
  let path = `/fapi/v1/klines?symbol=${encodeURIComponent(ticker)}&interval=${BINANCE_INTERVAL[interval]}`;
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
