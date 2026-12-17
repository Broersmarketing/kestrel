/**
 * What an account remembers: the look of the app, the markets its owner follows and the chart
 * they start with. Stored with the account (see api/_lib/account/service.js) and applied to this
 * browser's workspace by ./apply.
 */
import { CHART_TYPES } from '../chart';
import type { ChartType } from '../chart';
import { DEFAULT_CHART_TYPE, DEFAULT_INTERVAL, DEFAULT_SYMBOL, PALETTE_IDS, THEME_PREFERENCES } from '../store';
import type { PaletteId, ThemePreference } from '../store';
import type { AssetClass, Interval } from '../types';
import { INTERVALS } from '../types';

/** A market someone can say they follow. */
export type MarketId = 'stocks' | 'etfs' | 'indices' | 'forex' | 'crypto' | 'perps';

/** One market of the sign-up choice. */
export interface MarketDef {
  id: MarketId;
  label: string;
  /** What it covers, in a few words. */
  blurb: string;
  assetClass: AssetClass;
  /** Symbols that stand for the market: they seed the "My markets" watchlist, in this order. */
  picks: readonly string[];
}

/** Every market, in display order. */
export const MARKETS: readonly MarketDef[] = [
  { id: 'stocks', label: 'US stocks', blurb: 'Shares on Nasdaq and the NYSE', assetClass: 'stock', picks: ['AAPL', 'MSFT', 'NVDA', 'AMZN', 'GOOGL', 'META', 'TSLA'] },
  { id: 'etfs', label: 'ETFs', blurb: 'Funds that track an index, a sector or a commodity', assetClass: 'etf', picks: ['SPY', 'QQQ', 'IWM', 'GLD', 'TLT'] },
  { id: 'indices', label: 'Indices', blurb: 'The S&P 500, the Nasdaq-100, the Dow', assetClass: 'index', picks: ['SPX', 'NDX', 'DJI', 'VIX'] },
  { id: 'forex', label: 'Forex', blurb: 'Currency pairs, around the clock on weekdays', assetClass: 'forex', picks: ['EURUSD', 'GBPUSD', 'USDJPY', 'AUDUSD', 'USDCHF'] },
  { id: 'crypto', label: 'Crypto', blurb: 'Coins priced in USDT, open every day', assetClass: 'crypto', picks: ['BTCUSDT', 'ETHUSDT', 'SOLUSDT', 'XRPUSDT', 'DOGEUSDT'] },
  { id: 'perps', label: 'Crypto perpetuals', blurb: 'Binance perpetual futures', assetClass: 'perp', picks: ['BTC-PERP', 'ETH-PERP', 'SOL-PERP', 'XRP-PERP', 'DOGE-PERP'] },
];

/** Every market id, in display order. */
export const MARKET_IDS: readonly MarketId[] = MARKETS.map((market) => market.id);

/** The chart someone starts with. */
export interface ChartDefaults {
  /** A canonical ticker. Not necessarily known to this browser: listings found abroad are kept per browser. */
  symbol: string;
  interval: Interval;
  chartType: ChartType;
}

/** An account's preferences. */
export interface Preferences {
  theme: ThemePreference;
  palette: PaletteId;
  /** In display order, without repeats. */
  markets: MarketId[];
  chart: ChartDefaults;
}

/** The preferences of a browser that has changed nothing. */
export const DEFAULT_PREFERENCES: Preferences = {
  theme: 'dark',
  palette: 'classic',
  markets: [],
  chart: { symbol: DEFAULT_SYMBOL, interval: DEFAULT_INTERVAL, chartType: DEFAULT_CHART_TYPE },
};

const TICKER_SHAPE = /^[A-Z0-9][A-Z0-9._/=^-]{0,31}$/;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function oneOf<T extends string>(value: unknown, allowed: readonly T[], fallback: T): T {
  return typeof value === 'string' && (allowed as readonly string[]).includes(value) ? (value as T) : fallback;
}

/**
 * Valid preferences from what the account service returned (or anything else). Each field that
 * is missing or not one this version of the app knows falls back to `fallback`.
 */
export function sanitizePreferences(raw: unknown, fallback: Preferences = DEFAULT_PREFERENCES): Preferences {
  const source = isRecord(raw) ? raw : {};
  const chart = isRecord(source.chart) ? source.chart : {};
  const symbol = typeof chart.symbol === 'string' ? chart.symbol.trim().toUpperCase() : '';
  return {
    theme: oneOf(source.theme, THEME_PREFERENCES, fallback.theme),
    palette: oneOf(source.palette, PALETTE_IDS, fallback.palette),
    markets: Array.isArray(source.markets) ? MARKET_IDS.filter((id) => (source.markets as unknown[]).includes(id)) : [...fallback.markets],
    chart: {
      symbol: TICKER_SHAPE.test(symbol) ? symbol : fallback.chart.symbol,
      interval: oneOf(chart.interval, INTERVALS, fallback.chart.interval),
      chartType: oneOf(chart.chartType, CHART_TYPES, fallback.chart.chartType),
    },
  };
}

/** Whether two sets of preferences say the same. */
export function samePreferences(a: Preferences, b: Preferences): boolean {
  return (
    a.theme === b.theme &&
    a.palette === b.palette &&
    a.markets.length === b.markets.length &&
    a.markets.every((id, index) => id === b.markets[index]) &&
    a.chart.symbol === b.chart.symbol &&
    a.chart.interval === b.chart.interval &&
    a.chart.chartType === b.chart.chartType
  );
}
