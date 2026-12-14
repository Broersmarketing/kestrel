/** Volume bars along the bottom of the price pane, drawn behind the series. */
import type { Candle } from '../../../types';
import type { TimeScale } from '../timeScale';
import type { RenderContext } from './context';
import { THIN_BAR_SPACING, bodyWidthDevicePx, denseColumn, isDense, wickDevicePx } from './candles';

/** Share of the price pane height used by the volume bars. */
export const VOLUME_ZONE_FRACTION = 0.18;

/**
 * Draw volume for bars `first..last`, scaled so the largest visible volume fills the zone.
 * Bars are tinted volumeUp / volumeDown by the candle's direction. Draws nothing when every
 * visible volume is zero. The ctx must be translated to the pane's top-left.
 *
 * In dense mode (see isDense) bars are merged per device pixel column: each column shows the largest
 * volume in it, tinted by the column's net direction, and is one device pixel wide at any pixel
 * ratio, so the translucent up and down bars never overlap and pile up.
 */
export function drawVolume(
  rc: RenderContext,
  ts: TimeScale,
  candles: readonly Candle[],
  first: number,
  last: number,
  paneHeight: number,
): void {
  if (last < first) return;
  let maxVolume = 0;
  for (let i = first; i <= last; i++) {
    const v = candles[i].volume;
    if (v > maxVolume && Number.isFinite(v)) maxVolume = v;
  }
  if (!(maxVolume > 0)) return;

  const { ctx, dpr, theme } = rc;
  const inv = 1 / dpr;
  const wick = wickDevicePx(dpr);
  const width = ts.barSpacing < THIN_BAR_SPACING ? wick : bodyWidthDevicePx(ts.barSpacing, dpr);
  const half = (width - wick) / 2;
  const bottom = Math.round(paneHeight * dpr);
  const zone = paneHeight * VOLUME_ZONE_FRACTION * dpr;

  if (isDense(ts.barSpacing, dpr)) {
    for (let pass = 0; pass < 2; pass++) {
      const wantUp = pass === 0;
      ctx.beginPath();
      let column = NaN;
      let open = 0;
      let close = 0;
      let peak = 0;
      for (let i = first; i <= last + 1; i++) {
        const c = i <= last ? candles[i] : undefined;
        const col = c ? denseColumn(ts.indexToX(i), dpr) : NaN;
        if (col !== column) {
          if (peak > 0 && close >= open === wantUp) {
            const h = Math.max(1, Math.round((peak / maxVolume) * zone));
            ctx.rect(column * inv, (bottom - h) * inv, inv, h * inv);
          }
          if (!c) break;
          column = col;
          open = c.open;
          peak = 0;
        }
        if (c) {
          close = c.close;
          if (c.volume > peak && Number.isFinite(c.volume)) peak = c.volume;
        }
      }
      ctx.fillStyle = wantUp ? theme.volumeUp : theme.volumeDown;
      ctx.fill();
    }
    return;
  }

  for (let pass = 0; pass < 2; pass++) {
    const up = pass === 0;
    ctx.beginPath();
    for (let i = first; i <= last; i++) {
      const c = candles[i];
      if (c.close >= c.open !== up || !(c.volume > 0)) continue;
      const left = Math.round(ts.indexToX(i) * dpr - wick / 2) - half;
      const h = Math.max(1, Math.round((c.volume / maxVolume) * zone));
      ctx.rect(left * inv, (bottom - h) * inv, width * inv, h * inv);
    }
    ctx.fillStyle = up ? theme.volumeUp : theme.volumeDown;
    ctx.fill();
  }
}
