/**
 * Axis painters: tick labels on the price axis, filled value labels, and the time axis.
 * These draw in container coordinates (ctx NOT translated to a pane).
 */
import type { RenderContext } from './context';
import { AXIS_FONT_PX, AXIS_LABEL_HEIGHT, AXIS_TEXT_PAD, axisFont, fillHLine, textWidth, uiFont } from './context';
import { alignFill } from '../math';

/** One label on the time axis. */
export interface TimeAxisTick {
  /** Centre x in CSS px. */
  x: number;
  text: string;
  /** Month / year boundaries are drawn in the stronger text colour. */
  major: boolean;
}

/** Tick labels whose centre is nearer than this (px) to a pane edge would be cut, so they are skipped. */
const TICK_EDGE_MARGIN = Math.ceil(AXIS_FONT_PX / 2);

/** A tick label closer than this (px, centre to centre) to a filled label would be partly covered. */
const MARKER_CLEARANCE = AXIS_LABEL_HEIGHT / 2 + AXIS_FONT_PX / 2;

/**
 * Centre y of a filled price-axis label for a value at `y`, kept wholly inside [top, bottom]
 * (same units as `y`). Shared by the painter and by tick-label collision avoidance.
 */
export function priceAxisLabelCentre(y: number, top: number, bottom: number): number {
  const half = AXIS_LABEL_HEIGHT / 2;
  return Math.min(bottom - half, Math.max(top + half, y));
}

/**
 * Draw tick labels for one pane on the price axis. `ys` are pane-local and parallel to `labels`.
 * Labels that would be cut by the pane edge are skipped, and so are labels that would sit under
 * one of the filled labels centred at the pane-local `avoidYs` (last price, price lines).
 */
export function drawPriceAxisTicks(
  rc: RenderContext,
  axisLeft: number,
  paneTop: number,
  paneHeight: number,
  ys: readonly number[],
  labels: readonly string[],
  avoidYs: readonly number[] = [],
): void {
  const { ctx, theme } = rc;
  ctx.font = axisFont(theme);
  ctx.fillStyle = theme.axisText;
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  for (let i = 0; i < ys.length; i++) {
    const y = ys[i];
    if (y < TICK_EDGE_MARGIN || y > paneHeight - TICK_EDGE_MARGIN) continue;
    let covered = false;
    for (let k = 0; k < avoidYs.length; k++) {
      if (Math.abs(avoidYs[k] - y) < MARKER_CLEARANCE) {
        covered = true;
        break;
      }
    }
    if (!covered) ctx.fillText(labels[i], axisLeft + AXIS_TEXT_PAD, paneTop + y);
  }
}

/**
 * Draw a filled label on the price axis centred at container-y `y` (kept inside [top, bottom]).
 * Used for the last price, app price lines and the crosshair.
 */
export function drawPriceAxisLabel(
  rc: RenderContext,
  axisLeft: number,
  axisWidth: number,
  y: number,
  top: number,
  bottom: number,
  text: string,
  background: string,
  color: string,
): void {
  if (axisWidth <= 0 || bottom - top < AXIS_LABEL_HEIGHT) return;
  const { ctx, dpr, theme } = rc;
  const h = AXIS_LABEL_HEIGHT;
  const cy = priceAxisLabelCentre(y, top, bottom);
  const ry = alignFill(cy - h / 2, dpr);
  ctx.fillStyle = background;
  ctx.fillRect(axisLeft, ry, axisWidth, h);
  ctx.font = axisFont(theme);
  ctx.fillStyle = color;
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  ctx.fillText(text, axisLeft + AXIS_TEXT_PAD, ry + h / 2);
}

/**
 * Draw the time axis strip: its top border and the tick labels. A label that would be cut off by
 * the left edge of the chart or run under the price axis is left out rather than drawn clipped.
 */
export function drawTimeAxis(
  rc: RenderContext,
  top: number,
  height: number,
  plotWidth: number,
  fullWidth: number,
  ticks: readonly TimeAxisTick[],
): void {
  if (height <= 0) return;
  const { ctx, theme } = rc;
  ctx.fillStyle = theme.axisLine;
  fillHLine(rc, 0, fullWidth, top + 0.5);

  ctx.save();
  ctx.beginPath();
  ctx.rect(0, top, plotWidth, height);
  ctx.clip();
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  const cy = top + height / 2 + 1;
  for (const tick of ticks) {
    ctx.font = uiFont(theme, undefined, tick.major ? 600 : 400);
    const half = textWidth(ctx, tick.text) / 2;
    if (tick.x - half < 1 || tick.x + half > plotWidth - 1) continue;
    ctx.fillStyle = tick.major ? theme.text : theme.axisText;
    ctx.fillText(tick.text, tick.x, cy);
  }
  ctx.restore();
}

/**
 * Draw a filled label on the time axis centred at `x` (kept inside the plot width).
 * Used for the crosshair's time.
 */
export function drawTimeAxisLabel(
  rc: RenderContext,
  x: number,
  top: number,
  height: number,
  plotWidth: number,
  text: string,
): void {
  if (height <= 0 || plotWidth <= 0) return;
  const { ctx, dpr, theme } = rc;
  ctx.font = uiFont(theme);
  const w = Math.min(plotWidth, Math.ceil(textWidth(ctx, text)) + 14);
  const left = alignFill(Math.min(plotWidth - w, Math.max(0, x - w / 2)), dpr);
  const h = Math.min(height - 2, AXIS_LABEL_HEIGHT + 2);
  const ry = alignFill(top + 1 + (height - 1 - h) / 2, dpr);
  ctx.fillStyle = theme.labelBackground;
  ctx.fillRect(left, ry, w, h);
  ctx.fillStyle = theme.labelText;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(text, left + w / 2, ry + h / 2 + 0.5);
}
