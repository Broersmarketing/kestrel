/**
 * Test double for the market-data layer (src/data). Store tests replace that module with
 * `fakeDataModule` so they control the instrument universe and every quote:
 *
 *   vi.mock('../data', async () => (await import('./testing/fakeData')).fakeDataModule);
 *
 * Not part of the public store API and never imported by application code.
 */
// The real descriptions of the data sources: plain constants, so the labels in tests match the app's.
import { coinOfBase } from '../../data/coinCodes';
import { getSessionSpec } from '../../data/sessions';
import { DATA_SOURCES } from '../../data/sources';
import type { AssetClass, DataSourceId, DataSourceInfo, Quote, SessionId, SymbolInfo } from '../../types';

function info(
  symbol: string,
  name: string,
  assetClass: AssetClass,
  overrides: Partial<SymbolInfo> = {},
): SymbolInfo {
  const session: SessionId = assetClass === 'crypto' || assetClass === 'perp' ? 'crypto' : assetClass === 'forex' ? 'fx' : 'us-equity';
  return {
    symbol,
    name,
    assetClass,
    exchange: assetClass === 'forex' ? 'FX' : assetClass === 'crypto' ? 'CRYPTO' : assetClass === 'index' ? 'INDEX' : 'NASDAQ',
    currency: 'USD',
    pricePrecision: 2,
    minTick: 0.01,
    session,
    tradable: assetClass !== 'index',
    qtyPrecision: 0,
    category: assetClass === 'stock' ? 'Technology' : 'Other',
    ...overrides,
  };
}

/** The fake universe, in display order. */
export const FAKE_SYMBOLS: readonly SymbolInfo[] = [
  info('AAPL', 'Apple Inc.', 'stock'),
  info('MSFT', 'Microsoft Corporation', 'stock'),
  info('NVDA', 'NVIDIA Corporation', 'stock'),
  info('GOOGL', 'Alphabet Inc.', 'stock'),
  info('AMZN', 'Amazon.com, Inc.', 'stock'),
  info('JPM', 'JPMorgan Chase & Co.', 'stock', { category: 'Financials' }),
  info('SPY', 'S&P 500 ETF', 'etf'),
  info('QQQ', 'Nasdaq 100 ETF', 'etf'),
  info('GLD', 'Gold ETF', 'etf'),
  info('TLT', '20+ Year Treasury ETF', 'etf'),
  info('EURUSD', 'Euro / US Dollar', 'forex', { pricePrecision: 5, minTick: 0.00001 }),
  info('USDJPY', 'US Dollar / Japanese Yen', 'forex', { pricePrecision: 3, minTick: 0.001, currency: 'JPY' }),
  info('BTCUSDT', 'Bitcoin', 'crypto', { qtyPrecision: 4 }),
  info('ETHUSDT', 'Ethereum', 'crypto', { qtyPrecision: 4 }),
  info('SPX', 'S&P 500 Index', 'index'),
  info('NDX', 'Nasdaq 100 Index', 'index'),
];

const BASE_PRICES: Record<string, number> = {
  AAPL: 200,
  MSFT: 400,
  NVDA: 120,
  GOOGL: 170,
  AMZN: 190,
  JPM: 210,
  SPY: 550,
  QQQ: 480,
  GLD: 230,
  TLT: 95,
  EURUSD: 1.085,
  USDJPY: 151.25,
  BTCUSDT: 65000,
  ETHUSDT: 3200,
  SPX: 5500,
  NDX: 19500,
};

interface QuoteOverride {
  price?: number;
  bid?: number;
  ask?: number;
  marketOpen?: boolean;
  time?: number;
  dayVolume?: number;
}

const overrides = new Map<string, QuoteOverride>();
let failing = false;
let quoteCalls: string[] = [];
let keptReports: string[][] = [];

/** Builds a complete Quote around a price; `bid` / `ask` default to one cent either side. */
export function makeQuote(symbol: string, partial: QuoteOverride = {}): Quote {
  const price = partial.price ?? BASE_PRICES[symbol] ?? 100;
  const prevClose = BASE_PRICES[symbol] ?? price;
  return {
    symbol,
    price,
    bid: partial.bid ?? Math.round((price - 0.01) * 1e6) / 1e6,
    ask: partial.ask ?? Math.round((price + 0.01) * 1e6) / 1e6,
    time: partial.time ?? 0,
    prevClose,
    change: price - prevClose,
    changePct: ((price - prevClose) / prevClose) * 100,
    dayOpen: prevClose,
    dayHigh: Math.max(price, prevClose),
    dayLow: Math.min(price, prevClose),
    dayVolume: partial.dayVolume ?? 1_000_000,
    marketOpen: partial.marketOpen ?? true,
  };
}

/** Controls for the fake market. */
export const fakeMarket = {
  /** Fixes (part of) a symbol's quote until `reset`. Unspecified fields keep their defaults. */
  setQuote(symbol: string, quote: QuoteOverride): void {
    overrides.set(symbol, { ...overrides.get(symbol), ...quote });
  },
  /** Makes every data function throw, as the unimplemented contract stubs do. */
  setFailing(value: boolean): void {
    failing = value;
  },
  /** Symbols `getQuote` was called with since the last `clearCalls` / `reset`. */
  quoteCalls(): string[] {
    return quoteCalls;
  },
  clearCalls(): void {
    quoteCalls = [];
  },
  /** Every set of symbols reported to `keepSymbolsInUse` since the last `reset`, oldest first. */
  keptReports(): string[][] {
    return keptReports;
  },
  reset(): void {
    overrides.clear();
    failing = false;
    quoteCalls = [];
    keptReports = [];
  },
};

const IDLE_STATUS = { state: 'idle' as const, lastSuccessAt: null, message: null };

function guard(): void {
  if (failing) throw new Error('data layer unavailable');
}

function getSymbol(symbol: string): SymbolInfo | undefined {
  guard();
  const ticker = String(symbol).trim().toUpperCase();
  return FAKE_SYMBOLS.find((entry) => entry.symbol === ticker);
}

function getSymbolQuietly(symbol: string): SymbolInfo | undefined {
  const ticker = String(symbol).trim().toUpperCase();
  return FAKE_SYMBOLS.find((entry) => entry.symbol === ticker);
}

/**
 * Stand-in for the exports of src/data that the stores and most components use. Prices are frozen
 * unless a test changes them through `fakeMarket.setQuote`, and a quote is available at once (the
 * real layer returns null until the source has answered). Every quote is stamped with the time it
 * was requested for (`now`, or the current time), so `time` advances from tick to tick even when
 * nothing else moves. The data-status and change-notification exports are inert.
 */
export const fakeDataModule = {
  DATA_SOURCES,
  listDataSources: (): DataSourceInfo[] => [DATA_SOURCES.yahoo, DATA_SOURCES.binance],
  // Every instrument of the fake universe is served by the default source.
  getDataSource: (_symbol: string): DataSourceInfo => DATA_SOURCES.yahoo,
  dataSourcesOf: (symbols: Iterable<string>): DataSourceInfo[] => (Array.from(symbols).some((symbol) => getSymbolQuietly(symbol)) ? [DATA_SOURCES.yahoo] : []),
  dataSourcesOfClass: (): DataSourceInfo[] => [DATA_SOURCES.yahoo],
  subscribeDataSources: (): (() => void) => () => {},
  getDataSourcesVersion: (): number => 0,
  isStreamLive: (): boolean => false,
  getPerpInfo: (_symbol: string): null => null,
  PERP_INFO_POLL_MS: 5_000,
  subscribeMarketData: (): (() => void) => () => {},
  getMarketDataVersion: (): number => 0,
  getDataStatus: (_source?: DataSourceId): { state: 'idle' | 'ok' | 'error'; lastSuccessAt: number | null; message: string | null } => IDLE_STATUS,
  subscribeDataStatus: (): (() => void) => () => {},
  retryQuotesNow: (): void => {},
  // The real exchange calendar: plain data, no network.
  getSessionSpec,
  // No logos: rows show their letter.
  logoUrl: (): string | null => null,
  // Plain string handling: the real one.
  coinOfBase,
  // The fake universe never grows: the worldwide search finds nothing.
  getUniverseVersion: (): number => 0,
  subscribeUniverse: (): (() => void) => () => {},
  canSearchWorldwide: (): boolean => false,
  isListingAbroad: (): boolean => false,
  searchWorldwide: async (): Promise<SymbolInfo[]> => [],
  adoptSymbol: async (): Promise<void> => {},
  keepSymbolsInUse: (symbols: Iterable<string>): void => {
    keptReports.push(Array.from(symbols));
  },
  forgetKeptSymbols: (): void => {},
  listSymbols(): SymbolInfo[] {
    guard();
    return [...FAKE_SYMBOLS];
  },
  getSymbol,
  getQuote(symbol: string, now?: number): Quote {
    guard();
    const found = getSymbol(symbol);
    if (!found) throw new Error(`Unknown symbol: ${symbol}`);
    quoteCalls.push(found.symbol);
    const override = overrides.get(found.symbol);
    return makeQuote(found.symbol, { ...override, time: override?.time ?? now ?? Date.now() });
  },
};
