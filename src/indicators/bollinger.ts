/**
 * Bollinger Bands: a moving average with an envelope of standard deviations around it.
 */
import type { IndicatorParamDef } from './types';
import type { IndicatorModule } from './params';
import { numberParam, periodParam, priceSourceParam, sanitizeAgainst, sourceParam } from './params';
import { meanStdDevInto, nanArray, toValues } from './kernels';
import { sourceSeries } from './source';

/** Opacity of the fill between the upper and lower band. */
export const BOLLINGER_FILL_OPACITY = 0.08;

const BOLLINGER_PARAMS: IndicatorParamDef[] = [
  periodParam('period', 'Period', 20),
  { key: 'stdDev', label: 'Std dev', kind: 'float', default: 2, min: 0.1, max: 10, step: 0.1 },
  sourceParam(),
];

/**
 * Bollinger Bands. Params: period (default 20), stdDev multiplier (default 2), source (close).
 *  - 'basis' = SMA(source, period)                              colour slot 0
 *  - 'upper' = basis + stdDev * populationStdDev(source, period) colour slot 1
 *  - 'lower' = basis - stdDev * populationStdDev(source, period) colour slot 1
 * plus a translucent fill between upper and lower (slot 1). Plots are ordered upper, basis,
 * lower. The first `period - 1` values of every plot are null. On a flat series the three lines
 * coincide; upper >= basis >= lower always holds.
 */
export const bollingerIndicator: IndicatorModule = {
  type: 'bb',
  name: 'Bollinger Bands',
  shortName: 'BB',
  description: 'A moving average wrapped in bands that widen when prices swing more and narrow when they calm down.',
  placement: 'overlay',
  category: 'Volatility',
  params: BOLLINGER_PARAMS,
  colorSlots: ['Basis', 'Bands'],
  compute(candles, rawParams) {
    const params = sanitizeAgainst(BOLLINGER_PARAMS, rawParams);
    const period = numberParam(params, 'period');
    const multiplier = numberParam(params, 'stdDev');
    const n = candles.length;
    const basis = nanArray(n);
    const upper = nanArray(n);
    const lower = nanArray(n);
    // `upper` temporarily holds the standard deviation, then is rewritten in place.
    const first = meanStdDevInto(sourceSeries(candles, priceSourceParam(params)), 0, period, basis, upper);
    for (let i = first; i < n; i++) {
      const offset = multiplier * upper[i];
      upper[i] = basis[i] + offset;
      lower[i] = basis[i] - offset;
    }
    return {
      plots: [
        { key: 'upper', label: 'Upper', style: 'line', colorSlot: 1, values: toValues(upper) },
        { key: 'basis', label: 'Basis', style: 'line', colorSlot: 0, values: toValues(basis) },
        { key: 'lower', label: 'Lower', style: 'line', colorSlot: 1, values: toValues(lower) },
      ],
      fills: [{ from: 'upper', to: 'lower', colorSlot: 1, opacity: BOLLINGER_FILL_OPACITY }],
    };
  },
};
