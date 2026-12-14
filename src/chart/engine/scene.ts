/**
 * Frame painters. `paintBase` draws everything on the base canvas (grid, volume, series,
 * indicators, price lines, drawings, axes) and `paintOverlay` draws the crosshair on the overlay
 * canvas. Both are driven by a read-only Scene the engine assembles after it has derived the
 * frame's geometry, so painting never mutates chart state (other than each pane's tick cache).
 */
import type { Candle, Interval } from '../../types';
import { formatBarTime, formatPrice } from '../../lib/format';
import type { ChartIndicator, ChartTheme, ChartType, CursorMode, PriceLine } from '../types';
import { candleAccent, candleColorsOf } from '../types';
import { pickContrast } from './color';
import type { EngineLayout } from './layout';
import type { PriceScale } from './priceScale';
import type { TimeScale } from './timeScale';
import { formatTimeTick, isMajorTimeWeight, priceTicks, selectTimeTicks, tickScanStart } from './ticks';
import type { TimeAxisTick } from './render/axes';
import {
  drawPriceAxisLabel,
  drawPriceAxisTicks,
  drawTimeAxis,
  drawTimeAxisLabel,
  priceAxisLabelCentre,
} from './render/axes';
import { drawSeries } from './render/candles';
import type { RenderContext } from './render/context';
import { fillHLine, fillVLine } from './render/context';
import { drawCrosshairDot, drawCrosshairLines } from './render/crosshair';
import { drawGrid } from './render/grid';
import { drawGuides, drawIndicator } from './render/indicators';
import { drawLastPriceLine, drawPriceLines } from './render/priceLines';
import { drawVolume } from './render/volume';

/** Minimum distance between time-axis labels. */
export const TIME_LABEL_SPACING_PX = 70;
/** Minimum distance between price-axis ticks. */
export const PRICE_TICK_SPACING_PX = 44;
/**
 * Minimum distance between axis ticks in an indicator pane. Those panes are short, so the price
 * pane's spacing would often leave them with a single tick.
 */
export const PANE_TICK_SPACING_PX = 30;

/** One pane: the price pane (indicator = null) or an indicator's own pane. */
export interface Pane {
  /** 'price' or the owning indicator instance id. */
  id: string;
  scale: PriceScale;
  indicator: ChartIndicator | null;
  /** Decimals for this pane's axis labels. */
  precision: number;
  /** Geometry in container px, set by the engine from the layout. */
  top: number;
  height: number;
  /** Tick positions (pane-local y) and labels, refreshed by each base paint. */
  tickYs: number[];
  tickLabels: string[];
}

/** Everything a frame needs to be painted. Assembled by the engine; treated as read-only here. */
export interface Scene {
  /** Container size in CSS px. */
  width: number;
  height: number;
  theme: ChartTheme;
  layout: EngineLayout;
  ts: TimeScale;
  candles: readonly Candle[];
  /** Calendar weight per candle (see ticks.ts). */
  weights: ArrayLike<number>;
  /** True when time labels use the UTC calendar (daily / weekly bars). */
  utcCalendar: boolean;
  interval: Interval;
  pricePrecision: number;
  /** Visible bar window, inclusive; first > last when nothing is visible. */
  first: number;
  last: number;
  /** panes[0] is the price pane. */
  panes: readonly Pane[];
  /** Visible overlay indicators (drawn on the price pane). */
  overlays: readonly ChartIndicator[];
  priceLines: readonly PriceLine[];
  chartType: ChartType;
  showVolume: boolean;
  /** Paints the drawing layer; called with ctx translated and clipped to the price pane's plot. */
  drawDrawings(ctx: CanvasRenderingContext2D): void;
}

/** Reusable arrays so tick selection does not allocate per frame beyond the labels themselves. */
export interface SceneScratch {
  timeTicks: TimeAxisTick[];
  tickXs: number[];
  /** Pane-local centre y of each filled label on the price pane's axis (last price, price lines). */
  markerYs: number[];
}

/** Where the crosshair is, already resolved to geometry. */
export interface SceneCrosshair {
  /** Bar the vertical line snaps to. */
  index: number;
  /** Pane containing the horizontal line. */
  pane: number;
  /** Container y of the horizontal line, or null when it is not inside a pane. */
  y: number | null;
  /** Cursor mode in effect (already 'cross' for drawing tools, touch and keyboard). Default 'cross'. */
  mode?: CursorMode;
  /** Container x of the pointer, for the dot; null for the keyboard crosshair (the bar centre is used). */
  pointerX?: number | null;
}

const NO_MARKERS: readonly number[] = [];

function selectTicks(scene: Scene, scratch: SceneScratch): void {
  const { ts, first, last, weights, candles } = scene;
  const plotW = scene.layout.plotWidth;
  scratch.timeTicks.length = 0;
  scratch.tickXs.length = 0;
  if (candles.length === 0 || plotW <= 0 || last < first) return;
  // Scan a little beyond both edges, anchored on a heavy bar to the left, so the selection does
  // not reshuffle while panning. Labels that would be cut by an edge are dropped when drawing.
  const margin = Math.ceil(TIME_LABEL_SPACING_PX / ts.barSpacing);
  const from = tickScanStart(weights, first - margin, last, (last - first + 1) * 2 + margin);
  const picked = selectTimeTicks(weights, from, last + margin, ts.barSpacing, TIME_LABEL_SPACING_PX);
  for (let k = 0; k < picked.length; k++) {
    const i = picked[k];
    const x = ts.indexToX(i);
    if (x < -TIME_LABEL_SPACING_PX || x > plotW + TIME_LABEL_SPACING_PX) continue;
    const weight = weights[i];
    scratch.timeTicks.push({
      x,
      text: formatTimeTick(candles[i].time, weight, scene.utcCalendar),
      major: isMajorTimeWeight(weight),
    });
    if (x >= 0 && x <= plotW) scratch.tickXs.push(x);
  }
}

/** Contents of the price pane. The ctx is translated to the pane and clipped to its plot. */
function paintPricePane(rc: RenderContext, scene: Scene, pane: Pane): void {
  const { ts, candles, first, last, theme } = scene;
  const plotW = scene.layout.plotWidth;
  const n = candles.length;
  if (n > 0) {
    if (scene.showVolume) drawVolume(rc, ts, candles, first, last, pane.height);
    drawSeries(rc, scene.chartType, ts, pane.scale, candles, first, last);
    for (const indicator of scene.overlays) drawIndicator(rc, ts, pane.scale, indicator, n, first, last);
    const newest = candles[n - 1];
    drawLastPriceLine(rc, pane.scale, plotW, newest.close, candleAccent(candleColorsOf(theme), newest.close >= newest.open));
  }
  drawPriceLines(rc, pane.scale, plotW, scene.priceLines);
  // Drawings go above the series and indicators; guard the ctx state around foreign painting.
  rc.ctx.save();
  scene.drawDrawings(rc.ctx);
  rc.ctx.restore();
}

/**
 * Visit every filled label of the price pane's axis in paint order: the app's price lines first,
 * then the last price (so it ends up on top). Only values inside the pane are visited.
 */
function forEachPriceMarker(scene: Scene, pane: Pane, visit: (price: number, y: number, color: string) => void): void {
  const { theme, candles } = scene;
  const consider = (price: number, color: string): void => {
    const y = pane.scale.valueToY(price);
    if (y >= 0 && y <= pane.height) visit(price, y, color);
  };
  for (const line of scene.priceLines) {
    if (Number.isFinite(line.price)) consider(line.price, line.color);
  }
  const n = candles.length;
  if (n === 0) return;
  const newest = candles[n - 1];
  consider(newest.close, candleAccent(candleColorsOf(theme), newest.close >= newest.open));
}

/** Collect where the filled axis labels of the price pane will sit, so tick labels can avoid them. */
function collectMarkerYs(scene: Scene, pane: Pane, out: number[]): void {
  out.length = 0;
  if (pane.height <= 0 || scene.layout.priceAxisWidth <= 0) return;
  forEachPriceMarker(scene, pane, (_price, y) => {
    out.push(priceAxisLabelCentre(y, 0, pane.height));
  });
}

/** Filled labels on the price axis: app price lines, then the last price on top. */
function paintPriceAxisMarkers(rc: RenderContext, scene: Scene, pane: Pane): void {
  const { layout, theme } = scene;
  if (pane.height <= 0 || layout.priceAxisWidth <= 0) return;
  const top = pane.top;
  const bottom = pane.top + pane.height;
  forEachPriceMarker(scene, pane, (price, y, color) => {
    drawPriceAxisLabel(
      rc,
      layout.plotWidth,
      layout.priceAxisWidth,
      top + y,
      top,
      bottom,
      formatPrice(price, scene.pricePrecision),
      color,
      pickContrast(color, theme.background, theme.text),
    );
  });
}

/**
 * Paint the base canvas for `scene`. Assumes `rc.ctx` belongs to a canvas already sized to
 * scene.width x scene.height at `rc.dpr`. Does nothing for a zero-size scene.
 */
export function paintBase(rc: RenderContext, scene: Scene, scratch: SceneScratch): void {
  const { width, height, theme, layout, ts, first, last } = scene;
  if (width <= 0 || height <= 0) return;
  const ctx = rc.ctx;
  const plotW = layout.plotWidth;
  const n = scene.candles.length;

  ctx.setTransform(rc.dpr, 0, 0, rc.dpr, 0, 0);
  ctx.globalAlpha = 1;
  ctx.fillStyle = theme.background;
  ctx.fillRect(0, 0, width, height);

  selectTicks(scene, scratch);

  for (let p = 0; p < scene.panes.length; p++) {
    const pane = scene.panes[p];
    const scale = pane.scale;
    pane.tickYs.length = 0;
    pane.tickLabels.length = 0;
    if (pane.height <= 0 || plotW <= 0) continue;
    const spacing = p === 0 ? PRICE_TICK_SPACING_PX : PANE_TICK_SPACING_PX;
    const ticks = priceTicks(scale.min, scale.max, pane.height, spacing, pane.precision);
    for (let k = 0; k < ticks.length; k++) {
      pane.tickYs.push(scale.valueToY(ticks[k]));
      pane.tickLabels.push(formatPrice(ticks[k], pane.precision));
    }

    ctx.save();
    ctx.beginPath();
    ctx.rect(0, pane.top, plotW, pane.height);
    ctx.clip();
    ctx.translate(0, pane.top);
    drawGrid(rc, plotW, pane.height, pane.tickYs, scratch.tickXs);
    if (p === 0) {
      paintPricePane(rc, scene, pane);
    } else if (pane.indicator && n > 0) {
      drawGuides(rc, scale, pane.indicator, plotW, pane.precision);
      drawIndicator(rc, ts, scale, pane.indicator, n, first, last);
    }
    ctx.restore();
  }

  // Chrome: pane separators, the axis border, axis labels.
  ctx.fillStyle = theme.axisLine;
  for (let p = 1; p < scene.panes.length; p++) fillHLine(rc, 0, width, scene.panes[p].top - 0.5);
  if (layout.priceAxisWidth > 0) fillVLine(rc, plotW + 0.5, 0, layout.timeAxisTop);

  collectMarkerYs(scene, scene.panes[0], scratch.markerYs);
  for (let p = 0; p < scene.panes.length; p++) {
    const pane = scene.panes[p];
    if (pane.height <= 0) continue;
    // Tick labels that would be half hidden behind a filled label are left out.
    drawPriceAxisTicks(rc, plotW, pane.top, pane.height, pane.tickYs, pane.tickLabels, p === 0 ? scratch.markerYs : NO_MARKERS);
  }
  paintPriceAxisMarkers(rc, scene, scene.panes[0]);
  drawTimeAxis(rc, layout.timeAxisTop, layout.timeAxisHeight, plotW, width, scratch.timeTicks);
}

/**
 * Paint the overlay canvas: clear it, then draw the crosshair (if any) with its price and time
 * labels. The vertical line snaps to the bar centre; the labels sit on the axes.
 */
export function paintOverlay(rc: RenderContext, scene: Scene, cross: SceneCrosshair | null): void {
  const { width, height, theme, layout } = scene;
  if (width <= 0 || height <= 0) return;
  const ctx = rc.ctx;
  ctx.setTransform(rc.dpr, 0, 0, rc.dpr, 0, 0);
  ctx.clearRect(0, 0, width, height);

  const candle = cross ? scene.candles[cross.index] : undefined;
  if (!cross || !candle) return;
  const plotW = layout.plotWidth;
  const x = scene.ts.indexToX(cross.index);
  const mode = cross.mode ?? 'cross';
  // Arrow and eraser show the normal pointer only; the legend still follows the bar under it.
  if (mode === 'arrow' || mode === 'eraser') return;
  const showH = mode === 'cross' || mode === 'horizontal' || mode === 'dot';
  const showV = mode === 'cross' || mode === 'vertical' || mode === 'dot';
  if (mode === 'dot') {
    const px = cross.pointerX ?? x;
    if (cross.y !== null && px >= 0 && px <= plotW) drawCrosshairDot(rc, px, cross.y);
  } else {
    drawCrosshairLines(rc, showV ? x : null, 0, layout.timeAxisTop, showH ? cross.y : null, plotW);
  }

  const pane = scene.panes[cross.pane];
  if (showH && cross.y !== null && pane) {
    drawPriceAxisLabel(
      rc,
      plotW,
      layout.priceAxisWidth,
      cross.y,
      pane.top,
      pane.top + pane.height,
      formatPrice(pane.scale.yToValue(cross.y - pane.top), pane.precision),
      theme.labelBackground,
      theme.labelText,
    );
  }
  if (showV && x >= 0 && x <= plotW) {
    drawTimeAxisLabel(rc, x, layout.timeAxisTop, layout.timeAxisHeight, plotW, formatBarTime(candle.time, scene.interval));
  }
}
