/**
 * Numeric kernels shared by the indicators.
 *
 * Conventions used by every kernel:
 *  - Series are Float64Arrays in which NaN means "no value" (warm-up). `toValues` converts a
 *    finished buffer into the nullable array the indicator contract requires.
 *  - `start` is the index of the first usable input value, so kernels can be chained (for example
 *    the MACD signal line is an average of a series that itself has a warm-up).
 *  - `out` must have the same length as the input and be pre-filled with NaN (see `nanArray`).
 *  - Each kernel is a single O(n) pass with no per-bar allocation, tolerates empty input and
 *    input shorter than the look-back (it then writes nothing), and returns the index of the
 *    first value it wrote, or the series length when it wrote none.
 */
import type { Candle } from '../types';

/** A Float64Array of length `n` filled with NaN ("no value yet"). */
export function nanArray(n: number): Float64Array {
  const out = new Float64Array(n);
  out.fill(NaN);
  return out;
}

/**
 * Converts a kernel buffer into contract values: every non-finite entry (NaN warm-up, or an
 * Infinity produced by bad input) becomes `null`, and negative zero is normalised to 0.
 */
export function toValues(buffer: Float64Array): (number | null)[] {
  const n = buffer.length;
  const out = new Array<number | null>(n);
  for (let i = 0; i < n; i++) {
    const v = buffer[i];
    out[i] = Number.isFinite(v) ? v + 0 : null;
  }
  return out;
}

/**
 * Simple moving average: the arithmetic mean of the last `period` values, maintained as a
 * rolling sum. First value at `start + period - 1`.
 */
export function smaInto(src: Float64Array, start: number, period: number, out: Float64Array): number {
  const n = src.length;
  const first = start + period - 1;
  if (period < 1 || start < 0 || first >= n) return n;
  let sum = 0;
  for (let i = start; i <= first; i++) sum += src[i];
  out[first] = sum / period;
  for (let i = first + 1; i < n; i++) {
    sum += src[i] - src[i - period];
    out[i] = sum / period;
  }
  return first;
}

/**
 * Exponential smoothing seeded with the simple average of the first `period` values:
 * `out[first] = mean(src[start..first])`, then `out[i] = out[i-1] + alpha * (src[i] - out[i-1])`.
 * Use `alpha = 2 / (period + 1)` for an EMA and `alpha = 1 / period` for Wilder smoothing.
 * First value at `start + period - 1`.
 */
export function smoothInto(
  src: Float64Array,
  start: number,
  period: number,
  alpha: number,
  out: Float64Array,
): number {
  const n = src.length;
  const first = start + period - 1;
  if (period < 1 || start < 0 || first >= n) return n;
  let value = 0;
  for (let i = start; i <= first; i++) value += src[i];
  value /= period;
  out[first] = value;
  for (let i = first + 1; i < n; i++) {
    value += alpha * (src[i] - value);
    out[i] = value;
  }
  return first;
}

/** EMA smoothing factor for a period: 2 / (period + 1). */
export function emaAlpha(period: number): number {
  return 2 / (period + 1);
}

/**
 * Linearly weighted moving average: the newest value has weight `period`, the oldest weight 1,
 * divided by `period * (period + 1) / 2`. Updated incrementally: when the window slides, every
 * old weight drops by one (subtract the old window sum) and the new value enters at full weight.
 * First value at `start + period - 1`.
 */
export function wmaInto(src: Float64Array, start: number, period: number, out: Float64Array): number {
  const n = src.length;
  const first = start + period - 1;
  if (period < 1 || start < 0 || first >= n) return n;
  const denominator = (period * (period + 1)) / 2;
  let sum = 0;
  let weighted = 0;
  for (let k = 0; k < period; k++) {
    const x = src[start + k];
    sum += x;
    weighted += x * (k + 1);
  }
  out[first] = weighted / denominator;
  for (let i = first + 1; i < n; i++) {
    const x = src[i];
    weighted += period * x - sum;
    sum += x - src[i - period];
    out[i] = weighted / denominator;
  }
  return first;
}

/**
 * Rolling mean and POPULATION standard deviation (divide by `period`, not `period - 1`) over the
 * last `period` values. The mean uses the same rolling sum as `smaInto`, so it is bit-identical
 * to an SMA of the same series. The sum of squared deviations is updated incrementally and
 * recomputed exactly once per `period` bars (amortised O(1) per bar) so rounding error cannot
 * accumulate over a long series; it is clamped at zero, so the deviation is never negative or NaN
 * for finite input. First value at `start + period - 1`.
 */
export function meanStdDevInto(
  src: Float64Array,
  start: number,
  period: number,
  meanOut: Float64Array,
  stdDevOut: Float64Array,
): number {
  const n = src.length;
  const first = start + period - 1;
  if (period < 1 || start < 0 || first >= n) return n;
  let sum = 0;
  for (let i = start; i <= first; i++) sum += src[i];
  let mean = sum / period;
  let squares = 0;
  for (let i = start; i <= first; i++) {
    const d = src[i] - mean;
    squares += d * d;
  }
  meanOut[first] = mean;
  stdDevOut[first] = Math.sqrt(squares / period);
  for (let i = first + 1; i < n; i++) {
    const incoming = src[i];
    const outgoing = src[i - period];
    const delta = incoming - outgoing;
    sum += delta;
    const nextMean = sum / period;
    if ((i - first) % period === 0) {
      squares = 0;
      for (let j = i - period + 1; j <= i; j++) {
        const d = src[j] - nextMean;
        squares += d * d;
      }
    } else {
      // S' - S = (in - out) * (in + out - mean' - mean)
      squares += delta * (incoming - nextMean + outgoing - mean);
      if (squares < 0) squares = 0;
    }
    mean = nextMean;
    meanOut[i] = mean;
    stdDevOut[i] = Math.sqrt(squares / period);
  }
  return first;
}

/**
 * Raw stochastic %K: `100 * (close - lowestLow) / (highestHigh - lowestLow)` over the last
 * `period` bars, using monotonic index queues so the rolling extremes cost O(1) amortised per
 * bar. A zero range (flat window) yields 50, and the result is clamped to 0..100 so a close
 * outside its own bar's range cannot escape the scale. First value at `period - 1`.
 */
export function rawStochasticInto(candles: readonly Candle[], period: number, out: Float64Array): number {
  const n = candles.length;
  const first = period - 1;
  if (period < 1 || first >= n) return n;
  const maxQueue = new Int32Array(n);
  const minQueue = new Int32Array(n);
  let maxHead = 0;
  let maxTail = 0;
  let minHead = 0;
  let minTail = 0;
  for (let i = 0; i < n; i++) {
    const candle = candles[i];
    const high = candle.high;
    const low = candle.low;
    while (maxTail > maxHead && candles[maxQueue[maxTail - 1]].high <= high) maxTail--;
    maxQueue[maxTail++] = i;
    while (minTail > minHead && candles[minQueue[minTail - 1]].low >= low) minTail--;
    minQueue[minTail++] = i;
    const windowStart = i - first;
    if (maxQueue[maxHead] < windowStart) maxHead++;
    if (minQueue[minHead] < windowStart) minHead++;
    if (windowStart >= 0) {
      const highest = candles[maxQueue[maxHead]].high;
      const lowest = candles[minQueue[minHead]].low;
      const range = highest - lowest;
      if (range > 0) {
        const k = (100 * (candle.close - lowest)) / range;
        out[i] = k < 0 ? 0 : k > 100 ? 100 : k;
      } else {
        out[i] = 50;
      }
    }
  }
  return first;
}

/**
 * True range per bar: `max(high - low, |high - prevClose|, |low - prevClose|)`. The first bar has
 * no previous close, so its true range is simply `high - low`.
 */
export function trueRangeSeries(candles: readonly Candle[]): Float64Array {
  const n = candles.length;
  const out = new Float64Array(n);
  if (n === 0) return out;
  out[0] = candles[0].high - candles[0].low;
  for (let i = 1; i < n; i++) {
    const candle = candles[i];
    const prevClose = candles[i - 1].close;
    let range = candle.high - candle.low;
    const up = Math.abs(candle.high - prevClose);
    const down = Math.abs(candle.low - prevClose);
    if (up > range) range = up;
    if (down > range) range = down;
    out[i] = range;
  }
  return out;
}
