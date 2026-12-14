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
