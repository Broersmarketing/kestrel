/** Background grid of one pane. */
import type { RenderContext } from './context';
import { fillHLine, fillVLine } from './context';

/**
 * Draw horizontal grid lines at the pane-local `ys` and vertical ones at `xs`, for a pane of the
 * given size. The ctx must be translated to the pane's top-left.
 */
export function drawGrid(rc: RenderContext, width: number, height: number, ys: readonly number[], xs: readonly number[]): void {
  rc.ctx.fillStyle = rc.theme.grid;
  for (let i = 0; i < ys.length; i++) fillHLine(rc, 0, width, ys[i]);
  for (let i = 0; i < xs.length; i++) fillVLine(rc, xs[i], 0, height);
}
