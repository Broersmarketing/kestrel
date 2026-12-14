/**
 * Coin logos, as Binance shows them: an image on Binance's image server per coin, listed in
 * coinLogos.generated.ts (npm run update:coins). The browser loads them from there, as it loads
 * prices from Binance; coins without one (and every other asset class) get null.
 */
import { COIN_LOGO_HOST, COIN_LOGOS } from './coinLogos.generated';
import { findInstrument } from './universe';

/** A contract multiplier in front of the coin: 1000PEPE, 1MBABYDOGE. */
const MULTIPLIER = /^(1000000|100000|10000|1000|1M)(?=[A-Z0-9])/;

/**
 * The coin a symbol trades, whichever market it is on: BTC for BTCUSD (Yahoo Finance), BTCUSDT
 * (Binance spot) and BTC-PERP; PEPE for 1000PEPE-PERP. Null for anything that is not a coin.
 */
export function coinOf(symbol: string): string | null {
  const instrument = findInstrument(symbol);
  if (!instrument) return null;
  if (instrument.assetClass === 'crypto' && instrument.source === 'yahoo') return instrument.ticker.replace(/-USD$/, '');
  if (instrument.assetClass !== 'crypto' && instrument.assetClass !== 'perp') return null;
  return instrument.ticker.replace(/USDT$/, '').replace(MULTIPLIER, '');
}

/** Address of the logo of the coin `symbol` trades, or null when there is none. */
export function coinLogoUrl(symbol: string): string | null {
  const coin = coinOf(symbol);
  const path = coin === null ? undefined : COIN_LOGOS[coin];
  return path === undefined ? null : `${COIN_LOGO_HOST}${path}`;
}
