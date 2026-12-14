/**
 * Price-source helpers: which candle field (or blend of fields) an indicator reads.
 */
import type { Candle } from '../types';
import type { PriceSource } from './types';
import { PRICE_SOURCES } from './types';

/** Display labels for each price source, for legends and the settings dialog. */
export const PRICE_SOURCE_LABELS: Record<PriceSource, string> = {
  close: 'Close',
  open: 'Open',
  high: 'High',
  low: 'Low',
  hl2: 'HL2',
  hlc3: 'HLC3',
  ohlc4: 'OHLC4',
};

/** Type guard: true only for one of the seven known price-source ids (case-sensitive). */
export function isPriceSource(value: unknown): value is PriceSource {
  return typeof value === 'string' && (PRICE_SOURCES as readonly string[]).includes(value);
}

/**
 * The value of `source` for one candle.
 *  - 'hl2'   = (high + low) / 2
 *  - 'hlc3'  = (high + low + close) / 3  (the "typical price")
 *  - 'ohlc4' = (open + high + low + close) / 4
 * An unrecognised source falls back to the close. Non-finite candle fields pass through as NaN.
 */
export function sourceValue(candle: Candle, source: PriceSource): number {
  switch (source) {
    case 'open':
      return candle.open;
    case 'high':
      return candle.high;
    case 'low':
      return candle.low;
    case 'hl2':
      return (candle.high + candle.low) / 2;
    case 'hlc3':
      return (candle.high + candle.low + candle.close) / 3;
    case 'ohlc4':
      return (candle.open + candle.high + candle.low + candle.close) / 4;
    case 'close':
    default:
      return candle.close;
  }
}

/**
 * Extracts `source` for every candle into one typed array (a single allocation, no per-bar
 * objects). Returns an empty array for empty input.
 */
export function sourceSeries(candles: readonly Candle[], source: PriceSource): Float64Array {
  const n = candles.length;
  const out = new Float64Array(n);
  for (let i = 0; i < n; i++) out[i] = sourceValue(candles[i], source);
  return out;
}
