/**
 * Generic indicator painter. It only understands the registry contracts (plots, fills, guides),
 * never a specific indicator. Value arrays are right-aligned to the candle array, so a result
 * that is briefly one bar behind a streamed bar (or a prepend) still paints without throwing.
 * The ctx must be translated to the pane's top-left and clipped to it.
 */
import type { IndicatorFill, IndicatorPlot } from '../../../indicators/types';
import type { ChartIndicator } from '../../types';
import { formatPrice } from '../../../lib/format';
import { alignOffset } from '../extent';
import type { PriceScale } from '../priceScale';
import type { TimeScale } from '../timeScale';
import type { RenderContext } from './context';
import { strokeHLine, uiFont } from './context';
import { THIN_BAR_SPACING, bodyWidthDevicePx, wickDevicePx } from './candles';

function slotColor(indicator: ChartIndicator, slot: number, fallback: string): string {
  const color = indicator.instance.colors[slot];
  return typeof color === 'string' && color !== '' ? color : fallback;
}

function drawLinePlot(
  rc: RenderContext,
  ts: TimeScale,
  ps: PriceScale,
  plot: IndicatorPlot,
  candleCount: number,
  first: number,
  last: number,
  color: string,
): void {
  const { ctx } = rc;
  const values = plot.values;
  const offset = alignOffset(candleCount, values.length);
  // One bar beyond each edge so lines continue off-screen.
  const a = Math.max(0, first - 1 - offset);
  const b = Math.min(values.length - 1, last + 1 - offset);
  if (b < a) return;

  ctx.beginPath();
  let penDown = false;
  let drew = false;
  for (let j = a; j <= b; j++) {
    const v = values[j];
    if (v == null || !Number.isFinite(v)) {
      penDown = false; // a gap breaks the path
      continue;
    }
    const x = ts.indexToX(j + offset);
    const y = ps.valueToY(v);
    if (penDown) {
      ctx.lineTo(x, y);
      drew = true;
    } else {
      ctx.moveTo(x, y);
      penDown = true;
    }
  }
  if (!drew) return;
  ctx.strokeStyle = color;
  ctx.lineWidth = 1.5;
  ctx.lineJoin = 'round';
  ctx.lineCap = plot.style === 'dashed' ? 'butt' : 'round';
  ctx.setLineDash(plot.style === 'dashed' ? [5, 4] : []);
  ctx.stroke();
  ctx.setLineDash([]);
}

function drawHistogram(
  rc: RenderContext,
  ts: TimeScale,
  ps: PriceScale,
  plot: IndicatorPlot,
  candleCount: number,
  first: number,
  last: number,
  color: string,
): void {
  const { ctx, dpr, theme } = rc;
  const values = plot.values;
  const offset = alignOffset(candleCount, values.length);
  const a = Math.max(0, first - offset);
  const b = Math.min(values.length - 1, last - offset);
  if (b < a) return;

  const inv = 1 / dpr;
  const wick = wickDevicePx(dpr);
  const width = ts.barSpacing < THIN_BAR_SPACING ? wick : bodyWidthDevicePx(ts.barSpacing, dpr);
  const half = (width - wick) / 2;
  const zeroY = Math.round(Math.min(ps.height, Math.max(0, ps.valueToY(0))) * dpr);
  const passes = plot.signColored ? 2 : 1;

  ctx.globalAlpha = 0.78;
  for (let pass = 0; pass < passes; pass++) {
    ctx.beginPath();
    for (let j = a; j <= b; j++) {
      const v = values[j];
      if (v == null || !Number.isFinite(v)) continue;
      if (plot.signColored && v >= 0 !== (pass === 0)) continue;
      const y = Math.round(ps.valueToY(v) * dpr);
      const h = Math.max(1, Math.abs(y - zeroY));
      // Positive values grow up from the zero line, negative ones hang below it.
      const top = y < zeroY ? zeroY - h : zeroY;
      const left = Math.round(ts.indexToX(j + offset) * dpr - wick / 2) - half;
      ctx.rect(left * inv, top * inv, width * inv, h * inv);
    }
    ctx.fillStyle = plot.signColored ? (pass === 0 ? theme.up : theme.down) : color;
    ctx.fill();
  }
  ctx.globalAlpha = 1;
}

function drawFill(
  rc: RenderContext,
  ts: TimeScale,
  ps: PriceScale,
  fill: IndicatorFill,
  from: IndicatorPlot,
  to: IndicatorPlot,
  candleCount: number,
  first: number,
  last: number,
  color: string,
): void {
  const { ctx } = rc;
  const fo = alignOffset(candleCount, from.values.length);
  const to2 = alignOffset(candleCount, to.values.length);
  const a = Math.max(0, first - 1);
  const b = Math.min(candleCount - 1, last + 1);
  if (b < a) return;

  const both = (i: number): boolean => {
    const u = from.values[i - fo];
    const v = to.values[i - to2];
    return u != null && v != null && Number.isFinite(u) && Number.isFinite(v);
  };

  ctx.beginPath();
  let any = false;
  let runStart = -1;
  for (let i = a; i <= b + 1; i++) {
    const ok = i <= b && both(i);
    if (ok) {
      const x = ts.indexToX(i);
      const y = ps.valueToY(from.values[i - fo] as number);
      if (runStart < 0) {
        runStart = i;
        ctx.moveTo(x, y);
      } else {
        ctx.lineTo(x, y);
      }
    } else if (runStart >= 0) {
      // Close the run by walking back along the other plot.
      for (let k = i - 1; k >= runStart; k--) {
        ctx.lineTo(ts.indexToX(k), ps.valueToY(to.values[k - to2] as number));
      }
      ctx.closePath();
      any = any || i - 1 > runStart;
      runStart = -1;
    }
  }
  if (!any) return;
  ctx.globalAlpha = Math.min(1, Math.max(0, fill.opacity));
  ctx.fillStyle = color;
  ctx.fill();
  ctx.globalAlpha = 1;
}

/**
 * Paint one indicator over bars `first..last`: fills first, then histograms, then lines, so
 * lines stay on top. Plot colours come from the instance's colour slots (theme line colour if a
 * slot is missing); sign-coloured histograms use the theme's up/down colours.
 */
export function drawIndicator(
  rc: RenderContext,
  ts: TimeScale,
  ps: PriceScale,
  indicator: ChartIndicator,
  candleCount: number,
  first: number,
  last: number,
): void {
  if (last < first) return;
  const { result } = indicator;
  const fallback = rc.theme.line;

  if (result.fills) {
    for (const fill of result.fills) {
      const from = result.plots.find((p) => p.key === fill.from);
      const to = result.plots.find((p) => p.key === fill.to);
      if (!from || !to) continue;
      drawFill(rc, ts, ps, fill, from, to, candleCount, first, last, slotColor(indicator, fill.colorSlot, fallback));
    }
  }
  for (const plot of result.plots) {
    if (plot.style !== 'histogram') continue;
    drawHistogram(rc, ts, ps, plot, candleCount, first, last, slotColor(indicator, plot.colorSlot, fallback));
  }
  for (const plot of result.plots) {
    if (plot.style === 'histogram') continue;
    drawLinePlot(rc, ts, ps, plot, candleCount, first, last, slotColor(indicator, plot.colorSlot, fallback));
  }
}

/** Minimum vertical distance (px) between two guide labels; closer ones would overprint. */
const GUIDE_LABEL_GAP = 12;
const guideLabelYs: number[] = [];

/**
 * Draw an indicator's horizontal guides (e.g. RSI 30 / 70) as dashed lines across the pane with a
 * small label at the right edge. Guides outside the visible value range are skipped. Every line
 * is drawn, but a label is left out when it would overprint one already drawn (short panes).
 */
export function drawGuides(
  rc: RenderContext,
  ps: PriceScale,
  indicator: ChartIndicator,
  width: number,
  precision: number,
): void {
  const guides = indicator.result.guides;
  if (!guides || guides.length === 0) return;
  const { ctx, theme } = rc;
  ctx.font = uiFont(theme, 10);
  ctx.textAlign = 'right';
  ctx.textBaseline = 'middle';
  guideLabelYs.length = 0;
  for (const guide of guides) {
    if (!Number.isFinite(guide.value)) continue;
    const y = ps.valueToY(guide.value);
    if (!(y >= 0 && y <= ps.height)) continue;
    ctx.globalAlpha = 0.7;
    strokeHLine(rc, 0, width, y, theme.axisText, 'dashed');
    ctx.globalAlpha = 1;

    // The label sits just above its line, or just below when the pane top would cut it off.
    const labelY = y < 14 ? y + 8 : y - 7;
    if (labelY + 5 > ps.height) continue;
    let clash = false;
    for (let k = 0; k < guideLabelYs.length; k++) {
      if (Math.abs(guideLabelYs[k] - labelY) < GUIDE_LABEL_GAP) {
        clash = true;
        break;
      }
    }
    if (clash) continue;
    guideLabelYs.push(labelY);
    ctx.fillStyle = theme.textMuted;
    ctx.fillText(guide.label ?? formatPrice(guide.value, precision), width - 6, labelY);
  }
}
