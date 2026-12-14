/**
 * Index-based horizontal scale. Bars are evenly spaced by index regardless of the time gaps between
 * them (weekends, closed sessions), which is what makes a session chart look continuous.
 *
 * Geometry (all CSS px, relative to the plot's left edge):
 *   x(i) = width - (count - 1 + rightOffset - i + 0.5) * barSpacing
 * so with rightOffset = 0 the newest bar's slot touches the right edge, and a positive rightOffset
 * leaves that many empty bar slots to its right. Because the viewport is anchored to the NEWEST
 * bar, prepending history never moves what is on screen.
 *
 * The class is pure state + maths: no DOM, no timers.
 */
import type { Candle } from '../../types';
import { clamp } from './math';

/** Smallest bar spacing a user gesture can zoom out to. */
export const MIN_BAR_SPACING = 1;
/** Largest bar spacing a user gesture can zoom in to. */
export const MAX_BAR_SPACING = 80;
/**
 * Programmatic fits (`fitIndices`, used by "fit all" and range presets) may go below
 * MIN_BAR_SPACING so that even a very long history fits a phone-sized plot: 0.005 px per bar is
 * 60,000 bars across 300 px. The painters merge bars per pixel column at such densities.
 */
export const MIN_FIT_BAR_SPACING = 0.005;
/** Bar spacing (CSS px per bar) of the default view on a desktop-sized plot. */
export const DEFAULT_BAR_SPACING = 8;
/** Empty bar slots kept right of the newest bar in the default view. */
export const DEFAULT_RIGHT_OFFSET = 4;
/** The user may scroll into empty future space until it covers this fraction of the plot width. */
export const MAX_FUTURE_FRACTION = 0.7;
/** Scrolling towards the past stops when only this many bars remain on screen (fewer if the plot cannot hold that many slots). */
export const MIN_VISIBLE_BARS = 5;

const EMPTY: readonly Candle[] = [];
/** Tolerance (in bars) so float noise cannot make an off-screen slot count as visible. */
const EDGE_EPSILON = 1e-6;

/**
 * Default spacing for a plot of the given width: 8 px on desktop, tightening to 4 px on narrow
 * plots so that roughly 60 bars or more are visible on a phone.
 */
export function defaultBarSpacing(plotWidth: number): number {
  if (!(plotWidth > 0)) return DEFAULT_BAR_SPACING;
  return clamp(plotWidth / 68, 4, DEFAULT_BAR_SPACING);
}

/** Index of the first candle whose time is >= `time` (candles.length if none). Binary search. */
export function lowerBoundTime(candles: readonly Candle[], time: number): number {
  let lo = 0;
  let hi = candles.length;
  while (lo < hi) {
    const mid = (lo + hi) >>> 1;
    if (candles[mid].time < time) lo = mid + 1;
    else hi = mid;
  }
  return lo;
}

/**
 * Scroll / zoom state of the horizontal axis plus the index <-> x and time <-> x transforms (see
 * the geometry note at the top of this file). Holds a reference to the candle array it is given;
 * it never copies or mutates it.
 */
export class TimeScale {
  private candles: readonly Candle[] = EMPTY;
  private intervalMs = 60_000;
  private plotWidth = 0;
  private spacing = DEFAULT_BAR_SPACING;
  private offset = DEFAULT_RIGHT_OFFSET;

  /**
   * Point the scale at a (possibly replaced or grown) candle array. Does not change spacing or
   * offset; only re-applies the scroll clamps for the new bar count.
   */
  setData(candles: readonly Candle[], intervalMs: number): void {
    this.candles = candles;
    this.intervalMs = intervalMs > 0 ? intervalMs : 60_000;
    this.offset = this.clampOffset(this.offset);
  }

  /** Set the plot width in CSS px. The view stays anchored to its right edge. */
  setWidth(width: number): void {
    this.plotWidth = width > 0 ? width : 0;
    this.offset = this.clampOffset(this.offset);
  }

  /** Number of loaded bars. */
  get count(): number {
    return this.candles.length;
  }

  get width(): number {
    return this.plotWidth;
  }

  /** CSS px per bar. */
  get barSpacing(): number {
    return this.spacing;
  }

  /** Empty bar slots right of the newest bar (negative when scrolled back in time). */
  get rightOffset(): number {
    return this.offset;
  }

  /**
   * Lowest right offset allowed: scrolled back until only MIN_VISIBLE_BARS remain on screen. When
   * the plot is too narrow to hold that many slots at the current spacing (zoomed far in on a
   * phone) the limit is the number of whole slots that do fit, at least one; otherwise the oldest
   * bars could never be scrolled into view. With no width the plain MIN_VISIBLE_BARS limit applies.
   */
  minRightOffset(): number {
    const n = this.count;
    const room = this.plotWidth > 0 ? Math.max(1, Math.floor(this.plotWidth / this.spacing + EDGE_EPSILON)) : MIN_VISIBLE_BARS;
    return Math.min(MIN_VISIBLE_BARS, n, room) - n;
  }

  /** Highest right offset allowed: MAX_FUTURE_FRACTION of the plot is empty future space. */
  maxRightOffset(): number {
    return Math.max(0, (this.plotWidth * MAX_FUTURE_FRACTION) / this.spacing);
  }

  /**
   * Apply the scroll limits. While the plot has no width (container hidden or detached) the
   * future-space limit cannot be evaluated, so only the past limit applies; otherwise a chart
   * that is hidden for a moment would come back with its right-hand margin scrolled away.
   */
  private clampOffset(offset: number): number {
    if (!Number.isFinite(offset)) return 0;
    const min = this.minRightOffset();
    if (this.plotWidth <= 0) return Math.max(min, offset);
    return clamp(offset, min, this.maxRightOffset());
  }

  /** Set the right offset in bars (clamped to the scroll limits). */
  setRightOffset(offset: number): void {
    this.offset = this.clampOffset(offset);
  }

  /**
   * Set the spacing directly, keeping the right edge anchored. `min` defaults to the gesture
   * minimum; pass MIN_FIT_BAR_SPACING for programmatic fits.
   */
  setBarSpacing(spacing: number, min: number = MIN_BAR_SPACING): void {
    if (!Number.isFinite(spacing)) return;
    this.spacing = clamp(spacing, min, MAX_BAR_SPACING);
    this.offset = this.clampOffset(this.offset);
  }

  /** Default view: default spacing for the current width, newest bars at the right. */
  reset(): void {
    this.spacing = defaultBarSpacing(this.plotWidth);
    this.offset = this.clampOffset(DEFAULT_RIGHT_OFFSET);
  }

  /** Centre x of the bar slot at (possibly fractional or out-of-range) `index`. */
  indexToX(index: number): number {
    return this.plotWidth - (this.count - 1 + this.offset - index + 0.5) * this.spacing;
  }

  /** Inverse of indexToX: fractional index at `x`. */
  xToIndex(x: number): number {
    return this.count - 1 + this.offset + 0.5 - (this.plotWidth - x) / this.spacing;
  }

  /** Whole index of the bar slot containing `x`. Not clamped to the loaded bars. */
  barIndexAt(x: number): number {
    return Math.round(this.xToIndex(x));
  }

  /**
   * First loaded bar whose slot overlaps the plot (a slot that merely touches the edge does not
   * count). Greater than lastVisible() when no bar is visible.
   */
  firstVisible(): number {
    return Math.max(0, Math.floor(this.xToIndex(0) + 0.5 + EDGE_EPSILON));
  }

  /** Last loaded bar whose slot overlaps the plot. -1 when there is no data. */
  lastVisible(): number {
    return Math.min(this.count - 1, Math.ceil(this.xToIndex(this.plotWidth) + 0.5 - EDGE_EPSILON) - 1);
  }

  /**
   * True when the newest bar is on screen. While the plot has no width (container hidden or
   * detached) nothing is on screen, so the answer is what it would be once the plot is shown
   * again: true unless the view has been scrolled back past the newest bar. That keeps a hidden
   * chart following a stream instead of drifting one bar into the past with every new bar.
   */
  isAtRealtime(): boolean {
    const n = this.count;
    if (n === 0) return false;
    if (this.plotWidth <= 0) return this.offset > -1 + EDGE_EPSILON;
    return this.lastVisible() === n - 1 && this.firstVisible() <= n - 1;
  }

  /**
   * Multiply the spacing by `factor` (> 1 zooms in) while keeping the fractional bar under `x`
   * at the same pixel. The spacing is clamped to MIN_BAR_SPACING..MAX_BAR_SPACING; if a fit has
   * taken it below the minimum it can be zoomed in but not further out. When the scroll clamp
   * would be violated the anchor gives way to the clamp.
   */
  zoomAt(x: number, factor: number): void {
    if (!(factor > 0) || !Number.isFinite(factor)) return;
    const anchor = this.xToIndex(x);
    const min = Math.min(MIN_BAR_SPACING, this.spacing);
    const next = clamp(this.spacing * factor, min, MAX_BAR_SPACING);
    if (next === this.spacing) return;
    this.spacing = next;
    const base = anchor - 0.5 + (this.plotWidth - x) / next;
    this.offset = this.clampOffset(base - (this.count - 1));
  }

  /**
   * Scroll by pixels. Positive `dx` drags the content to the right (towards older bars).
   * Returns true if the view actually moved (false when pinned at a scroll limit).
   */
  scrollPx(dx: number): boolean {
    return this.scrollBars(-dx / this.spacing);
  }

  /** Scroll by bars. Positive moves the view towards newer bars. Returns true if it moved. */
  scrollBars(bars: number): boolean {
    if (!Number.isFinite(bars)) return false;
    const before = this.offset;
    this.offset = this.clampOffset(before + bars);
    return this.offset !== before;
  }

  /** Keep the current spacing and bring the newest bar back to its default position. */
  scrollToRealtime(): void {
    this.offset = this.clampOffset(DEFAULT_RIGHT_OFFSET);
  }

  /**
   * Fit bars `first..last` (inclusive) across the plot, leaving `padBars` empty slots on the
   * right. Spacing may go as low as MIN_FIT_BAR_SPACING; if the range still does not fit (or is
   * narrower than the plot at the maximum spacing) the view is anchored to `last`.
   */
  fitIndices(first: number, last: number, padBars = 0): void {
    const n = this.count;
    if (n === 0 || this.plotWidth <= 0) return;
    const a = clamp(Math.min(first, last), 0, n - 1);
    const b = clamp(Math.max(first, last), 0, n - 1);
    const slots = b - a + 1 + Math.max(0, padBars);
    this.spacing = clamp(this.plotWidth / slots, MIN_FIT_BAR_SPACING, MAX_BAR_SPACING);
    this.offset = this.clampOffset(b - (n - 1) + Math.max(0, padBars));
  }

  /**
   * Call after `added` bars were appended to the array passed to setData. If the newest bar was
   * on screen (`wasAtRealtime`) the offset is kept so the view follows the new bar; otherwise the
   * offset is reduced so the bars the user is looking at do not move.
   */
  notifyAppended(added: number, wasAtRealtime: boolean): void {
    if (added <= 0) return;
    this.offset = this.clampOffset(wasAtRealtime ? this.offset : this.offset - added);
  }

  /**
   * Call after bars were prepended. The viewport is anchored to the newest bar, so nothing moves;
   * this only re-applies the scroll clamps for the new count.
   */
  notifyPrepended(): void {
    this.offset = this.clampOffset(this.offset);
  }

  /**
   * Fractional bar index for an arbitrary time. Times between two bars interpolate linearly
   * between their indices; times before the first / after the last bar extrapolate at one bar
   * per nominal interval. NaN when there is no data.
   */
  timeToIndex(time: number): number {
    const c = this.candles;
    const n = c.length;
    if (n === 0) return NaN;
    const t0 = c[0].time;
    const tn = c[n - 1].time;
    if (time <= t0) return (time - t0) / this.intervalMs;
    if (time >= tn) return n - 1 + (time - tn) / this.intervalMs;
    const hi = lowerBoundTime(c, time);
    const th = c[hi].time;
    if (th === time) return hi;
    const tl = c[hi - 1].time;
    return hi - 1 + (time - tl) / (th - tl);
  }

  /** Inverse of timeToIndex (interpolates and extrapolates the same way). NaN when empty. */
  indexToTime(index: number): number {
    const c = this.candles;
    const n = c.length;
    if (n === 0) return NaN;
    if (index <= 0) return c[0].time + index * this.intervalMs;
    if (index >= n - 1) return c[n - 1].time + (index - (n - 1)) * this.intervalMs;
    const lo = Math.floor(index);
    const tl = c[lo].time;
    return tl + (index - lo) * (c[lo + 1].time - tl);
  }

  /** Pixel x for an arbitrary time (see timeToIndex). NaN when there is no data. */
  timeToX(time: number): number {
    return this.indexToX(this.timeToIndex(time));
  }

  /** Time at pixel x (see indexToTime). NaN when there is no data. */
  xToTime(x: number): number {
    return this.indexToTime(this.xToIndex(x));
  }
}
