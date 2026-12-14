/**
 * Public entry of the technical-indicator library. Everything outside src/indicators imports
 * from here (types may also be imported from './types').
 *
 * The library is pure and registry-driven: look an indicator up in INDICATOR_DEFS, create an
 * instance with `createIndicatorInstance`, and turn it into plots with `computeIndicator`.
 * All inputs are plain candle arrays; nothing here touches the network, the DOM or global state.
 */
export type {
  IndicatorDef,
  IndicatorFill,
  IndicatorGuide,
  IndicatorInstance,
  IndicatorParamDef,
  IndicatorParamValue,
  IndicatorPlot,
  IndicatorResult,
  IndicatorType,
  PlotStyle,
  PriceSource,
} from './types';
export { PRICE_SOURCES } from './types';

export { INDICATOR_DEFS, findIndicatorDef, getIndicatorDef, isIndicatorType } from './registry';
export { computeIndicator, defaultParams, sanitizeParams } from './compute';
export { createIndicatorInstance, formatIndicatorLabel, pickSeriesColors } from './instance';
export { PRICE_SOURCE_LABELS, isPriceSource, sourceSeries, sourceValue } from './source';
export { MAX_PERIOD } from './params';
export type { VwapAnchor } from './vwap';
export { medianBarSpacing, vwapAnchorForSpacing } from './vwap';
