/** Crosshair lines, drawn on the overlay canvas in container coordinates. */
import type { RenderContext } from './context';
import { strokeHLine, strokeVLine } from './context';

/**
 * Draw the crosshair. `x` is the snapped bar centre (null to omit the vertical line), spanning
 * `top..bottom` across every pane; `y` is the pointer's vertical position (null to omit the
 * horizontal line), spanning the plot width.
 */
export function drawCrosshairLines(
  rc: RenderContext,
  x: number | null,
  top: number,
  bottom: number,
  y: number | null,
  plotWidth: number,
): void {
  const color = rc.theme.crosshair;
  if (x !== null && x >= 0 && x <= plotWidth && bottom > top) strokeVLine(rc, x, top, bottom, color, 'dashed');
  if (y !== null && plotWidth > 0) strokeHLine(rc, 0, plotWidth, y, color, 'dashed');
}

/** Radius in CSS px of the dot drawn in 'dot' cursor mode. */
export const CROSSHAIR_DOT_RADIUS = 3;

/** The 'dot' cursor: a small filled dot at (x, y) with a background-coloured ring so it reads on candles. */
export function drawCrosshairDot(rc: RenderContext, x: number, y: number): void {
  const ctx = rc.ctx;
  ctx.save();
  ctx.beginPath();
  ctx.arc(x, y, CROSSHAIR_DOT_RADIUS, 0, Math.PI * 2);
  ctx.lineWidth = 2;
  ctx.strokeStyle = rc.theme.background;
  ctx.stroke();
  ctx.fillStyle = rc.theme.labelBackground;
  ctx.fill();
  ctx.restore();
}
