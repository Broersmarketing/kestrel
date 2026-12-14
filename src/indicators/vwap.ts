/**
 * Anchored volume-weighted average price.
 */
import type { Candle } from '../types';
import type { IndicatorModule } from './params';
import { nanArray, toValues } from './kernels';

const HOUR_MS = 3_600_000;
const DAY_MS = 86_400_000;

/** Most bar-to-bar gaps inspected when inferring the bar spacing (keeps the median O(1)). */
const SPACING_SAMPLE_LIMIT = 255;

/** The calendar period after which the VWAP accumulation restarts. */
export type VwapAnchor = 'day' | 'month' | 'year';

/**
 * Median gap between consecutive bar open times, in ms. Uses every gap for short series and an
 * evenly spread sample of at most 255 gaps for long ones, so session breaks and weekends (a
 * minority of gaps) do not distort the answer. Returns 0 when there are fewer than two bars.
 */
export function medianBarSpacing(candles: readonly Candle[]): number {
  const gaps = candles.length - 1;
  if (gaps < 1) return 0;
  const count = Math.min(gaps, SPACING_SAMPLE_LIMIT);
  const sample = new Float64Array(count);
  for (let j = 0; j < count; j++) {
    const i = count === gaps ? j : Math.floor((j * (gaps - 1)) / (count - 1));
    sample[j] = candles[i + 1].time - candles[i].time;
  }
  sample.sort();
  return sample[count >> 1];
}

/**
 * Chooses the anchor from the bar spacing: bars shorter than a day restart every UTC day, daily
 * bars every UTC month, weekly (or longer) bars every UTC year. The cut-offs sit between the
 * nominal durations (20 hours and 6 days) so a slightly irregular series is still classified
 * correctly. A spacing of 0 (fewer than two bars) anchors by day.
 */
export function vwapAnchorForSpacing(spacingMs: number): VwapAnchor {
  if (!(spacingMs >= 20 * HOUR_MS)) return 'day';
  if (spacingMs < 6 * DAY_MS) return 'month';
  return 'year';
}

/** Start (unix ms UTC) of the anchor period following the one that contains `time`. */
function nextAnchorBoundary(time: number, anchor: VwapAnchor): number {
  if (anchor === 'day') return (Math.floor(time / DAY_MS) + 1) * DAY_MS;
  const date = new Date(time);
  return anchor === 'month'
    ? Date.UTC(date.getUTCFullYear(), date.getUTCMonth() + 1, 1)
    : Date.UTC(date.getUTCFullYear() + 1, 0, 1);
}

/**
 * Anchored VWAP: `sum(typicalPrice * volume) / sum(volume)` since the start of the current anchor
 * period, where typical price = (high + low + close) / 3. No parameters. Plot 'vwap'.
 *
 * The anchor is inferred from the median bar spacing (see `vwapAnchorForSpacing`). There is no
 * warm-up: every bar has a value. While the cumulative volume of a period is zero (instruments
 * without volume, or the first bars of a quiet period) the value falls back to the equal-weighted
 * average of the typical prices in that period, so it is never NaN. Negative or non-finite
 * volumes count as zero.
 */
export const vwapIndicator: IndicatorModule = {
  type: 'vwap',
  name: 'Volume Weighted Average Price',
  shortName: 'VWAP',
  description: 'The average price paid per unit of volume since the start of the day, month or year.',
  placement: 'overlay',
  category: 'Volume',
  params: [],
  colorSlots: ['Line'],
  compute(candles) {
    const n = candles.length;
    const out = nanArray(n);
    const anchor = vwapAnchorForSpacing(medianBarSpacing(candles));
    let boundary = -Infinity;
    let priceVolume = 0;
    let volume = 0;
    let typicalSum = 0;
    let bars = 0;
    for (let i = 0; i < n; i++) {
      const candle = candles[i];
      if (candle.time >= boundary) {
        boundary = nextAnchorBoundary(candle.time, anchor);
        priceVolume = 0;
        volume = 0;
        typicalSum = 0;
        bars = 0;
      }
      const typical = (candle.high + candle.low + candle.close) / 3;
      const barVolume = candle.volume > 0 && candle.volume < Infinity ? candle.volume : 0;
      priceVolume += typical * barVolume;
      volume += barVolume;
      typicalSum += typical;
      bars += 1;
      out[i] = volume > 0 ? priceVolume / volume : typicalSum / bars;
    }
    return { plots: [{ key: 'vwap', label: 'VWAP', style: 'line', colorSlot: 0, values: toValues(out) }] };
  },
};
