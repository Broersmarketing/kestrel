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
import { DATA_SOURCES } from '../../data/sources';
import type { AssetClass, DataSourceId, DataSourceInfo, Quote, SymbolInfo } from '../../types';

function info(
  symbol: string,
  name: string,
  assetClass: AssetClass,
  overrides: Partial<SymbolInfo> = {},
): SymbolInfo {
  return {
    symbol,
    name,
    assetClass,
    exchange: 'BINANCE',
    currency: 'USDT',
    pricePrecision: 2,
    minTick: 0.01,
    qtyPrecision: 0,
    category: assetClass === 'perp' ? 'USDT-margined perpetual' : 'Spot pair',
    ...overrides,
  };
}

/** The fake universe, in display order. Quantity and price decimals are chosen to suit the tests. */
export const FAKE_SYMBOLS: readonly SymbolInfo[] = [
  info('BTCUSDT', 'Bitcoin / TetherUS', 'crypto'),
  info('ETHUSDT', 'Ethereum / TetherUS', 'crypto'),
  info('SOLUSDT', 'Solana / TetherUS', 'crypto'),
  info('BNBUSDT', 'BNB / TetherUS', 'crypto'),
  info('ADAUSDT', 'Cardano / TetherUS', 'crypto'),
  info('XRPUSDT', 'XRP / TetherUS', 'crypto'),
  info('LTCUSDT', 'Litecoin / TetherUS', 'crypto'),
  info('BTC-PERP', 'Bitcoin USDT Perpetual', 'perp'),
  info('ETH-PERP', 'Ethereum USDT Perpetual', 'perp'),
  info('SOL-PERP', 'Solana USDT Perpetual', 'perp'),
  info('XRP-PERP', 'XRP USDT Perpetual', 'perp'),
  info('DOGEUSDT', 'Dogecoin / TetherUS', 'crypto', { pricePrecision: 5, minTick: 0.00001 }),
  info('LINKUSDT', 'Chainlink / TetherUS', 'crypto', { pricePrecision: 3, minTick: 0.001 }),
  info('AVAXUSDT', 'Avalanche / TetherUS', 'crypto', { qtyPrecision: 4 }),
  info('DOTUSDT', 'Polkadot / TetherUS', 'crypto', { qtyPrecision: 4 }),
  info('BNB-PERP', 'BNB USDT Perpetual', 'perp'),
  info('DOGE-PERP', 'Dogecoin USDT Perpetual', 'perp'),
];

const BASE_PRICES: Record<string, number> = {
  BTCUSDT: 200,
  ETHUSDT: 400,
  SOLUSDT: 120,
  BNBUSDT: 310,
  ADAUSDT: 170,
  XRPUSDT: 190,
  LTCUSDT: 210,
  'BTC-PERP': 550,
  'ETH-PERP': 480,
  'SOL-PERP': 230,
  'XRP-PERP': 95,
  DOGEUSDT: 1.085,
  LINKUSDT: 151.25,
  AVAXUSDT: 65000,
  DOTUSDT: 3200,
  'BNB-PERP': 5500,
  'DOGE-PERP': 19500,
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
  reset(): void {
    overrides.clear();
    failing = false;
    quoteCalls = [];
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
  listDataSources: (): DataSourceInfo[] => [DATA_SOURCES['binance-spot'], DATA_SOURCES.binance],
  // Every instrument of the fake universe is served by the default source.
  getDataSource: (_symbol: string): DataSourceInfo => DATA_SOURCES['binance-spot'],
  dataSourcesOf: (symbols: Iterable<string>): DataSourceInfo[] => (Array.from(symbols).some((symbol) => getSymbolQuietly(symbol)) ? [DATA_SOURCES['binance-spot']] : []),
  dataSourcesOfClass: (): DataSourceInfo[] => [DATA_SOURCES['binance-spot']],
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
  // No logos: rows show their letter.
  logoUrl: (): string | null => null,
  // Plain string handling: the real one.
  coinOfBase,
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
