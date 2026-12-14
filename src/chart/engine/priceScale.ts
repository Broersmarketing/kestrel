/**
 * Vertical value scale for one pane. Maps a value range [min, max] linearly onto the pane height
 * (pane-local CSS px: 0 = pane top, height = pane bottom). Pure state + maths.
 *
 * In 'auto' mode the owner calls setAutoRange every frame with the extent of the visible data;
 * in 'manual' mode (entered by scaleBy / shiftPx) setAutoRange is ignored until resetAuto().
 */
import { clamp } from './math';

/** 'auto' follows the visible data; 'manual' keeps the range the user set by dragging. */
export type PriceScaleMode = 'auto' | 'manual';

/** A value interval. */
export interface ValueRange {
  min: number;
  max: number;
}

const MIN_SPAN = 1e-10;
const MAX_SPAN = 1e14;

/**
 * Expand the data extent [lo, hi] so that it occupies the pane minus `padTop` / `padBottom`
 * (fractions of the pane height, e.g. 0.08). A flat or near-flat extent (span below `minSpan`) is
 * widened symmetrically to `minSpan`, or to 1% of the value (1 when the value is 0) if `minSpan`
 * is 0, so a constant series is drawn mid-pane instead of dividing by zero. Non-finite input
 * yields the neutral range 0..1.
 */
export function paddedRange(lo: number, hi: number, padTop: number, padBottom: number, minSpan = 0): ValueRange {
  if (!Number.isFinite(lo) || !Number.isFinite(hi)) return { min: 0, max: 1 };
  if (lo > hi) {
    const t = lo;
    lo = hi;
    hi = t;
  }
  let span = hi - lo;
  const mid = (lo + hi) / 2;
  const floor = Math.max(minSpan, Math.abs(mid) * 1e-12);
  if (span <= floor) {
    span = minSpan > 0 ? minSpan : Math.abs(mid) * 0.01 || 1;
    lo = mid - span / 2;
    hi = mid + span / 2;
  }
  const inner = Math.max(0.1, 1 - padTop - padBottom);
  const full = span / inner;
  return { min: lo - full * padBottom, max: hi + full * padTop };
}

/**
 * Linear value <-> pixel mapping for one pane, with the auto / manual range state described at the
 * top of this file. All methods tolerate a zero-height pane and non-finite input.
 */
export class PriceScale {
  /** 'auto' follows the visible data; 'manual' keeps whatever the user set. */
  mode: PriceScaleMode = 'auto';
  /** Value at the bottom edge of the pane. */
  min = 0;
  /** Value at the top edge of the pane. */
  max = 1;
  /** Pane height in CSS px. */
  height = 0;

  setHeight(height: number): void {
    this.height = height > 0 ? height : 0;
  }

  /**
   * Fit the padded data extent (see paddedRange). Ignored in manual mode.
   * Returns true if the range changed.
   */
  setAutoRange(lo: number, hi: number, padTop: number, padBottom: number, minSpan = 0): boolean {
    if (this.mode !== 'auto') return false;
    const r = paddedRange(lo, hi, padTop, padBottom, minSpan);
    if (r.min === this.min && r.max === this.max) return false;
    this.min = r.min;
    this.max = r.max;
    return true;
  }

  /** Value -> pane-local y. Larger values are higher on screen (smaller y). */
  valueToY(value: number): number {
    return ((this.max - value) / (this.max - this.min)) * this.height;
  }

  /** Pane-local y -> value. Returns the mid value when the pane has no height. */
  yToValue(y: number): number {
    if (this.height <= 0) return (this.min + this.max) / 2;
    return this.max - (y / this.height) * (this.max - this.min);
  }

  /**
   * Multiply the visible span by `factor` about the centre of the pane (> 1 shows a wider range,
   * i.e. zooms out) and switch to manual mode. The span is kept within sane numeric limits.
   */
  scaleBy(factor: number): void {
    if (!(factor > 0) || !Number.isFinite(factor)) return;
    const mid = (this.min + this.max) / 2;
    const span = clamp((this.max - this.min) * factor, Math.max(MIN_SPAN, Math.abs(mid) * 1e-9), MAX_SPAN);
    this.min = mid - span / 2;
    this.max = mid + span / 2;
    this.mode = 'manual';
  }

  /**
   * Pan vertically by `dy` CSS px (positive = content moves down) and switch to manual mode.
   * No-op when the pane has no height.
   */
  shiftPx(dy: number): void {
    if (this.height <= 0 || !Number.isFinite(dy)) return;
    const delta = (dy / this.height) * (this.max - this.min);
    this.min += delta;
    this.max += delta;
    this.mode = 'manual';
  }

  /** Return to auto mode; the next setAutoRange takes effect. */
  resetAuto(): void {
    this.mode = 'auto';
  }
}
