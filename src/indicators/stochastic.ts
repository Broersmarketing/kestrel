/**
 * Stochastic oscillator (slow stochastic with configurable %K smoothing).
 */
import type { IndicatorParamDef } from './types';
import type { IndicatorModule } from './params';
import { numberParam, periodParam, sanitizeAgainst } from './params';
import { nanArray, rawStochasticInto, smaInto, toValues } from './kernels';

const STOCHASTIC_PARAMS: IndicatorParamDef[] = [
  periodParam('kPeriod', '%K period', 14),
  { key: 'kSmooth', label: '%K smoothing', kind: 'int', default: 3, min: 1, max: 100, step: 1 },
  { key: 'dPeriod', label: '%D period', kind: 'int', default: 3, min: 1, max: 100, step: 1 },
];

/**
 * Stochastic oscillator. Params: kPeriod (14), kSmooth (3), dPeriod (3).
 *  - raw = 100 * (close - lowest low) / (highest high - lowest low) over kPeriod bars
 *          (50 when the range is zero)
 *  - 'k' = SMA(raw, kSmooth)     first value at index kPeriod + kSmooth - 2
 *  - 'd' = SMA(k, dPeriod)       first value at index kPeriod + kSmooth + dPeriod - 3 (dashed)
 * Own pane with a fixed 0..100 range, guides at 80 / 20 and 2 decimals. Always reads the candle's
 * high, low and close (no source parameter).
 */
export const stochasticIndicator: IndicatorModule = {
  type: 'stoch',
  name: 'Stochastic Oscillator',
  shortName: 'Stoch',
  description: 'Shows where the latest close sits within the recent high-to-low range on a 0 to 100 scale.',
  placement: 'pane',
  category: 'Momentum',
  params: STOCHASTIC_PARAMS,
  colorSlots: ['%K', '%D'],
  compute(candles, rawParams) {
    const params = sanitizeAgainst(STOCHASTIC_PARAMS, rawParams);
    const n = candles.length;
    const raw = nanArray(n);
    const k = nanArray(n);
    const d = nanArray(n);
    const rawStart = rawStochasticInto(candles, numberParam(params, 'kPeriod'), raw);
    const kStart = smaInto(raw, rawStart, numberParam(params, 'kSmooth'), k);
    smaInto(k, kStart, numberParam(params, 'dPeriod'), d);
    return {
      plots: [
        { key: 'k', label: '%K', style: 'line', colorSlot: 0, values: toValues(k) },
        { key: 'd', label: '%D', style: 'dashed', colorSlot: 1, values: toValues(d) },
      ],
      guides: [{ value: 80 }, { value: 20 }],
      fixedRange: { min: 0, max: 100 },
      precision: 2,
    };
  },
};
