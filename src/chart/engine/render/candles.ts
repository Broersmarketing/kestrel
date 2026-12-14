/**
 * Main series renderers: filled candles, hollow candles, OHLC bars, line and area.
 * All of them iterate only the visible index window and batch geometry into one path per colour.
 * The ctx must be translated to the price pane's top-left and clipped to it.
 */
import type { Candle } from '../../../types';
import type { ChartType } from '../../types';
import { candleAccent, candleColorsOf } from '../../types';
import type { PriceScale } from '../priceScale';
import type { TimeScale } from '../timeScale';
import type { RenderContext } from './context';

/** Below this bar spacing candles and bars collapse to plain high-low lines. */
export const THIN_BAR_SPACING = 3;

/** Wick / stem width in device pixels. */
export function wickDevicePx(dpr: number): number {
  return Math.max(1, Math.floor(dpr));
}

/**
 * Candle body width in device pixels for a bar spacing: ~72% of the slot, at least the wick
 * width, leaving a gap to the neighbour when the slot allows, and with the same parity as the
 * wick so the wick sits exactly in the middle.
 */
export function bodyWidthDevicePx(barSpacing: number, dpr: number): number {
  const wick = wickDevicePx(dpr);
  const slot = Math.floor(barSpacing * dpr);
  let w = Math.max(wick, Math.round(barSpacing * 0.72 * dpr));
  if (w >= slot && slot > wick) w = slot - 1;
  if ((w - wick) % 2 !== 0) w -= 1;
  return Math.max(wick, w);
}

/**
 * True when a bar slot is narrower than a wick (a long history fitted into the plot: under one
 * device pixel per bar at pixel ratio 1, under one CSS pixel on high-density screens, where the
 * wick is 2-3 device px). One wick per bar would then overlap its neighbours, so the series is
 * drawn as one-device-pixel high-low columns instead, merging the bars that share a column.
 */
export function isDense(barSpacing: number, dpr: number): boolean {
  return barSpacing * dpr < wickDevicePx(dpr);
}

/**
 * Device pixel column (its left edge, in device px) that a bar centred at CSS-px `x` falls in when
 * the series is dense. Shared with the volume painter so both merge exactly the same bars.
 */
export function denseColumn(x: number, dpr: number): number {
  return Math.round(x * dpr - 0.5);
}

/**
 * Dense rendering: bars that fall on the same device pixel column are merged into a single
 * high-low line coloured by the column's net direction (last close vs first open). Without this
 * a fitted 20,000-bar history would emit 20,000 overlapping rectangles per frame and the later
 * colour would always win. Work is still O(visible bars) but the path is bounded by the plot's
 * pixel width. Shared by candles, hollow candles and OHLC bars.
 *
 * Columns are exactly one DEVICE pixel wide whatever the pixel ratio (not the wick width, which is
 * 2-3 device px on high-density screens): neighbouring columns are one device pixel apart, so
 * anything wider would overlap and let the second colour pass paint over the first.
 */
function drawDenseColumns(
  rc: RenderContext,
  ts: TimeScale,
  ps: PriceScale,
  candles: readonly Candle[],
  first: number,
  last: number,
): void {
  const { ctx, dpr, theme } = rc;
  const colors = candleColorsOf(theme);
  const inv = 1 / dpr;

  for (let pass = 0; pass < 2; pass++) {
    const wantUp = pass === 0;
    ctx.beginPath();
    let column = NaN;
    let open = 0;
    let close = 0;
    let high = -Infinity;
    let low = Infinity;
    for (let i = first; i <= last + 1; i++) {
      const c = i <= last ? candles[i] : undefined;
      const col = c ? denseColumn(ts.indexToX(i), dpr) : NaN;
      if (col !== column) {
        if (high >= low && close >= open === wantUp) {
          const yh = Math.round(ps.valueToY(high) * dpr);
          const yl = Math.max(yh + 1, Math.round(ps.valueToY(low) * dpr));
          ctx.rect(column * inv, yh * inv, inv, (yl - yh) * inv);
        }
        if (!c) break;
        column = col;
        open = c.open;
        high = -Infinity;
        low = Infinity;
      }
      if (c) {
        close = c.close;
        if (c.high > high) high = c.high;
        if (c.low < low) low = c.low;
      }
    }
    ctx.fillStyle = candleAccent(colors, wantUp);
    ctx.fill();
  }
}

function drawCandleBodies(
  rc: RenderContext,
  ts: TimeScale,
  ps: PriceScale,
  candles: readonly Candle[],
  first: number,
  last: number,
  hollow: boolean,
): void {
  const { ctx, dpr, theme } = rc;
  if (isDense(ts.barSpacing, dpr)) {
    drawDenseColumns(rc, ts, ps, candles, first, last);
    return;
  }
  const inv = 1 / dpr;
  const wick = wickDevicePx(dpr);
  const thin = ts.barSpacing < THIN_BAR_SPACING;
  const body = bodyWidthDevicePx(ts.barSpacing, dpr);
  const half = (body - wick) / 2;
  const colors = candleColorsOf(theme);

  /** Device-pixel geometry of bar `i`. */
  const geometry = (i: number) => {
    const c = candles[i];
    const wl = Math.round(ts.indexToX(i) * dpr - wick / 2);
    const yh = Math.round(ps.valueToY(c.high) * dpr);
    const yl = Math.max(yh + 1, Math.round(ps.valueToY(c.low) * dpr));
    const yo = Math.round(ps.valueToY(c.open) * dpr);
    const yc = Math.round(ps.valueToY(c.close) * dpr);
    const top = Math.min(yo, yc);
    const bottom = Math.max(top + wick, Math.max(yo, yc));
    return { wl, yh, yl, top, bottom, bl: wl - half };
  };

  for (let pass = 0; pass < 2; pass++) {
    const up = pass === 0;
    const bodyColor = up ? colors.upBody : colors.downBody;
    const borderColor = up ? colors.upBorder : colors.downBorder;
    const wickColor = up ? colors.upWick : colors.downWick;
    // Hollow candles leave rising bodies empty: only the border shows.
    const hollowBody = hollow && up;
    const matches = (i: number): boolean => candles[i].close >= candles[i].open === up;

    if (thin) {
      // Too narrow for a body: one high-low line per bar, in the colour that shows the most.
      ctx.beginPath();
      for (let i = first; i <= last; i++) {
        if (!matches(i)) continue;
        const g = geometry(i);
        ctx.rect(g.wl * inv, g.yh * inv, wick * inv, (g.yl - g.yh) * inv);
      }
      ctx.fillStyle = hollowBody ? borderColor : candleAccent(colors, up);
      ctx.fill();
      continue;
    }

    // Wicks, above and below the body (never through it, so a hollow body stays empty).
    ctx.beginPath();
    for (let i = first; i <= last; i++) {
      if (!matches(i)) continue;
      const g = geometry(i);
      if (g.top > g.yh) ctx.rect(g.wl * inv, g.yh * inv, wick * inv, (g.top - g.yh) * inv);
      if (g.yl > g.bottom) ctx.rect(g.wl * inv, g.bottom * inv, wick * inv, (g.yl - g.bottom) * inv);
    }
    ctx.fillStyle = wickColor;
    ctx.fill();

    if (!hollowBody) {
      ctx.beginPath();
      for (let i = first; i <= last; i++) {
        if (!matches(i)) continue;
        const g = geometry(i);
        ctx.rect(g.bl * inv, g.top * inv, body * inv, (g.bottom - g.top) * inv);
      }
      ctx.fillStyle = bodyColor;
      ctx.fill();
    }

    // Borders: a one-wick-wide ring (even-odd: the inner rect punches the hole). A body too small
    // for a hole is filled with the border colour, as an outline that thick would cover it anyway.
    if (hollowBody || borderColor !== bodyColor) {
      ctx.beginPath();
      for (let i = first; i <= last; i++) {
        if (!matches(i)) continue;
        const g = geometry(i);
        ctx.rect(g.bl * inv, g.top * inv, body * inv, (g.bottom - g.top) * inv);
        if (body > 2 * wick && g.bottom - g.top > 2 * wick) {
          ctx.rect((g.bl + wick) * inv, (g.top + wick) * inv, (body - 2 * wick) * inv, (g.bottom - g.top - 2 * wick) * inv);
        }
      }
      ctx.fillStyle = borderColor;
      ctx.fill('evenodd');
    }
  }
}

function drawOhlcBars(
  rc: RenderContext,
  ts: TimeScale,
  ps: PriceScale,
  candles: readonly Candle[],
  first: number,
  last: number,
): void {
  const { ctx, dpr, theme } = rc;
  if (isDense(ts.barSpacing, dpr)) {
    drawDenseColumns(rc, ts, ps, candles, first, last);
    return;
  }
  const inv = 1 / dpr;
  const wick = wickDevicePx(dpr);
  const thin = ts.barSpacing < THIN_BAR_SPACING;
  const tick = Math.max(wick, Math.round(Math.min(ts.barSpacing * 0.32, 7) * dpr));
  const colors = candleColorsOf(theme);

  for (let pass = 0; pass < 2; pass++) {
    const up = pass === 0;
    ctx.beginPath();
    for (let i = first; i <= last; i++) {
      const c = candles[i];
      if (c.close >= c.open !== up) continue;
      const wl = Math.round(ts.indexToX(i) * dpr - wick / 2);
      const yh = Math.round(ps.valueToY(c.high) * dpr);
      const yl = Math.max(yh + 1, Math.round(ps.valueToY(c.low) * dpr));
      ctx.rect(wl * inv, yh * inv, wick * inv, (yl - yh) * inv);
      if (thin) continue;
      const yo = Math.round(ps.valueToY(c.open) * dpr - wick / 2);
      const yc = Math.round(ps.valueToY(c.close) * dpr - wick / 2);
      ctx.rect((wl - tick) * inv, yo * inv, tick * inv, wick * inv);
      ctx.rect((wl + wick) * inv, yc * inv, tick * inv, wick * inv);
    }
    ctx.fillStyle = candleAccent(colors, up);
    ctx.fill();
  }
}

/** Trace the close line over bars a..b into the current path. Returns the number of points. */
function traceCloses(
  ctx: CanvasRenderingContext2D,
  ts: TimeScale,
  ps: PriceScale,
  candles: readonly Candle[],
  a: number,
  b: number,
): number {
  let points = 0;
  for (let i = a; i <= b; i++) {
    const y = ps.valueToY(candles[i].close);
    if (!Number.isFinite(y)) continue;
    const x = ts.indexToX(i);
    if (points === 0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
    points++;
  }
  return points;
}

function drawLineSeries(
  rc: RenderContext,
  ts: TimeScale,
  ps: PriceScale,
  candles: readonly Candle[],
  first: number,
  last: number,
  area: boolean,
): void {
  const { ctx, theme } = rc;
  // One bar beyond each edge so the line runs off-screen instead of stopping short.
  const a = Math.max(0, first - 1);
  const b = Math.min(candles.length - 1, last + 1);
  if (b < a) return;

  if (a === b) {
    const y = ps.valueToY(candles[a].close);
    if (!Number.isFinite(y)) return;
    ctx.fillStyle = theme.line;
    ctx.beginPath();
    ctx.arc(ts.indexToX(a), y, 2, 0, Math.PI * 2);
    ctx.fill();
    return;
  }

  if (area) {
    ctx.beginPath();
    if (traceCloses(ctx, ts, ps, candles, a, b) > 1) {
      ctx.lineTo(ts.indexToX(b), ps.height);
      ctx.lineTo(ts.indexToX(a), ps.height);
      ctx.closePath();
      const gradient = ctx.createLinearGradient(0, 0, 0, ps.height);
      gradient.addColorStop(0, theme.areaTop);
      gradient.addColorStop(1, theme.areaBottom);
      ctx.fillStyle = gradient;
      ctx.fill();
    }
  }

  ctx.beginPath();
  if (traceCloses(ctx, ts, ps, candles, a, b) > 1) {
    ctx.strokeStyle = theme.line;
    ctx.lineWidth = 1.5;
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';
    ctx.stroke();
  }
}

/**
 * Draw bars `first..last` (inclusive; nothing when first > last) in the given chart type.
 *  - candles: filled bodies with 1 px wicks; high-low lines when the spacing is under 3 px.
 *    Body, border and wick each take their own colour per direction (see `CandleColors`).
 *  - hollow:  like candles but rising bars are outlined only (in the up border colour).
 *  - bars:    OHLC stems with open (left) and close (right) ticks, in the body colours.
 *  (all three merge bars into one high-low column per device pixel once bars are narrower than
 *  a wick, see isDense)
 *  - line:    close-to-close line.
 *  - area:    the line plus a vertical gradient down to the pane bottom.
 */
export function drawSeries(
  rc: RenderContext,
  type: ChartType,
  ts: TimeScale,
  ps: PriceScale,
  candles: readonly Candle[],
  first: number,
  last: number,
): void {
  if (last < first || candles.length === 0) return;
  switch (type) {
    case 'candles':
      drawCandleBodies(rc, ts, ps, candles, first, last, false);
      break;
    case 'hollow':
      drawCandleBodies(rc, ts, ps, candles, first, last, true);
      break;
    case 'bars':
      drawOhlcBars(rc, ts, ps, candles, first, last);
      break;
    case 'line':
      drawLineSeries(rc, ts, ps, candles, first, last, false);
      break;
    case 'area':
      drawLineSeries(rc, ts, ps, candles, first, last, true);
      break;
  }
}
