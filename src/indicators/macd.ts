/**
 * Moving Average Convergence Divergence.
 */
import type { IndicatorParamDef, IndicatorParamValue } from './types';
import type { IndicatorModule } from './params';
import { MAX_PERIOD, numberParam, priceSourceParam, sanitizeAgainst, sourceParam } from './params';
import { emaAlpha, nanArray, smoothInto, toValues } from './kernels';
import { sourceSeries } from './source';

const MACD_PARAMS: IndicatorParamDef[] = [
  { key: 'fast', label: 'Fast period', kind: 'int', default: 12, min: 1, max: MAX_PERIOD - 1, step: 1 },
  { key: 'slow', label: 'Slow period', kind: 'int', default: 26, min: 2, max: MAX_PERIOD, step: 1 },
  { key: 'signal', label: 'Signal period', kind: 'int', default: 9, min: 1, max: 200, step: 1 },
  sourceParam(),
];

/**
 * Enforces fast < slow on individually valid MACD parameters: a reversed pair is swapped, and an
 * equal pair keeps the fast period and lengthens the slow one by 1 (always within bounds because
 * fast is capped one below the slow maximum). Returns a new record; the input is not mutated.
 */
export function normalizeMacdParams(
  params: Record<string, IndicatorParamValue>,
): Record<string, IndicatorParamValue> {
  let fast = numberParam(params, 'fast');
  let slow = numberParam(params, 'slow');
  if (fast > slow) {
    const swap = fast;
    fast = slow;
    slow = swap;
  }
  if (fast === slow) slow = fast + 1;
  return { ...params, fast, slow };
}

/**
 * MACD. Params: fast (12), slow (26), signal (9), source (close); fast < slow is enforced.
 *  - 'macd'   = EMA(source, fast) - EMA(source, slow)    first value at index slow - 1
 *  - 'signal' = EMA(macd, signal), seeded with the SMA of the first `signal` MACD values
 *                                                         first value at index slow + signal - 2
 *  - 'hist'   = macd - signal (sign-coloured histogram)   same warm-up as the signal line
 * Own pane, auto-scaled, with a guide at 0. A flat series gives 0 on all three plots.
 */
export const macdIndicator: IndicatorModule = {
  type: 'macd',
  name: 'Moving Average Convergence Divergence',
  shortName: 'MACD',
  description: 'Tracks the gap between a fast and a slow moving average to show momentum building or fading.',
  placement: 'pane',
  category: 'Momentum',
  params: MACD_PARAMS,
  colorSlots: ['MACD', 'Signal'],
  normalize: normalizeMacdParams,
  compute(candles, rawParams) {
    const params = normalizeMacdParams(sanitizeAgainst(MACD_PARAMS, rawParams));
    const fast = numberParam(params, 'fast');
    const slow = numberParam(params, 'slow');
    const signalPeriod = numberParam(params, 'signal');
    const n = candles.length;
    const src = sourceSeries(candles, priceSourceParam(params));
    const macd = nanArray(n);
    const slowEma = nanArray(n);
    const signal = nanArray(n);
    const hist = nanArray(n);
    // `macd` first holds the fast EMA, then is rewritten in place as the difference.
    smoothInto(src, 0, fast, emaAlpha(fast), macd);
    const macdStart = smoothInto(src, 0, slow, emaAlpha(slow), slowEma);
    for (let i = 0; i < n; i++) macd[i] = i < macdStart ? NaN : macd[i] - slowEma[i];
    const signalStart = smoothInto(macd, macdStart, signalPeriod, emaAlpha(signalPeriod), signal);
    for (let i = signalStart; i < n; i++) hist[i] = macd[i] - signal[i];
    return {
      plots: [
        { key: 'macd', label: 'MACD', style: 'line', colorSlot: 0, values: toValues(macd) },
        { key: 'signal', label: 'Signal', style: 'line', colorSlot: 1, values: toValues(signal) },
        { key: 'hist', label: 'Histogram', style: 'histogram', colorSlot: 0, signColored: true, values: toValues(hist) },
      ],
      guides: [{ value: 0 }],
    };
  },
};
