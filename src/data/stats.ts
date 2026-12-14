/**
 * Per-symbol detail: the current session's open / high / low / volume, the 52-week range and
 * statistics derived from one year of daily bars. One request per symbol (Yahoo Finance's chart
 * API, or Binance's daily klines for a perpetual), refreshed about once a minute while the symbol
 * is being looked at.
 */
import type { Candle, SymbolStats } from '../types';
import { klinesPath, parseKlines } from './binance';
import { notifyDataChanged, registerTask, want } from './scheduler';
import { isAbortError, request, withAbort } from './transport';
import { binanceMarket, requireInstrument } from './universe';
import type { Instrument } from './universe';
import { chartRangePath, parseChart, repairDailyForexCloses } from './yahoo';
import type { ChartMeta } from './yahoo';

const DAY_MS = 86_400_000;
const REFRESH_MS = 60_000;
const WANTED_MS = 90_000;
const RETRY_MS = 20_000;
const MAX_STARTS_PER_RUN = 2;
/** A year of daily bars plus the forming one. */
const PERP_DAILY_BARS = 366;

/** Metadata for a source whose response carries bars only: everything is derived from the bars. */
const NO_META: ChartMeta = Object.freeze({
  gmtoffset: 0,
  regularMarketPrice: null,
  regularMarketTime: null,
  dayHigh: null,
  dayLow: null,
  dayVolume: null,
  week52High: null,
  week52Low: null,
  firstTradeDate: null,
  regularStart: null,
  regularEnd: null,
});

interface Detail {
  meta: ChartMeta;
  daily: Candle[];
  fetchedAt: number;
}

/** The current (or most recent) session's figures for one symbol. */
export interface DayFigures {
  open: number;
  high: number;
  low: number;
  volume: number;
}

const details = new Map<string, Detail>();
const inflight = new Map<string, Promise<Detail>>();
const wanted = new Map<string, number>();
const failedAt = new Map<string, number>();

function load(instrument: Instrument): Promise<Detail> {
  const running = inflight.get(instrument.symbol);
  if (running) return running;
  const market = binanceMarket(instrument);
  const binance = market !== null;
  const path = market ? klinesPath(instrument.ticker, '1D', { limit: PERP_DAILY_BARS }, market) : chartRangePath(instrument.ticker, '1D', '1y');
  const promise = request(path)
    .then((json) => {
      const { candles, meta } = binance
        ? { candles: parseKlines(json, instrument.pricePrecision), meta: NO_META }
        : parseChart(json, '1D', instrument.pricePrecision);
      const daily = instrument.assetClass === 'forex' ? repairDailyForexCloses(candles) : candles;
      const detail: Detail = { meta, daily, fetchedAt: Date.now() };
      details.set(instrument.symbol, detail);
      failedAt.delete(instrument.symbol);
      notifyDataChanged();
      return detail;
    })
    .catch((error: unknown) => {
      failedAt.set(instrument.symbol, Date.now());
      throw error;
    })
    .finally(() => {
      inflight.delete(instrument.symbol);
    });
  inflight.set(instrument.symbol, promise);
  return promise;
}

function closeAtOrBefore(daily: readonly Candle[], time: number): number | null {
  for (let i = daily.length - 1; i >= 0; i -= 1) {
    if (daily[i].time <= time) return daily[i].close;
  }
  return null;
}

function percentChange(from: number | null, to: number): number | null {
  return from === null || from <= 0 ? null : ((to - from) / from) * 100;
}

function compute(instrument: Instrument, detail: Detail): SymbolStats {
  const { meta, daily } = detail;
  const last = daily[daily.length - 1];
  const price = meta.regularMarketPrice ?? last?.close ?? NaN;
  const reference = last?.time ?? Date.now();

  let high = -Infinity;
  let low = Infinity;
  for (const bar of daily) {
    if (bar.high > high) high = bar.high;
    if (bar.low < low) low = bar.low;
  }

  // Completed sessions only: the forming bar would drag the averages down.
  const completed = daily.slice(0, -1).slice(-30);
  const avgVolume = completed.length > 0 ? completed.reduce((sum, bar) => sum + bar.volume, 0) / completed.length : NaN;

  const returns: number[] = [];
  const recent = daily.slice(-31);
  for (let i = 1; i < recent.length; i += 1) {
    if (recent[i - 1].close > 0 && recent[i].close > 0) returns.push(Math.log(recent[i].close / recent[i - 1].close));
  }
  let volatility30d = NaN;
  if (returns.length >= 5) {
    const mean = returns.reduce((sum, r) => sum + r, 0) / returns.length;
    const variance = returns.reduce((sum, r) => sum + (r - mean) ** 2, 0) / (returns.length - 1);
    const sessionsPerYear = instrument.session === 'crypto' ? 365 : 252;
    volatility30d = Math.sqrt(variance * sessionsPerYear) * 100;
  }

  const yearStart = Date.UTC(new Date(reference).getUTCFullYear(), 0, 1);
  const first = daily[0];
  const coversYear = first !== undefined && reference - first.time >= 350 * DAY_MS;

  return {
    symbol: instrument.symbol,
    week52High: meta.week52High ?? (Number.isFinite(high) ? high : NaN),
    week52Low: meta.week52Low ?? (Number.isFinite(low) ? low : NaN),
    avgVolume,
    // Not provided by this data source.
    marketCap: null,
    perf: {
      w1: percentChange(closeAtOrBefore(daily, reference - 7 * DAY_MS), price),
      m1: percentChange(closeAtOrBefore(daily, reference - 30 * DAY_MS), price),
      m3: percentChange(closeAtOrBefore(daily, reference - 91 * DAY_MS), price),
      ytd: percentChange(closeAtOrBefore(daily, yearStart - 1), price),
      y1: coversYear ? percentChange(first.close, price) : null,
    },
    volatility30d,
  };
}

/**
 * Loads (or reuses, when younger than `maxAgeMs`) the statistics for `symbol`. Rejects for an
 * unknown symbol, when the source cannot be reached, or with an AbortError.
 */
export async function fetchStats(symbol: string, options: { signal?: AbortSignal; maxAgeMs?: number } = {}): Promise<SymbolStats> {
  const instrument = requireInstrument(symbol);
  wanted.set(instrument.symbol, Date.now());
  want();
  const cached = details.get(instrument.symbol);
  const maxAge = options.maxAgeMs ?? REFRESH_MS;
  if (cached && Date.now() - cached.fetchedAt < maxAge) return compute(instrument, cached);
  try {
    return compute(instrument, await withAbort(load(instrument), options.signal));
  } catch (error) {
    // A failed refresh still has the previous numbers to offer.
    if (cached && !isAbortError(error)) return compute(instrument, cached);
    throw error;
  }
}

/**
 * The statistics already loaded for `symbol`. Throws for an unknown symbol and when nothing has
 * been loaded yet (use {@link fetchStats} to load). Reading keeps the symbol refreshed.
 */
export function getStats(symbol: string): SymbolStats {
  const instrument = requireInstrument(symbol);
  wanted.set(instrument.symbol, Date.now());
  want();
  const cached = details.get(instrument.symbol);
  if (!cached) throw new Error(`Statistics for ${instrument.symbol} have not been loaded yet.`);
  return compute(instrument, cached);
}

/**
 * The loaded session figures for `symbol` (canonical ticker), or null. Does not trigger loading:
 * only symbols whose statistics are being shown carry these figures.
 */
export function peekDayFigures(symbol: string): DayFigures | null {
  const detail = details.get(symbol);
  if (!detail) return null;
  const last = detail.daily[detail.daily.length - 1];
  if (!last) return null;
  return {
    open: last.open,
    high: detail.meta.dayHigh ?? last.high,
    low: detail.meta.dayLow ?? last.low,
    volume: detail.meta.dayVolume ?? last.volume,
  };
}

registerTask((now) => {
  let started = 0;
  for (const [symbol, at] of wanted) {
    if (now - at > WANTED_MS) {
      wanted.delete(symbol);
      continue;
    }
    if (started >= MAX_STARTS_PER_RUN) break;
    if (inflight.has(symbol)) continue;
    const cached = details.get(symbol);
    if (cached && now - cached.fetchedAt < REFRESH_MS) continue;
    if (now - (failedAt.get(symbol) ?? 0) < RETRY_MS) continue;
    started += 1;
    load(requireInstrument(symbol)).catch(() => undefined);
  }
});

/** Forget every loaded detail. */
export function clearStatsCache(): void {
  details.clear();
  wanted.clear();
  failedAt.clear();
}
