/**
 * The instruments Kestrel can chart, which data source serves each one, and the ticker that
 * source knows it by.
 *
 * Only descriptive facts live here (names, venues, tick sizes). Every price, volume and statistic
 * is fetched from the data source at runtime; nothing in this file is a quote.
 */
import type { AssetClass, DataSourceId, SessionId, SymbolInfo } from '../types';
import type { BinanceMarket } from './binance';
import { BINANCE_PERPS } from './binancePerps.generated';
import { BINANCE_SPOT } from './binanceSpot.generated';

/** A symbol plus where its data comes from. */
export interface Instrument extends SymbolInfo {
  /** The provider that serves this instrument. */
  readonly source: DataSourceId;
  /**
   * The ticker the provider knows it by: for Yahoo Finance e.g. 'AAPL', 'EURUSD=X', 'BTC-USD',
   * '^GSPC'; for Binance futures e.g. 'BTCUSDT'.
   */
  readonly ticker: string;
}

function make(
  symbol: string,
  ticker: string,
  name: string,
  assetClass: AssetClass,
  exchange: string,
  category: string,
  pricePrecision: number,
  extra: Partial<SymbolInfo> = {},
  source: DataSourceId = 'yahoo',
): Instrument {
  const session: SessionId = assetClass === 'forex' ? 'fx' : assetClass === 'crypto' || assetClass === 'perp' ? 'crypto' : 'us-equity';
  return Object.freeze({
    symbol,
    name,
    assetClass,
    exchange,
    currency: 'USD',
    pricePrecision,
    minTick: 1 / 10 ** pricePrecision,
    session,
    tradable: assetClass !== 'index',
    qtyPrecision: 0,
    category,
    ...extra,
    source,
    ticker,
  });
}

const stock = (symbol: string, name: string, exchange: string, category: string): Instrument =>
  make(symbol, symbol, name, 'stock', exchange, category, 2);

const etf = (symbol: string, name: string, exchange: string, category: string): Instrument =>
  make(symbol, symbol, name, 'etf', exchange, category, 2);

function forex(symbol: string, name: string, category: string): Instrument {
  const quote = symbol.slice(3);
  return make(symbol, `${symbol}=X`, name, 'forex', 'FX', category, quote === 'JPY' ? 3 : 5, { currency: quote });
}

function crypto(symbol: string, name: string, category: string, pricePrecision: number, qtyPrecision: number): Instrument {
  return make(symbol, `${symbol.slice(0, -3)}-USD`, name, 'crypto', 'CRYPTO', category, pricePrecision, { qtyPrecision });
}

/**
 * A USDT-margined perpetual future on Binance. Price and quantity decimals follow the contract's
 * tick and lot size on the exchange (checked against its exchange information in December 2026).
 */
function perp(base: string, coin: string, pricePrecision: number, qtyPrecision: number): Instrument {
  return make(
    `${base}-PERP`,
    `${base}USDT`,
    `${coin} USDT Perpetual`,
    'perp',
    'BINANCE',
    'USDT-margined perpetual',
    pricePrecision,
    { qtyPrecision, currency: 'USDT' },
    'binance',
  );
}

/** A coin traded against USDT on Binance's spot market, e.g. BTCUSDT. */
function spot(base: string, coin: string, pricePrecision: number, qtyPrecision: number): Instrument {
  return make(`${base}USDT`, `${base}USDT`, `${coin} / TetherUS`, 'crypto', 'BINANCE', 'Spot pair', pricePrecision, { qtyPrecision, currency: 'USDT' }, 'binance-spot');
}

const index = (symbol: string, ticker: string, name: string, category: string): Instrument =>
  make(symbol, ticker, name, 'index', 'INDEX', category, 2);

/**
 * Adds every Binance market from the generated lists (refreshed with `npm run update:binance`):
 * spot pairs after the other crypto, perpetuals after the hand-checked ones above, each
 * alphabetically. A market already listed by hand keeps its entry.
 */
function withBinanceMarkets(list: readonly Instrument[]): Instrument[] {
  const known = new Set(list.map((instrument) => instrument.symbol));
  const pairs = BINANCE_SPOT.filter(([base]) => !known.has(`${base}USDT`)).map(([base, name, price, qty]) => spot(base, name, price, qty));
  const perps = BINANCE_PERPS.filter(([base]) => !known.has(`${base}-PERP`)).map(([base, name, price, qty]) => perp(base, name, price, qty));
  const lastOf = (assetClass: AssetClass): number => list.findLastIndex((instrument) => instrument.assetClass === assetClass) + 1;
  const afterCrypto = lastOf('crypto');
  const afterPerps = lastOf('perp');
  return [...list.slice(0, afterCrypto), ...pairs, ...list.slice(afterCrypto, afterPerps), ...perps, ...list.slice(afterPerps)];
}

const UNIVERSE: readonly Instrument[] = withBinanceMarkets([
  stock('AAPL', 'Apple Inc.', 'NASDAQ', 'Technology'),
  stock('MSFT', 'Microsoft Corporation', 'NASDAQ', 'Technology'),
  stock('NVDA', 'NVIDIA Corporation', 'NASDAQ', 'Semiconductors'),
  stock('AMZN', 'Amazon.com, Inc.', 'NASDAQ', 'Consumer Discretionary'),
  stock('GOOGL', 'Alphabet Inc. Class A', 'NASDAQ', 'Communication Services'),
  stock('META', 'Meta Platforms, Inc.', 'NASDAQ', 'Communication Services'),
  stock('TSLA', 'Tesla, Inc.', 'NASDAQ', 'Automotive'),
  stock('JPM', 'JPMorgan Chase & Co.', 'NYSE', 'Financials'),
  stock('V', 'Visa Inc.', 'NYSE', 'Financials'),
  stock('JNJ', 'Johnson & Johnson', 'NYSE', 'Health Care'),
  stock('WMT', 'Walmart Inc.', 'NYSE', 'Consumer Staples'),
  stock('XOM', 'Exxon Mobil Corporation', 'NYSE', 'Energy'),
  stock('DIS', 'The Walt Disney Company', 'NYSE', 'Communication Services'),
  stock('NFLX', 'Netflix, Inc.', 'NASDAQ', 'Communication Services'),
  stock('AMD', 'Advanced Micro Devices, Inc.', 'NASDAQ', 'Semiconductors'),
  stock('KO', 'The Coca-Cola Company', 'NYSE', 'Consumer Staples'),
  etf('SPY', 'SPDR S&P 500 ETF Trust', 'NYSE ARCA', 'Large-cap equity'),
  etf('QQQ', 'Invesco QQQ Trust', 'NASDAQ', 'Large-cap growth'),
  etf('IWM', 'iShares Russell 2000 ETF', 'NYSE ARCA', 'Small-cap equity'),
  etf('VTI', 'Vanguard Total Stock Market ETF', 'NYSE ARCA', 'Total market equity'),
  etf('GLD', 'SPDR Gold Shares', 'NYSE ARCA', 'Commodities'),
  etf('TLT', 'iShares 20+ Year Treasury Bond ETF', 'NASDAQ', 'Government bonds'),
  etf('EEM', 'iShares MSCI Emerging Markets ETF', 'NYSE ARCA', 'Emerging markets'),
  forex('EURUSD', 'Euro / US Dollar', 'Major pair'),
  forex('GBPUSD', 'British Pound / US Dollar', 'Major pair'),
  forex('USDJPY', 'US Dollar / Japanese Yen', 'Major pair'),
  forex('AUDUSD', 'Australian Dollar / US Dollar', 'Major pair'),
  forex('USDCAD', 'US Dollar / Canadian Dollar', 'Major pair'),
  forex('USDCHF', 'US Dollar / Swiss Franc', 'Major pair'),
  forex('NZDUSD', 'New Zealand Dollar / US Dollar', 'Major pair'),
  forex('EURGBP', 'Euro / British Pound', 'Cross pair'),
  crypto('BTCUSD', 'Bitcoin / US Dollar', 'Store of value', 2, 4),
  crypto('ETHUSD', 'Ethereum / US Dollar', 'Smart contract platform', 2, 4),
  crypto('SOLUSD', 'Solana / US Dollar', 'Smart contract platform', 2, 3),
  crypto('XRPUSD', 'XRP / US Dollar', 'Payments', 4, 1),
  crypto('ADAUSD', 'Cardano / US Dollar', 'Smart contract platform', 4, 1),
  crypto('DOGEUSD', 'Dogecoin / US Dollar', 'Meme coin', 5, 0),
  crypto('LINKUSD', 'Chainlink / US Dollar', 'Oracle network', 3, 2),
  crypto('LTCUSD', 'Litecoin / US Dollar', 'Payments', 2, 3),
  perp('BTC', 'Bitcoin', 1, 3),
  perp('ETH', 'Ethereum', 2, 3),
  perp('SOL', 'Solana', 2, 2),
  perp('BNB', 'BNB', 2, 2),
  perp('XRP', 'XRP', 4, 1),
  perp('DOGE', 'Dogecoin', 5, 0),
  perp('ADA', 'Cardano', 4, 0),
  perp('AVAX', 'Avalanche', 3, 0),
  perp('LINK', 'Chainlink', 3, 2),
  perp('LTC', 'Litecoin', 2, 3),
  perp('SUI', 'Sui', 4, 1),
  perp('DOT', 'Polkadot', 4, 1),
  perp('ZEC', 'Zcash', 2, 3),
  perp('HYPE', 'Hyperliquid', 3, 2),
  perp('NEAR', 'NEAR Protocol', 3, 0),
  perp('1000PEPE', 'Pepe ×1,000', 7, 0),
  perp('ENA', 'Ethena', 5, 0),
  perp('UNI', 'Uniswap', 3, 0),
  perp('ETC', 'Ethereum Classic', 3, 2),
  perp('AAVE', 'Aave', 2, 1),
  perp('WLD', 'Worldcoin', 4, 0),
  perp('TRUMP', 'Official Trump', 3, 2),
  perp('XMR', 'Monero', 2, 3),
  perp('FIL', 'Filecoin', 4, 1),
  perp('TRX', 'TRON', 5, 0),
  perp('APT', 'Aptos', 4, 1),
  perp('ARB', 'Arbitrum', 5, 1),
  perp('BCH', 'Bitcoin Cash', 2, 3),
  perp('TAO', 'Bittensor', 2, 3),
  perp('ONDO', 'Ondo', 4, 1),
  index('SPX', '^GSPC', 'S&P 500 Index', 'US equity index'),
  index('NDX', '^NDX', 'Nasdaq-100 Index', 'US equity index'),
  index('DJI', '^DJI', 'Dow Jones Industrial Average', 'US equity index'),
  index('IXIC', '^IXIC', 'Nasdaq Composite Index', 'US equity index'),
  index('RUT', '^RUT', 'Russell 2000 Index', 'US equity index'),
  index('VIX', '^VIX', 'Cboe Volatility Index', 'Volatility index'),
]);

const BY_TICKER: ReadonlyMap<string, Instrument> = new Map(UNIVERSE.map((s) => [s.symbol, s]));

function toPublic(s: Instrument): SymbolInfo {
  const { source: _source, ticker: _ticker, ...info } = s;
  return Object.freeze(info);
}

const PUBLIC: readonly SymbolInfo[] = UNIVERSE.map(toPublic);
const PUBLIC_BY_TICKER: ReadonlyMap<string, SymbolInfo> = new Map(PUBLIC.map((s) => [s.symbol, s]));

function normaliseTicker(symbol: unknown): string {
  return typeof symbol === 'string' ? symbol.trim().toUpperCase() : '';
}

/** Internal lookup including the data source and its ticker. Case-insensitive; `undefined` when unknown. */
export function findInstrument(symbol: string): Instrument | undefined {
  return BY_TICKER.get(symbol) ?? BY_TICKER.get(normaliseTicker(symbol));
}

const BY_SOURCE_TICKER: ReadonlyMap<string, Instrument> = new Map(UNIVERSE.map((s) => [`${s.source}:${s.ticker}`, s]));

/** Internal lookup by the ticker a provider uses (exact case), e.g. ('binance', 'BTCUSDT'). */
export function findInstrumentByTicker(source: DataSourceId, ticker: string): Instrument | undefined {
  return BY_SOURCE_TICKER.get(`${source}:${ticker}`);
}

/** The Binance market that serves an instrument, or null for one Binance does not serve. */
export function binanceMarket(instrument: Instrument): BinanceMarket | null {
  return instrument.source === 'binance' ? 'futures' : instrument.source === 'binance-spot' ? 'spot' : null;
}

/** Internal lookup that throws a descriptive Error for an unknown ticker. */
export function requireInstrument(symbol: string): Instrument {
  const found = findInstrument(symbol);
  if (!found) throw new Error(unknownSymbolMessage(symbol));
  return found;
}

/** Message used by every data function when a ticker is not part of the universe. */
export function unknownSymbolMessage(symbol: unknown): string {
  return `Unknown symbol "${String(symbol)}". Use listSymbols() or searchSymbols() to find valid tickers.`;
}

/**
 * All instruments, in a stable display order (stocks, ETFs, forex, crypto, perpetuals, indices). Returns a new
 * array on every call; the SymbolInfo objects are shared and frozen.
 */
export function listSymbols(): SymbolInfo[] {
  return PUBLIC.slice();
}

/**
 * Case-insensitive lookup by ticker (surrounding whitespace is ignored). Returns `undefined` for
 * an unknown ticker or a non-string argument. The returned object is frozen.
 */
export function getSymbol(symbol: string): SymbolInfo | undefined {
  return PUBLIC_BY_TICKER.get(symbol) ?? PUBLIC_BY_TICKER.get(normaliseTicker(symbol));
}
