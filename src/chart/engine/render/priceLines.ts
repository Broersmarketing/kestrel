/**
 * Horizontal price markers inside the price pane: the dashed last-price line and the app's
 * labelled price lines (positions, working orders). Their axis labels are drawn by axes.ts.
 * The ctx must be translated to the pane's top-left and clipped to it.
 */
import type { PriceLine } from '../../types';
import { pickContrast } from '../color';
import type { PriceScale } from '../priceScale';
import type { RenderContext } from './context';
import { roundedRectPath, strokeHLine, textWidth, uiFont } from './context';

const TAG_HEIGHT = 16;
const TAG_MARGIN = 6;

/** Dashed line across the pane at the newest bar's close. Skipped when outside the pane. */
export function drawLastPriceLine(rc: RenderContext, ps: PriceScale, width: number, price: number, color: string): void {
  const y = ps.valueToY(price);
  if (!(y >= 0 && y <= ps.height)) return;
  strokeHLine(rc, 0, width, y, color, 'dashed');
}

/**
 * Draw each price line that falls inside the pane, with its label in a small filled tag at the
 * right edge of the plot. Tag text uses whichever theme colour contrasts best with the line colour.
 */
export function drawPriceLines(rc: RenderContext, ps: PriceScale, width: number, lines: readonly PriceLine[]): void {
  if (lines.length === 0) return;
  const { ctx, theme } = rc;
  for (const line of lines) {
    if (!Number.isFinite(line.price)) continue;
    const y = ps.valueToY(line.price);
    if (!(y >= 0 && y <= ps.height)) continue;
    strokeHLine(rc, 0, width, y, line.color, line.lineStyle);
    if (!line.label) continue;

    ctx.font = uiFont(theme, 11, 500);
    const tagWidth = Math.min(width - TAG_MARGIN * 2, Math.ceil(textWidth(ctx, line.label)) + 12);
    if (tagWidth <= 12) continue;
    const left = width - TAG_MARGIN - tagWidth;
    const top = Math.round(Math.min(ps.height - TAG_HEIGHT, Math.max(0, y - TAG_HEIGHT / 2)));
    ctx.fillStyle = line.color;
    ctx.beginPath();
    roundedRectPath(ctx, left, top, tagWidth, TAG_HEIGHT, 3);
    ctx.fill();
    ctx.fillStyle = pickContrast(line.color, theme.background, theme.text);
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.fillText(line.label, left + 6, top + TAG_HEIGHT / 2 + 0.5, tagWidth - 8);
  }
}
