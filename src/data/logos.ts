/**
 * Logos for the round symbol icons: Binance's own logo of the coin, see coinLogos.ts. The browser
 * loads the images straight from Binance's image server, so it learns which logos are shown,
 * though not the page they are shown on (no referrer).
 */
import { coinLogoUrl } from './coinLogos';

/** Address of the logo shown in `symbol`'s round icon, or null when it has none. */
export function logoUrl(symbol: string): string | null {
  return coinLogoUrl(symbol);
}
