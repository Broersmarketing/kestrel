/**
 * Tick maths for both axes. Pure.
 *
 *  - Price axis: "nice" steps of 1 / 2 / 2.5 / 5 x 10^n.
 *  - Time axis: every bar gets a calendar WEIGHT (how important a boundary it starts: year >
 *    month > day > hour > minute, with sub-levels such as quarter months or 6-hour marks). Labels
 *    are then chosen from the heaviest level down, keeping a minimum pixel distance, so zooming
 *    out thins labels hierarchically instead of arbitrarily.
 *
 *    Sub-levels within a unit are NESTED (every 10th year is an even year, every 12th hour a 6th
 *    hour, ...). That is what keeps the labels evenly spaced: a level that does not nest, such as
 *    "every 5th year" next to "every 2nd year", knocks out its neighbours (2024 and 2026 around
 *    2025) and leaves uneven holes that finer labels then fall into ("2022  Jul  2025").
 */
import type { Candle } from '../../types';

const NICE_MULTIPLIERS: readonly number[] = [1, 2, 2.5, 5, 10];

/**
 * Smallest "nice" number (1, 2, 2.5 or 5 times a power of ten) that is >= `raw`.
 * When `precision` (decimals shown on the axis) is given, the result is never smaller than one
 * unit of that precision and 2.5-multiples that would need an extra decimal are skipped, so two
 * neighbouring labels can never format to the same text. Non-positive or non-finite input gives 1.
 */
export function niceStep(raw: number, precision?: number): number {
  if (!(raw > 0) || !Number.isFinite(raw)) return 1;
  if (precision !== undefined) raw = Math.max(raw, Math.pow(10, -precision));
  const exp = Math.floor(Math.log10(raw) + 1e-9);
  const base = Math.pow(10, exp);
  const frac = raw / base;
  for (const m of NICE_MULTIPLIERS) {
    if (m < frac - 1e-9) continue;
    // 2.5 x 10^exp needs (1 - exp) decimals.
    if (m === 2.5 && precision !== undefined && 1 - exp > precision) continue;
    return m * base;
  }
  return 10 * base;
}

/**
 * Tick values for a value axis covering [min, max] over `height` CSS px, at nice steps spaced at
 * least `minSpacing` px apart. Ascending. Empty when the range or height is degenerate.
 */
export function priceTicks(min: number, max: number, height: number, minSpacing = 44, precision?: number): number[] {
  const out: number[] = [];
  if (!(max > min) || !(height > 0) || !Number.isFinite(min) || !Number.isFinite(max)) return out;
  // The smallest value step whose ticks are `minSpacing` px apart, rounded up to a nice number.
  // (Dividing the range by a whole number of ticks instead would round the step up twice and
  // leave short panes, such as a 0..100 oscillator pane, with ticks at the two edges only.)
  const step = niceStep(((max - min) * Math.max(1, minSpacing)) / height, precision);
  const start = Math.ceil(min / step - 1e-9);
  const end = Math.floor(max / step + 1e-9);
  if (!(end - start < 500)) return out;
  for (let i = start; i <= end; i++) {
    // toPrecision trims the binary noise of i * step (0.30000000000000004).
    out.push(Number((i * step).toPrecision(12)));
  }
  return out;
}

/** Calendar weights. Higher = more important boundary. All values are < 64. */
export const TIME_WEIGHT = {
  minute: 10,
  minute5: 11,
  minute15: 12,
  minute30: 13,
  hour: 20,
  hour3: 21,
  hour6: 22,
  hour12: 23,
  day: 30,
  week: 31,
  month: 40,
  quarter: 41,
  year: 50,
  year2: 51,
  year10: 52,
} as const;

/**
 * Lowest weight of each calendar unit (minute, hour, day, month, year), ascending. A weight
 * belongs to the last unit whose floor it reaches.
 */
const UNIT_FLOORS: readonly number[] = [TIME_WEIGHT.minute, TIME_WEIGHT.hour, TIME_WEIGHT.day, TIME_WEIGHT.month, TIME_WEIGHT.year];

const DAY_MS = 86_400_000;
const scratchA = new Date(0);
const scratchB = new Date(0);

/**
 * Weight of the bar that opens at `time`, given the open time of the bar before it (`prevTime`,
 * or null for the first bar, which is then compared with the millisecond before it).
 * `utc` selects the calendar: true for daily/weekly bars (session dates), false for intraday bars
 * (viewer's local time zone).
 */
export function timeWeight(time: number, prevTime: number | null, utc: boolean): number {
  const a = scratchA;
  const b = scratchB;
  a.setTime(time);
  b.setTime(prevTime === null ? time - 1 : prevTime);

  const year = utc ? a.getUTCFullYear() : a.getFullYear();
  const prevYear = utc ? b.getUTCFullYear() : b.getFullYear();
  if (year !== prevYear) {
    if (year % 10 === 0) return TIME_WEIGHT.year10;
    if (year % 2 === 0) return TIME_WEIGHT.year2;
    return TIME_WEIGHT.year;
  }

  const month = utc ? a.getUTCMonth() : a.getMonth();
  const prevMonth = utc ? b.getUTCMonth() : b.getMonth();
  if (month !== prevMonth) return month % 3 === 0 ? TIME_WEIGHT.quarter : TIME_WEIGHT.month;

  const date = utc ? a.getUTCDate() : a.getDate();
  const prevDate = utc ? b.getUTCDate() : b.getDate();
  if (date !== prevDate) {
    // Monday-based weekday: a new week starts when the weekday wraps or 7+ days passed.
    const wd = ((utc ? a.getUTCDay() : a.getDay()) + 6) % 7;
    const prevWd = ((utc ? b.getUTCDay() : b.getDay()) + 6) % 7;
    return wd < prevWd || time - b.getTime() >= 7 * DAY_MS ? TIME_WEIGHT.week : TIME_WEIGHT.day;
  }

  const hour = utc ? a.getUTCHours() : a.getHours();
  const prevHour = utc ? b.getUTCHours() : b.getHours();
  const minute = utc ? a.getUTCMinutes() : a.getMinutes();
  if (hour !== prevHour) {
    if (minute === 0) {
      if (hour % 12 === 0) return TIME_WEIGHT.hour12;
      if (hour % 6 === 0) return TIME_WEIGHT.hour6;
      if (hour % 3 === 0) return TIME_WEIGHT.hour3;
    }
    return TIME_WEIGHT.hour;
  }
  if (minute % 30 === 0) return TIME_WEIGHT.minute30;
  if (minute % 15 === 0) return TIME_WEIGHT.minute15;
  if (minute % 5 === 0) return TIME_WEIGHT.minute5;
  return TIME_WEIGHT.minute;
}

/**
 * Fill `out[i]` with the weight of `candles[i]` for i in [from, candles.length). `out` is grown
 * as needed and truncated to the candle count. Pass `from` > 0 to extend after an append.
 */
export function computeTimeWeights(candles: readonly Candle[], utc: boolean, out: number[], from = 0): void {
  const n = candles.length;
  out.length = n;
  for (let i = Math.max(0, from); i < n; i++) {
    out[i] = timeWeight(candles[i].time, i > 0 ? candles[i - 1].time : null, utc);
  }
}

const MONTHS: readonly string[] = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

function pad2(n: number): string {
  return n < 10 ? `0${n}` : String(n);
}

/**
 * Axis label for a tick: the text depends on what boundary the bar starts.
 * Year weights -> '2026', month weights -> 'Dec', day weights -> '10', otherwise 'HH:MM'.
 */
export function formatTimeTick(time: number, weight: number, utc: boolean): string {
  const d = scratchA;
  d.setTime(time);
  if (weight >= TIME_WEIGHT.year) return String(utc ? d.getUTCFullYear() : d.getFullYear());
  if (weight >= TIME_WEIGHT.month) return MONTHS[utc ? d.getUTCMonth() : d.getMonth()];
  if (weight >= TIME_WEIGHT.day) return String(utc ? d.getUTCDate() : d.getDate());
  return `${pad2(utc ? d.getUTCHours() : d.getHours())}:${pad2(utc ? d.getUTCMinutes() : d.getMinutes())}`;
}

/** True for labels that deserve emphasis on the axis (month and year boundaries). */
export function isMajorTimeWeight(weight: number): boolean {
  return weight >= TIME_WEIGHT.month;
}

const seenLevels = new Uint8Array(64);
/** Bars in the scanned window that start unit k or a larger one (parallel to UNIT_FLOORS). */
const unitStarts = new Int32Array(UNIT_FLOORS.length);

/**
 * Choose which bars in [from, to] (inclusive indices into `weights`) get a time-axis label.
 * Bars are considered from the heaviest weight level down; a bar is accepted if it is at least
 * `minSpacingPx` away from every bar already accepted, where consecutive bars are `barSpacing`
 * px apart. Returns ascending indices. O(levels x range), no allocation proportional to the
 * total bar count.
 *
 * A calendar unit is only labelled while the unit above it is itself wide enough to be labelled:
 * days need months that average at least `minSpacingPx`, months need such years, and so on.
 * Without this, a stray hole in a zoomed-out axis (typically the stretch after the last year
 * label at the end of the data) would be filled with a label that means nothing there, such as a
 * bare day number "8" after "2026". A window with no boundary of the larger unit at all (a view
 * inside one day, one month, ...) always qualifies.
 */
export function selectTimeTicks(
  weights: ArrayLike<number>,
  from: number,
  to: number,
  barSpacing: number,
  minSpacingPx = 70,
): number[] {
  const accepted: number[] = [];
  from = Math.max(0, from);
  to = Math.min(weights.length - 1, to);
  if (to < from || !(barSpacing > 0)) return accepted;
  const gap = minSpacingPx / barSpacing; // minimum distance in bars
  const capacity = Math.floor((to - from) / gap) + 1;

  seenLevels.fill(0);
  unitStarts.fill(0);
  for (let i = from; i <= to; i++) {
    const weight = weights[i];
    seenLevels[weight & 63] = 1;
    for (let k = 1; k < UNIT_FLOORS.length && weight >= UNIT_FLOORS[k]; k++) unitStarts[k]++;
  }
  const windowPx = (to - from + 1) * barSpacing;

  for (let level = 63; level >= 0 && accepted.length < capacity; level--) {
    if (!seenLevels[level]) continue;
    // The unit above this level's unit: skip the level when that unit is too narrow on average.
    let parent = 1;
    while (parent < UNIT_FLOORS.length && level >= UNIT_FLOORS[parent]) parent++;
    if (parent < UNIT_FLOORS.length && unitStarts[parent] > 0 && windowPx / unitStarts[parent] < minSpacingPx) continue;
    for (let i = from; i <= to; i++) {
      if (weights[i] !== level) continue;
      // Binary search for the insertion point among the accepted (sorted) indices.
      let lo = 0;
      let hi = accepted.length;
      while (lo < hi) {
        const mid = (lo + hi) >>> 1;
        if (accepted[mid] < i) lo = mid + 1;
        else hi = mid;
      }
      if (lo > 0 && i - accepted[lo - 1] < gap) {
        // Too close to the mark on the left: nothing fits until `gap` bars after it.
        i = Math.max(i, Math.ceil(accepted[lo - 1] + gap) - 1);
        continue;
      }
      if (lo < accepted.length && accepted[lo] - i < gap) {
        // Nothing before the blocking mark can fit either; jump past it.
        i = Math.max(i, Math.ceil(accepted[lo] + gap) - 1);
        continue;
      }
      accepted.splice(lo, 0, i);
    }
  }
  return accepted;
}

/**
 * Where to start scanning for time ticks so the selection does not change as bars scroll in at
 * the left edge: walks left from `first` (at most `maxBack` bars) to the nearest bar at least as
 * heavy as the heaviest bar in [first, last]. Such a bar anchors the greedy selection of every
 * lighter level, which keeps labels stable while panning.
 */
export function tickScanStart(weights: ArrayLike<number>, first: number, last: number, maxBack: number): number {
  first = Math.max(0, first);
  last = Math.min(weights.length - 1, last);
  if (last < first) return first;
  let heaviest = 0;
  for (let i = first; i <= last; i++) if (weights[i] > heaviest) heaviest = weights[i];
  const stop = Math.max(0, first - Math.max(0, maxBack));
  for (let i = first; i >= stop; i--) {
    if (weights[i] >= heaviest) return i;
  }
  return stop;
}
