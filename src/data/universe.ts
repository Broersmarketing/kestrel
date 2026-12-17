/**
 * The instruments Kestrel can chart, which Binance market serves each one, and the ticker the
 * exchange knows it by.
 *
 *  - Written out here: a hand-picked set of perpetuals.
 *  - Generated lists: every Binance spot pair and perpetual (`npm run update:binance`).
 *
 * Only descriptive facts live here (names, venues, tick sizes). Every price, volume and statistic
 * is fetched from the data source at runtime; nothing in this file is a quote.
 */
import type { AssetClass, DataSourceId, SymbolInfo } from '../types';
import type { BinanceMarket } from './binance';
import { BINANCE_PERPS } from './binancePerps.generated';
import { BINANCE_SPOT } from './binanceSpot.generated';

/** A symbol plus where its data comes from. */
export interface Instrument extends SymbolInfo {
  /** The market that serves this instrument. */
  readonly source: DataSourceId;
  /** The ticker the exchange knows it by, e.g. 'BTCUSDT'. */
  readonly ticker: string;
}

function make(
  symbol: string,
  ticker: string,
  name: string,
  assetClass: AssetClass,
  category: string,
  pricePrecision: number,
  qtyPrecision: number,
  source: DataSourceId,
): Instrument {
  return Object.freeze({
    symbol,
    name,
    assetClass,
    exchange: 'BINANCE',
    currency: 'USDT',
    pricePrecision,
    minTick: 1 / 10 ** pricePrecision,
    qtyPrecision,
    category,
    source,
    ticker,
  });
}

/**
 * A USDT-margined perpetual future on Binance. Price and quantity decimals follow the contract's
 * tick and lot size on the exchange (checked against its exchange information in December 2026).
 */
function perp(base: string, coin: string, pricePrecision: number, qtyPrecision: number): Instrument {
  return make(`${base}-PERP`, `${base}USDT`, `${coin} USDT Perpetual`, 'perp', 'USDT-margined perpetual', pricePrecision, qtyPrecision, 'binance');
}

/** A coin traded against USDT on Binance's spot market, e.g. BTCUSDT. */
function spot(base: string, coin: string, pricePrecision: number, qtyPrecision: number): Instrument {
  return make(`${base}USDT`, `${base}USDT`, `${coin} / TetherUS`, 'crypto', 'Spot pair', pricePrecision, qtyPrecision, 'binance-spot');
}

/** The spot pairs listed first, in this order; the others follow alphabetically. */
const MAJOR_COINS: readonly string[] = ['BTC', 'ETH', 'SOL', 'BNB', 'XRP', 'DOGE', 'ADA', 'LINK', 'LTC'];

const HAND_PICKED_PERPS: readonly Instrument[] = [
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
];

/** Every spot pair: the major coins first, then the rest as generated (alphabetically). */
function spotPairs(): Instrument[] {
  const rank = (base: string): number => {
    const at = MAJOR_COINS.indexOf(base);
    return at < 0 ? MAJOR_COINS.length : at;
  };
  return BINANCE_SPOT.slice()
    .sort((a, b) => rank(a[0]) - rank(b[0]))
    .map(([base, name, price, qty]) => spot(base, name, price, qty));
}

/** Every perpetual: the hand-checked ones first, then the rest of the generated list. */
function perpetuals(): Instrument[] {
  const known = new Set(HAND_PICKED_PERPS.map((instrument) => instrument.symbol));
  const rest = BINANCE_PERPS.filter(([base]) => !known.has(`${base}-PERP`)).map(([base, name, price, qty]) => perp(base, name, price, qty));
  return [...HAND_PICKED_PERPS, ...rest];
}

function toPublic(s: Instrument): SymbolInfo {
  const { source: _source, ticker: _ticker, ...info } = s;
  return Object.freeze(info);
}

/** Every instrument in display order. */
const UNIVERSE: readonly Instrument[] = [...spotPairs(), ...perpetuals()];
const BY_TICKER = new Map<string, Instrument>(UNIVERSE.map((s) => [s.symbol, s]));
const BY_SOURCE_TICKER = new Map<string, Instrument>(UNIVERSE.map((s) => [`${s.source}:${s.ticker}`, s]));
const PUBLIC: readonly SymbolInfo[] = UNIVERSE.map(toPublic);
const PUBLIC_BY_TICKER = new Map<string, SymbolInfo>(PUBLIC.map((s) => [s.symbol, s]));

function normaliseTicker(symbol: unknown): string {
  return typeof symbol === 'string' ? symbol.trim().toUpperCase() : '';
}

/** Internal lookup including the data source and its ticker. Case-insensitive; `undefined` when unknown. */
export function findInstrument(symbol: string): Instrument | undefined {
  return BY_TICKER.get(symbol) ?? BY_TICKER.get(normaliseTicker(symbol));
}

/** Internal lookup by the ticker a market uses (exact case), e.g. ('binance', 'BTCUSDT'). */
export function findInstrumentByTicker(source: DataSourceId, ticker: string): Instrument | undefined {
  return BY_SOURCE_TICKER.get(`${source}:${ticker}`);
}

/** The Binance market that serves an instrument. */
export function binanceMarket(instrument: Instrument): BinanceMarket {
  return instrument.source === 'binance' ? 'futures' : 'spot';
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
 * All instruments, in a stable display order (spot pairs, then perpetuals). Returns a new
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
