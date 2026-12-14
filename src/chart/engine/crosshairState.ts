/**
 * Builds the data the engine reports about the bar under the crosshair: the event payload and the
 * sentence announced to assistive technology. Pure.
 */
import type { Candle, Interval } from '../../types';
import type { ChartIndicator, CrosshairState } from '../types';
import { formatBarTime, formatCompact, formatPrice } from '../../lib/format';
import { valueAt } from './extent';

/**
 * CrosshairState for candle `index`. `indicators` must already be filtered to the visible ones,
 * in display order; each entry's values line up with its result.plots. Returns null when `index`
 * is outside the loaded bars.
 */
export function buildCrosshairState(
  candles: readonly Candle[],
  index: number,
  price: number | null,
  indicators: readonly ChartIndicator[],
): CrosshairState | null {
  const candle = candles[index];
  if (!candle) return null;
  const count = candles.length;
  return {
    index,
    candle,
    prevClose: index > 0 ? candles[index - 1].close : null,
    price: price != null && Number.isFinite(price) ? price : null,
    indicatorValues: indicators.map((ind) => ({
      id: ind.instance.id,
      values: ind.result.plots.map((plot) => valueAt(plot.values, index, count)),
    })),
  };
}

/**
 * Sentence read out when the crosshair is moved with the keyboard, e.g.
 * "Dec 10, 15:35. Open 231.20, high 231.90, low 230.85, close 231.40, volume 1.20M".
 */
export function describeBar(candle: Candle, interval: Interval, pricePrecision: number): string {
  const p = (v: number): string => formatPrice(v, pricePrecision);
  return (
    `${formatBarTime(candle.time, interval)}. Open ${p(candle.open)}, high ${p(candle.high)}, ` +
    `low ${p(candle.low)}, close ${p(candle.close)}, volume ${formatCompact(candle.volume)}`
  );
}
