/**
 * Shared drawing context and small canvas helpers for the render functions.
 * Every render function receives a ctx already scaled by the device pixel ratio, so coordinates
 * are CSS pixels; the helpers here snap them to device pixels for crisp output.
 */
import type { ChartTheme } from '../../types';
import { alignFill, alignStroke, hairlineDevicePx } from '../math';

/** What every render function needs. One instance is reused across frames. */
export interface RenderContext {
  ctx: CanvasRenderingContext2D;
  /** Device pixel ratio the ctx transform is scaled by. */
  dpr: number;
  theme: ChartTheme;
}

/** Font size (CSS px) of axis labels and in-plot tags. */
export const AXIS_FONT_PX = 11;
/** Height (CSS px) of the filled labels drawn on the axes. */
export const AXIS_LABEL_HEIGHT = 18;
/** Left padding of text inside the price axis. */
export const AXIS_TEXT_PAD = 8;

/** Monospace font for numbers on the price axis. */
export function axisFont(theme: ChartTheme): string {
  return `${AXIS_FONT_PX}px ${theme.monoFontFamily}`;
}

/** UI font for time labels, tags and guide labels. */
export function uiFont(theme: ChartTheme, size: number = AXIS_FONT_PX, weight = 400): string {
  return `${weight} ${size}px ${theme.fontFamily}`;
}

/** Fill a crisp horizontal hairline from x0 to x1 at y using the current fillStyle. */
export function fillHLine(rc: RenderContext, x0: number, x1: number, y: number): void {
  const t = hairlineDevicePx(rc.dpr) / rc.dpr;
  rc.ctx.fillRect(x0, alignFill(y - t / 2, rc.dpr), x1 - x0, t);
}

/** Fill a crisp vertical hairline from y0 to y1 at x using the current fillStyle. */
export function fillVLine(rc: RenderContext, x: number, y0: number, y1: number): void {
  const t = hairlineDevicePx(rc.dpr) / rc.dpr;
  rc.ctx.fillRect(alignFill(x - t / 2, rc.dpr), y0, t, y1 - y0);
}

/** Line patterns understood by strokeHLine / strokeVLine (same names as PriceLine.lineStyle). */
export type DashStyle = 'solid' | 'dashed' | 'dotted';

const DASHES: Record<DashStyle, number[]> = {
  solid: [],
  dashed: [5, 4],
  dotted: [1.5, 3],
};

/**
 * Stroke a crisp one-pixel horizontal line with a dash pattern. Sets and restores the dash;
 * leaves strokeStyle as given.
 */
export function strokeHLine(rc: RenderContext, x0: number, x1: number, y: number, color: string, style: DashStyle): void {
  const { ctx, dpr } = rc;
  const yy = alignStroke(y, dpr);
  ctx.strokeStyle = color;
  ctx.lineWidth = hairlineDevicePx(dpr) / dpr;
  ctx.setLineDash(DASHES[style]);
  ctx.beginPath();
  ctx.moveTo(x0, yy);
  ctx.lineTo(x1, yy);
  ctx.stroke();
  ctx.setLineDash(DASHES.solid);
}

/** Stroke a crisp one-pixel vertical line with a dash pattern (see strokeHLine). */
export function strokeVLine(rc: RenderContext, x: number, y0: number, y1: number, color: string, style: DashStyle): void {
  const { ctx, dpr } = rc;
  const xx = alignStroke(x, dpr);
  ctx.strokeStyle = color;
  ctx.lineWidth = hairlineDevicePx(dpr) / dpr;
  ctx.setLineDash(DASHES[style]);
  ctx.beginPath();
  ctx.moveTo(xx, y0);
  ctx.lineTo(xx, y1);
  ctx.stroke();
  ctx.setLineDash(DASHES.solid);
}

/** Add a rounded rectangle to the current path (falls back to a plain rect on old engines). */
export function roundedRectPath(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number): void {
  if (typeof ctx.roundRect === 'function') ctx.roundRect(x, y, w, h, r);
  else ctx.rect(x, y, w, h);
}

/** Text width in CSS px; 0 when the context cannot measure (test doubles). */
export function textWidth(ctx: CanvasRenderingContext2D, text: string): number {
  const m = ctx.measureText(text) as TextMetrics | undefined;
  const w = m ? m.width : 0;
  return Number.isFinite(w) ? w : 0;
}
