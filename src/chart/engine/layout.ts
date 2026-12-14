/**
 * Pane geometry. Pure: given the container size, the list of indicator panes and the price-axis
 * width it returns where everything goes.
 *
 *   +--------------------------------+--------+
 *   | price pane                     | price  |
 *   +--------------------------------+  axis  |   1 px separators between panes
 *   | indicator pane(s)              |        |
 *   +--------------------------------+--------+
 *   | time axis (26 px)                       |
 *   +-----------------------------------------+
 */
import type { ChartLayout, PaneRect } from '../types';

/** Height of the time axis strip along the bottom, CSS px. */
export const TIME_AXIS_HEIGHT = 26;
/** The price axis is never narrower than this, however short its labels are. */
export const MIN_PRICE_AXIS_WIDTH = 56;
/** Each indicator pane's share of the stackable height. */
export const PANE_FRACTION = 0.22;
/** Preferred minimum height of an indicator pane (given up only when the chart is too short). */
export const MIN_PANE_HEIGHT = 72;
/** The price pane never drops below this share of the stackable height. */
export const MIN_PRICE_PANE_FRACTION = 0.45;
/** Thickness of the line between two panes. */
export const SEPARATOR_PX = 1;
/** Id of the main pane in ChartLayout.panes. */
export const PRICE_PANE_ID = 'price';

/** ChartLayout plus the engine-internal bits needed for drawing and hit-testing. */
export interface EngineLayout extends ChartLayout {
  /** Container size in CSS px. */
  width: number;
  height: number;
  /** y of the top edge of the time axis. */
  timeAxisTop: number;
}

/**
 * Allocate panes. `paneIds` are the indicator panes below the price pane, in display order.
 * Each gets ~22% of the height (at least 72 px); if that would leave the price pane under 45%
 * the indicator panes shrink evenly instead. Zero or tiny containers yield zero-height panes,
 * never negative sizes.
 */
export function computeLayout(
  width: number,
  height: number,
  paneIds: readonly string[],
  priceAxisWidth: number,
): EngineLayout {
  const w = width > 0 ? Math.floor(width) : 0;
  const h = height > 0 ? Math.floor(height) : 0;
  const axisW = Math.min(w, Math.max(0, Math.round(priceAxisWidth)));
  const timeAxisHeight = Math.min(TIME_AXIS_HEIGHT, h);
  const timeAxisTop = h - timeAxisHeight;
  const n = paneIds.length;
  const stackable = Math.max(0, timeAxisTop - n * SEPARATOR_PX);

  let paneH = 0;
  if (n > 0) {
    paneH = Math.max(MIN_PANE_HEIGHT, Math.round(stackable * PANE_FRACTION));
    const budget = stackable * (1 - MIN_PRICE_PANE_FRACTION);
    if (paneH * n > budget) paneH = Math.max(0, Math.floor(budget / n));
  }
  const priceH = Math.max(0, stackable - paneH * n);

  const panes: PaneRect[] = [{ id: PRICE_PANE_ID, top: 0, height: priceH }];
  let top = priceH;
  for (const id of paneIds) {
    top += SEPARATOR_PX;
    panes.push({ id, top: Math.min(top, timeAxisTop), height: paneH });
    top += paneH;
  }

  return { panes, plotWidth: w - axisW, priceAxisWidth: axisW, timeAxisHeight, width: w, height: h, timeAxisTop };
}

/** Structural equality of the public part of two layouts (used to decide whether to emit 'layout'). */
export function layoutsEqual(a: ChartLayout | null, b: ChartLayout | null): boolean {
  if (a === b) return true;
  if (!a || !b) return false;
  if (a.plotWidth !== b.plotWidth || a.priceAxisWidth !== b.priceAxisWidth || a.timeAxisHeight !== b.timeAxisHeight) {
    return false;
  }
  if (a.panes.length !== b.panes.length) return false;
  for (let i = 0; i < a.panes.length; i++) {
    const p = a.panes[i];
    const q = b.panes[i];
    if (p.id !== q.id || p.top !== q.top || p.height !== q.height) return false;
  }
  return true;
}

/** Copy of the public ChartLayout fields, safe to hand to event listeners. */
export function toPublicLayout(layout: EngineLayout): ChartLayout {
  return {
    panes: layout.panes.map((p) => ({ id: p.id, top: p.top, height: p.height })),
    plotWidth: layout.plotWidth,
    priceAxisWidth: layout.priceAxisWidth,
    timeAxisHeight: layout.timeAxisHeight,
  };
}

/**
 * Price-axis width for labels up to `maxLabelWidth` px wide: label + padding, at least
 * MIN_PRICE_AXIS_WIDTH, rounded up to an even number of pixels.
 */
export function priceAxisWidthFor(maxLabelWidth: number): number {
  const w = Number.isFinite(maxLabelWidth) ? Math.ceil(maxLabelWidth) + 18 : 0;
  return Math.max(MIN_PRICE_AXIS_WIDTH, w + (w % 2));
}

/** What a point in the chart is over: a pane's plot, a pane's price axis, the time axis, or nothing. */
export type HitRegion = 'plot' | 'priceAxis' | 'timeAxis' | 'none';

/** Result of hit-testing a point: which region, and which pane index (-1 when not over a pane). */
export interface Hit {
  region: HitRegion;
  pane: number;
}

/** Index of the pane whose vertical extent contains `y`, or -1 (separators belong to no pane). */
export function paneAt(layout: EngineLayout, y: number): number {
  const panes = layout.panes;
  for (let i = 0; i < panes.length; i++) {
    const p = panes[i];
    if (y >= p.top && y < p.top + p.height) return i;
  }
  return -1;
}

/**
 * Classify a point in container coordinates. Points outside the container, or on a separator,
 * are 'none'. The corner under the price axis counts as the time axis.
 */
export function hitTest(layout: EngineLayout, x: number, y: number): Hit {
  if (x < 0 || y < 0 || x >= layout.width || y >= layout.height) return { region: 'none', pane: -1 };
  if (y >= layout.timeAxisTop) return { region: 'timeAxis', pane: -1 };
  const pane = paneAt(layout, y);
  if (pane < 0) return { region: 'none', pane: -1 };
  return { region: x >= layout.plotWidth ? 'priceAxis' : 'plot', pane };
}
