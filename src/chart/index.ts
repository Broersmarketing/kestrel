/**
 * Public entry point of the chart module. React (and everything else) creates a chart with
 * `createChart` and talks to it only through the returned ChartApi.
 */
import type { ChartApi, ChartOptions } from './types';
import { createDrawingLayer } from './drawings';
import { createChartEngine } from './engine/chart';

/**
 * Build a canvas chart inside `container` (which should have a definite size; the chart fills it
 * and follows its size with a ResizeObserver).
 *
 * The chart appends one focusable root element (role="application") holding two canvases and a
 * visually hidden live region. Call `destroy()` on the returned API to remove every listener,
 * observer, timer and DOM node again. Safe to call while the container is detached or has zero
 * size: nothing is painted until it has one.
 */
export function createChart(container: HTMLElement, options: ChartOptions): ChartApi {
  return createChartEngine(container, options, { createDrawingLayer });
}

export { FALLBACK_CHART_THEME, readChartTheme } from './theme';
export { CANDLE_PARTS, CHART_TYPES, CHART_TYPE_LABELS, CURSOR_MODES, candleAccent, candleColorsOf } from './types';
export type {
  CandleColors,
  CandlePart,
  ChartApi,
  ChartEvents,
  ChartIndicator,
  ChartLayout,
  ChartOptions,
  ChartSeriesMeta,
  ChartTheme,
  ChartType,
  CrosshairState,
  CursorMode,
  PaneRect,
  PriceLine,
  VisibleRange,
} from './types';
