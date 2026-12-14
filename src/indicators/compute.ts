/**
 * Safe entry points for parameters and computation: these validate everything and never throw,
 * so the stores and the chart can call them with data restored from a saved layout.
 */
import type { Candle } from '../types';
import type { IndicatorInstance, IndicatorParamValue, IndicatorResult, IndicatorType } from './types';
import { sanitizeAgainst } from './params';
import { findIndicatorModule } from './registry';

/**
 * Returns a complete, valid parameter record for an indicator type:
 *  - missing keys get their default and unknown keys are dropped;
 *  - numbers and numeric strings are coerced, integer parameters rounded, everything clamped to
 *    the parameter's min/max;
 *  - NaN, Infinity and non-numeric values fall back to the default;
 *  - a source that is not a known PriceSource falls back to the default ('close');
 *  - cross-parameter rules are applied (MACD: fast < slow, by swapping a reversed pair or
 *    lengthening an equal slow period by 1).
 * `params` may be any value (null, a non-object); an unknown `type` yields `{}`. The input is
 * never mutated, and sanitising an already sanitised record returns an equal record.
 */
export function sanitizeParams(type: IndicatorType, params: unknown): Record<string, IndicatorParamValue> {
  const module = findIndicatorModule(type);
  if (!module) return {};
  const clean = sanitizeAgainst(module.params, params);
  return module.normalize ? module.normalize(clean) : clean;
}

/** The default parameter record for an indicator type (`{}` for an unknown type). */
export function defaultParams(type: IndicatorType): Record<string, IndicatorParamValue> {
  return sanitizeParams(type, undefined);
}

/**
 * Computes an indicator instance over a candle series. The instance's parameters are sanitised
 * first, so out-of-range or corrupt values cannot break the calculation.
 *
 * Guarantees: never throws; every plot has `values.length === candles.length`; values are `null`
 * during warm-up and wherever the result is undefined, never NaN or Infinity; the input is not
 * mutated. Empty input, input shorter than the look-back, flat prices and zero volume are all
 * handled (RSI and Stochastic read 50 on a flat series, MACD and ATR read 0).
 *
 * Edge cases: an unknown indicator type returns `{ plots: [] }`. If the candle array itself is
 * malformed (for example it contains a non-object entry) the result has the indicator's usual
 * plots with every value `null`. A non-finite price inside an otherwise valid series yields
 * `null` from that bar on for the recursive indicators.
 */
export function computeIndicator(instance: IndicatorInstance, candles: readonly Candle[]): IndicatorResult {
  let length = 0;
  try {
    const module = findIndicatorModule(instance.type);
    if (!module) return { plots: [] };
    const series: readonly Candle[] = Array.isArray(candles) ? candles : [];
    length = series.length;
    const params = sanitizeParams(module.type, instance.params);
    try {
      return module.compute(series, params);
    } catch {
      const blank = module.compute([], params);
      for (const plot of blank.plots) plot.values = new Array<number | null>(length).fill(null);
      return blank;
    }
  } catch {
    return { plots: [] };
  }
}
