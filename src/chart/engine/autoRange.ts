/**
 * Auto-scaling rules for the value scales: which data the price pane and the indicator panes fit
 * to, and with how much padding. Pure apart from mutating the PriceScale it is given.
 */
import type { Candle } from '../../types';
import type { IndicatorResult } from '../../indicators/types';
import type { ChartIndicator } from '../types';
import type { Extent } from './extent';
import { includeCandles, includeValue, includeValues, isEmptyExtent, resetExtent } from './extent';
import type { PriceScale } from './priceScale';
import { clamp } from './math';
import { VOLUME_ZONE_FRACTION } from './render/volume';

/** Padding above (and, without volume, below) the visible price extent. */
export const PRICE_PAD = 0.08;
/** Padding around an auto-scaled indicator pane. */
export const PANE_PAD = 0.12;
/** Padding around an indicator's fixed range, so lines at the extremes are not on the border. */
export const FIXED_RANGE_PAD = 0.06;

/** Inputs for fitting the price pane. */
export interface PriceAutoRangeInput {
  candles: readonly Candle[];
  /** Visible bar window, inclusive; first > last when nothing is visible. */
  first: number;
  last: number;
  /** Visible overlay indicators; their visible values are included in the fit. */
  overlays: readonly ChartIndicator[];
  /** Fit closes only (line / area charts) instead of highs and lows. */
  closeOnly: boolean;
  /** Reserve the volume zone at the bottom so candles do not sit on the volume bars. */
  showVolume: boolean;
  minTick: number;
}

/**
 * Fit the price pane to the visible bars' range plus visible overlay values, with ~8% padding
 * (more at the bottom when volume is shown). If no bar is visible the nearest one is used so the
 * scale stays sensible. No-op when the scale is manual or there is no data.
 * `scratch` is a reusable Extent to avoid per-frame allocation.
 */
export function autoScalePrice(scale: PriceScale, input: PriceAutoRangeInput, scratch: Extent): void {
  if (scale.mode !== 'auto') return;
  const { candles, first, last } = input;
  const n = candles.length;
  resetExtent(scratch);
  includeCandles(scratch, candles, first, last, input.closeOnly);
  for (const indicator of input.overlays) {
    for (const plot of indicator.result.plots) includeValues(scratch, plot.values, n, first, last);
  }
  if (isEmptyExtent(scratch) && n > 0) {
    const nearest = clamp(first, 0, n - 1);
    includeCandles(scratch, candles, nearest, nearest, input.closeOnly);
  }
  if (isEmptyExtent(scratch)) return;
  const padBottom = input.showVolume ? VOLUME_ZONE_FRACTION + 0.04 : PRICE_PAD;
  scale.setAutoRange(scratch.min, scratch.max, PRICE_PAD, padBottom, input.minTick * 8);
}

/**
 * Fit an indicator pane: to `result.fixedRange` when present, otherwise to the visible values of
 * all its plots (histograms always include zero). When nothing is visible (warm-up gap) the
 * previous range is kept. No-op when the scale is manual.
 */
export function autoScaleIndicator(
  scale: PriceScale,
  result: IndicatorResult,
  candleCount: number,
  first: number,
  last: number,
  scratch: Extent,
): void {
  if (scale.mode !== 'auto') return;
  const fixed = result.fixedRange;
  if (fixed && Number.isFinite(fixed.min) && Number.isFinite(fixed.max)) {
    scale.setAutoRange(fixed.min, fixed.max, FIXED_RANGE_PAD, FIXED_RANGE_PAD);
    return;
  }
  resetExtent(scratch);
  let histogram = false;
  for (const plot of result.plots) {
    includeValues(scratch, plot.values, candleCount, first, last);
    if (plot.style === 'histogram') histogram = true;
  }
  if (isEmptyExtent(scratch)) return;
  if (histogram) includeValue(scratch, 0);
  scale.setAutoRange(scratch.min, scratch.max, PANE_PAD, PANE_PAD);
}
