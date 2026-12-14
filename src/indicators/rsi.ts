/**
 * Relative Strength Index with Wilder smoothing.
 */
import type { IndicatorParamDef } from './types';
import type { IndicatorModule } from './params';
import { numberParam, periodParam, priceSourceParam, sanitizeAgainst, sourceParam } from './params';
import { nanArray, toValues } from './kernels';
import { sourceSeries } from './source';

const RSI_PARAMS: IndicatorParamDef[] = [periodParam('period', 'Period', 14), sourceParam()];

/**
 * RSI from average gain and loss: `100 * gain / (gain + loss)`, which equals the textbook
 * `100 - 100 / (1 + gain / loss)` but has no division by zero. With no movement at all
 * (gain = loss = 0) the reading is the neutral 50; with gains only it is 100.
 */
function rsiValue(avgGain: number, avgLoss: number): number {
  const total = avgGain + avgLoss;
  return total > 0 ? (100 * avgGain) / total : 50;
}

/**
 * Writes the RSI of `src` into `out` (pre-filled with NaN). The first averages are the simple
 * means of the first `period` bar-to-bar changes; afterwards each average is
 * `(previous * (period - 1) + current) / period`. First value at index `period`.
 */
export function rsiInto(src: Float64Array, period: number, out: Float64Array): void {
  const n = src.length;
  if (period < 1 || n <= period) return;
  let avgGain = 0;
  let avgLoss = 0;
  for (let i = 1; i <= period; i++) {
    const change = src[i] - src[i - 1];
    if (change > 0) avgGain += change;
    else avgLoss -= change;
  }
  avgGain /= period;
  avgLoss /= period;
  out[period] = rsiValue(avgGain, avgLoss);
  const keep = period - 1;
  for (let i = period + 1; i < n; i++) {
    const change = src[i] - src[i - 1];
    const gain = change > 0 ? change : 0;
    const loss = change < 0 ? -change : 0;
    avgGain = (avgGain * keep + gain) / period;
    avgLoss = (avgLoss * keep + loss) / period;
    out[i] = rsiValue(avgGain, avgLoss);
  }
}

/**
 * Relative Strength Index. Params: period (default 14), source (default close). Plot 'rsi' in
 * its own pane with a fixed 0..100 range, guides at 70 / 50 / 30 and 2 decimals. The first
 * `period` values are null (a change needs two bars). A flat series reads 50.
 */
export const rsiIndicator: IndicatorModule = {
  type: 'rsi',
  name: 'Relative Strength Index',
  shortName: 'RSI',
  description: 'Compares the size of recent rises with recent falls on a 0 to 100 scale.',
  placement: 'pane',
  category: 'Momentum',
  params: RSI_PARAMS,
  colorSlots: ['Line'],
  compute(candles, rawParams) {
    const params = sanitizeAgainst(RSI_PARAMS, rawParams);
    const out = nanArray(candles.length);
    rsiInto(sourceSeries(candles, priceSourceParam(params)), numberParam(params, 'period'), out);
    return {
      plots: [{ key: 'rsi', label: 'RSI', style: 'line', colorSlot: 0, values: toValues(out) }],
      guides: [{ value: 70 }, { value: 50 }, { value: 30 }],
      fixedRange: { min: 0, max: 100 },
      precision: 2,
    };
  },
};
