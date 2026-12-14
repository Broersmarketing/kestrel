/**
 * Moving-average overlays: simple (SMA), exponential (EMA) and linearly weighted (WMA).
 */
import type { Candle } from '../types';
import type { IndicatorParamDef, IndicatorParamValue, IndicatorResult } from './types';
import type { IndicatorModule } from './params';
import { numberParam, periodParam, priceSourceParam, sanitizeAgainst, sourceParam } from './params';
import { emaAlpha, nanArray, smaInto, smoothInto, toValues, wmaInto } from './kernels';
import { sourceSeries } from './source';

type AverageKernel = (src: Float64Array, period: number, out: Float64Array) => void;

const AVERAGE_PARAMS: IndicatorParamDef[] = [periodParam('period', 'Period', 20), sourceParam()];

function averageResult(
  candles: readonly Candle[],
  rawParams: Record<string, IndicatorParamValue>,
  key: string,
  label: string,
  kernel: AverageKernel,
): IndicatorResult {
  const params = sanitizeAgainst(AVERAGE_PARAMS, rawParams);
  const out = nanArray(candles.length);
  kernel(sourceSeries(candles, priceSourceParam(params)), numberParam(params, 'period'), out);
  return { plots: [{ key, label, style: 'line', colorSlot: 0, values: toValues(out) }] };
}

/**
 * Simple moving average. Params: period (default 20), source (default close).
 * Plot 'sma'; the first `period - 1` values are null.
 */
export const smaIndicator: IndicatorModule = {
  type: 'sma',
  name: 'Simple Moving Average',
  shortName: 'SMA',
  description: 'The plain average of the last N prices, giving every bar the same weight.',
  placement: 'overlay',
  category: 'Trend',
  params: AVERAGE_PARAMS,
  colorSlots: ['Line'],
  compute: (candles, params) =>
    averageResult(candles, params, 'sma', 'SMA', (src, period, out) => {
      smaInto(src, 0, period, out);
    }),
};

/**
 * Exponential moving average with smoothing factor 2 / (period + 1), seeded with the simple
 * average of the first `period` values. Params: period (default 20), source (default close).
 * Plot 'ema'; the first `period - 1` values are null.
 */
export const emaIndicator: IndicatorModule = {
  type: 'ema',
  name: 'Exponential Moving Average',
  shortName: 'EMA',
  description: 'An average that weights recent prices more heavily, so it turns sooner than a simple average.',
  placement: 'overlay',
  category: 'Trend',
  params: AVERAGE_PARAMS,
  colorSlots: ['Line'],
  compute: (candles, params) =>
    averageResult(candles, params, 'ema', 'EMA', (src, period, out) => {
      smoothInto(src, 0, period, emaAlpha(period), out);
    }),
};

/**
 * Linearly weighted moving average: weights 1..period, newest bar heaviest.
 * Params: period (default 20), source (default close). Plot 'wma'; the first `period - 1` values
 * are null.
 */
export const wmaIndicator: IndicatorModule = {
  type: 'wma',
  name: 'Weighted Moving Average',
  shortName: 'WMA',
  description: 'An average whose weights rise in a straight line from the oldest bar to the newest.',
  placement: 'overlay',
  category: 'Trend',
  params: AVERAGE_PARAMS,
  colorSlots: ['Line'],
  compute: (candles, params) =>
    averageResult(candles, params, 'wma', 'WMA', (src, period, out) => {
      wmaInto(src, 0, period, out);
    }),
};
