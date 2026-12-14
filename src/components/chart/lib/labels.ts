/**
 * Small copy helpers shared by the chart components.
 */
import { getDataSource } from '../../../data';
import type { Interval } from '../../../types';
import { INTERVAL_LABELS } from '../../../types';

/** Short interval labels for buttons, in the casing traders expect. */
export const INTERVAL_SHORT_LABELS: Record<Interval, string> = {
  '1m': '1m',
  '5m': '5m',
  '15m': '15m',
  '1h': '1h',
  '4h': '4h',
  '1D': '1D',
  '1W': '1W',
};

/** "1 day bars", "5 minute bars": the bar size as a phrase. */
export function barsLabel(interval: Interval): string {
  return `${INTERVAL_LABELS[interval].replace(/s$/, '')} bars`;
}

/**
 * "real-time data", "data refreshed every 15 seconds" or "delayed data": how fresh a symbol's
 * prices are right now, as a phrase.
 */
export function dataFreshnessPhrase(symbol: string): string {
  const source = getDataSource(symbol);
  if (source.kind === 'delayed') return 'delayed data';
  if (source.kind === 'live') return 'real-time data';
  return `data refreshed every ${Math.round(source.refreshMs / 1000)} seconds`;
}

/**
 * "AAPL price chart, 1 day bars, real-time data": the accessible name of the chart surface. The last
 * part follows the symbol's data source.
 */
export function chartAriaLabel(symbol: string, interval: Interval): string {
  return `${symbol} price chart, ${barsLabel(interval)}, ${dataFreshnessPhrase(symbol)}`;
}
