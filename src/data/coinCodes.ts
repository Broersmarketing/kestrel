/**
 * How a coin is read out of a Binance market's base (1000PEPE, 1MBABYDOGE, BTC). Shared by the app
 * (coin logos, the round symbol icons) and by the scripts that generate its Binance lists and coin
 * logos, which import this file directly (Node strips the types): so it imports nothing and uses
 * no TypeScript beyond type annotations.
 */

/** A contract multiplier in front of the coin, as Binance writes it: 1000PEPE, 1000000MOG, 1MBABYDOGE. */
const MULTIPLIER = /^(1000000|100000|10000|1000|1M)(?=[A-Z0-9])/;

/** A base split into its multiplier and its coin ({ multiplier: '1000', coin: 'PEPE' } for 1000PEPE), or null when it has none. */
export function splitMultiplier(base: string): { multiplier: string; coin: string } | null {
  const match = MULTIPLIER.exec(base);
  return match ? { multiplier: match[1], coin: base.slice(match[1].length) } : null;
}

/** The coin a base stands for: PEPE for 1000PEPE, BABYDOGE for 1MBABYDOGE, BTC for BTC. */
export function coinOfBase(base: string): string {
  return splitMultiplier(base)?.coin ?? base;
}

/**
 * The Binance asset codes a base's logo can be listed under, best first: the base as written
 * (1000SATS is an asset of its own on Binance spot), then its coin without the multiplier (the
 * 1000PEPE perpetual trades PEPE, an asset Binance lists under that name).
 */
export function assetCodes(base: string): string[] {
  const coin = coinOfBase(base);
  return coin === base ? [base] : [base, coin];
}
