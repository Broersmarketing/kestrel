/**
 * Average True Range.
 */
import type { IndicatorParamDef } from './types';
import type { IndicatorModule } from './params';
import { numberParam, periodParam, sanitizeAgainst } from './params';
import { nanArray, smoothInto, toValues, trueRangeSeries } from './kernels';

const ATR_PARAMS: IndicatorParamDef[] = [periodParam('period', 'Period', 14)];

/**
 * Average True Range. Param: period (default 14). Plot 'atr' in its own auto-scaled pane.
 * True range = max(high - low, |high - prevClose|, |low - prevClose|); the first bar, having no
 * previous close, uses high - low. The first ATR (index `period - 1`) is the simple mean of the
 * first `period` true ranges; after that Wilder smoothing applies:
 * `atr = (previous * (period - 1) + trueRange) / period`. Values are in price units, so the
 * symbol's price precision is used. A flat series reads 0.
 */
export const atrIndicator: IndicatorModule = {
  type: 'atr',
  name: 'Average True Range',
  shortName: 'ATR',
  description: 'The typical distance price covers in one bar, including gaps from the previous close.',
  placement: 'pane',
  category: 'Volatility',
  params: ATR_PARAMS,
  colorSlots: ['Line'],
  compute(candles, rawParams) {
    const params = sanitizeAgainst(ATR_PARAMS, rawParams);
    const period = numberParam(params, 'period');
    const out = nanArray(candles.length);
    smoothInto(trueRangeSeries(candles), 0, period, 1 / period, out);
    return { plots: [{ key: 'atr', label: 'ATR', style: 'line', colorSlot: 0, values: toValues(out) }] };
  },
};
