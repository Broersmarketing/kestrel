/**
 * Coin logos, as Binance shows them: an image on Binance's image server per coin, listed in
 * coinLogos.generated.ts (npm run update:coins). The browser loads them from there, as it loads
 * prices from Binance; coins without one (and every other asset class) get null.
 */
import { assetCodes, coinOfBase } from './coinCodes';
import { COIN_LOGO_HOST, COIN_LOGOS } from './coinLogos.generated';
import { findInstrument } from './universe';

/** The base of a symbol's market as written there (BTC, 1000SATS, 1000PEPE), or null for anything that is not a coin. */
function baseOf(symbol: string): string | null {
  const instrument = findInstrument(symbol);
  if (!instrument) return null;
  if (instrument.assetClass === 'crypto' && instrument.source === 'yahoo') return instrument.ticker.replace(/-USD$/, '');
  if (instrument.assetClass !== 'crypto' && instrument.assetClass !== 'perp') return null;
  return instrument.ticker.replace(/USDT$/, '');
}

/**
 * The coin a symbol trades, whichever market it is on: BTC for BTCUSD (Yahoo Finance), BTCUSDT
 * (Binance spot) and BTC-PERP; PEPE for 1000PEPE-PERP. Null for anything that is not a coin.
 */
export function coinOf(symbol: string): string | null {
  const base = baseOf(symbol);
  return base === null ? null : coinOfBase(base);
}

/**
 * Address of the logo of the coin `symbol` trades, or null when there is none: looked up under
 * the market's base as written (1000SATS), then under its coin (PEPE for 1000PEPE).
 */
export function coinLogoUrl(symbol: string): string | null {
  const base = baseOf(symbol);
  if (base === null) return null;
  for (const code of assetCodes(base)) {
    if (Object.hasOwn(COIN_LOGOS, code)) return `${COIN_LOGO_HOST}${COIN_LOGOS[code]}`;
  }
  return null;
}
