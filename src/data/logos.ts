/**
 * Logos for the round symbol icons:
 *  - coins (crypto pairs and perpetuals): Binance's own logo of the coin, see coinLogos.ts;
 *  - companies and funds (stocks and ETFs, in the US and abroad): Parqet's logo service
 *    (assets.parqet.com), asked by Yahoo Finance ticker. It answers 404 for a ticker it has no
 *    logo for, and the icon then keeps its letter.
 * Currency pairs and indices have none. The browser loads the images straight from those hosts,
 * so they learn which logos are shown, though not the page they are shown on (no referrer).
 */
import { coinLogoUrl } from './coinLogos';
import { findInstrument } from './universe';

const COMPANY_LOGO_HOST = 'https://assets.parqet.com/logos/symbol/';
/** Pixel size asked for: sharp at the largest icon (32 CSS px) on a 3x screen. */
const COMPANY_LOGO_SIZE = 100;

/** Address of a company's or fund's logo, by its Yahoo Finance ticker, or null for other symbols. */
export function companyLogoUrl(symbol: string): string | null {
  const instrument = findInstrument(symbol);
  if (!instrument || instrument.source !== 'yahoo') return null;
  if (instrument.assetClass !== 'stock' && instrument.assetClass !== 'etf') return null;
  return `${COMPANY_LOGO_HOST}${encodeURIComponent(instrument.ticker)}?format=png&size=${COMPANY_LOGO_SIZE}`;
}

/** Address of the logo shown in `symbol`'s round icon, or null when it has none. */
export function logoUrl(symbol: string): string | null {
  return coinLogoUrl(symbol) ?? companyLogoUrl(symbol);
}
