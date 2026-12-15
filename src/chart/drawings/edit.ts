/**
 * Pure data-space edits on drawings: creating, moving, reshaping, nudging and validating them.
 * Every function returns new objects and never mutates its inputs, which is what lets the layer
 * keep the identity of untouched drawings.
 */
import { uid } from '../../lib/id';
import type { CoordSpace, Drawing, DrawingPoint, DrawingStyle, DrawingType } from './types';
import { DRAWING_TOOL_META, MAX_DRAWING_TEXT, isDrawingShown, maxPoints } from './types';

/** Horizontal arrow-key step in px when the host does not supply `CoordSpace.barStep`. */
export const FALLBACK_NUDGE_PX = 8;

const MIN_LINE_WIDTH = 1;
const MAX_LINE_WIDTH = 4;

/** Clamps a stroke width to the supported 1..4 px range (non-finite input becomes 1). */
export function clampLineWidth(lineWidth: number): number {
  if (!Number.isFinite(lineWidth)) return MIN_LINE_WIDTH;
  return Math.min(MAX_LINE_WIDTH, Math.max(MIN_LINE_WIDTH, lineWidth));
}

/**
 * Number of decimals needed to write multiples of `tick` exactly (0.01 -> 2, 0.25 -> 2, 5 -> 0).
 * Capped at 10; a non-finite or non-positive tick yields 2.
 */
export function tickDecimals(tick: number): number {
  if (!Number.isFinite(tick) || tick <= 0) return 2;
  let decimals = 0;
  let scaled = tick;
  while (decimals < 10 && Math.abs(scaled - Math.round(scaled)) > 1e-9 * Math.max(1, scaled)) {
    decimals += 1;
    scaled = tick * 10 ** decimals;
  }
  return decimals;
}

/**
 * Rounds a price to the nearest multiple of `tick`, free of binary float noise. Returns the price
 * unchanged when the tick is not a positive finite number.
 */
export function roundToTick(price: number, tick: number): number {
  if (!Number.isFinite(tick) || tick <= 0 || !Number.isFinite(price)) return price;
  return Number((Math.round(price / tick) * tick).toFixed(tickDecimals(tick)));
}

/** Removes binary float noise from a sum such as `price + ticks * minTick`. */
function tidy(value: number): number {
  return Number.isFinite(value) ? Number(value.toPrecision(12)) : value;
}

/**
 * Builds a new drawing with a fresh id (`drw_…`). Points are copied (never aliased) and cut to the
 * number the tool uses; the line width is clamped to 1..4. The caller is responsible for passing
 * enough points — see `isDegenerate` for validating a two-point shape first.
 */
export function createDrawing(type: DrawingType, points: readonly DrawingPoint[], style: DrawingStyle): Drawing {
  const drawing: Drawing = {
    id: uid('drw'),
    type,
    points: points.slice(0, maxPoints(type)).map((p) => ({ time: p.time, price: p.price })),
    color: style.color,
    lineWidth: clampLineWidth(style.lineWidth),
    lineStyle: style.lineStyle,
  };
  const text = DRAWING_TOOL_META[type].text;
  if (text !== undefined) drawing.text = text.slice(0, MAX_DRAWING_TEXT);
  return drawing;
}

/** Tools that need two different times: a range of bars, or a width on the time axis. */
const TIME_RANGE_TOOLS: ReadonlySet<DrawingType> = new Set<DrawingType>(['barsPattern', 'fixedRangeVolumeProfile', 'zoomArea', 'gannSquareFixed']);

/** True when both lists hold the same times and prices in the same order. */
export function pointsEqual(a: readonly DrawingPoint[], b: readonly DrawingPoint[]): boolean {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) {
    if (a[i].time !== b[i].time || a[i].price !== b[i].price) return false;
  }
  return true;
}

/**
 * True when the points cannot form a meaningful drawing of this type, so it must not be created:
 * too few points; a trendline / ray / rect whose two points coincide; a fib whose two prices or
 * two times are equal (its levels would collapse onto one row, or have no length); a tool that spans a range of bars (bars
 * pattern, fixed range volume profile, zoom) whose two times are equal. One-point tools are never
 * degenerate.
 */
export function isDegenerate(type: DrawingType, points: readonly DrawingPoint[]): boolean {
  const meta = DRAWING_TOOL_META[type];
  const count = meta.freehand || meta.open ? Math.max(2, meta.points) : meta.points;
  if (points.length < count) return true;
  if (count === 1) return false;
  const [a, b] = points;
  if (type === 'fib') return a.price === b.price || a.time === b.time;
  if (TIME_RANGE_TOOLS.has(type)) return a.time === b.time;
  if (count === 2 || meta.freehand) return points.every((p) => p.time === a.time && p.price === a.price);
  // Several points: no two in a row may coincide.
  for (let i = 1; i < points.length; i++) {
    if (points[i].time === points[i - 1].time && points[i].price === points[i - 1].price) return true;
  }
  return b === undefined;
}

/**
 * Applies the Shift constraint for trendlines and rays: when `active`, the point keeps its time
 * but takes the price of `anchor` (the other end), making the line horizontal. Other types and
 * `active === false` return the point unchanged.
 */
export function constrainHorizontal(type: DrawingType, anchor: DrawingPoint, point: DrawingPoint, active: boolean): DrawingPoint {
  if (!active || (type !== 'trendline' && type !== 'ray')) return point;
  return { time: point.time, price: anchor.price };
}

/**
 * Normalises a single anchor for its tool: hline / hray prices are rounded to `minTick`; everything else
 * passes through as a fresh object.
 */
export function normalizePoint(type: DrawingType, point: DrawingPoint, minTick: number): DrawingPoint {
  return { time: point.time, price: type === 'hline' || type === 'hray' ? roundToTick(point.price, minTick) : point.price };
}

/**
 * Moves every point by the same time (ms) and price delta and returns a new drawing. Times are
 * rounded to whole ms; an hline's price is re-rounded to `minTick`.
 */
export function translateDrawing(drawing: Drawing, dTime: number, dPrice: number, minTick: number): Drawing {
  const points = drawing.points.map((p) =>
    normalizePoint(drawing.type, { time: Math.round(p.time + dTime), price: p.price + dPrice }, minTick),
  );
  return { ...drawing, points };
}

/** Options for `moveHandle`. */
export interface MoveHandleOptions {
  /** Smallest price increment; hline prices are rounded to it. */
  minTick: number;
  /** Shift held: keep a trendline / ray endpoint at the other endpoint's price. */
  horizontal?: boolean;
}

/**
 * Moves one handle (indexed as in `handlePositions`) to the data point `to` and returns a new
 * drawing:
 *  - trendline / ray / fib: handle i replaces point i (with the optional horizontal constraint for
 *    trendline / ray);
 *  - hline: only the price changes (rounded to minTick); vline: only the time changes;
 *  - hray: the single anchor moves (hray price rounded to minTick);
 *  - rect: handles 0 and 2 replace points 1 and 2; handles 1 and 3 are the mixed corners and move
 *    one coordinate of each point, so the opposite corner stays fixed.
 * An out-of-range handle index returns the drawing unchanged (same object).
 */
export function moveHandle(drawing: Drawing, handle: number, to: DrawingPoint, options: MoveHandleOptions): Drawing {
  const points = drawing.points.map((p) => ({ time: p.time, price: p.price }));
  switch (drawing.type) {
    case 'hline':
      if (handle !== 0 || points.length < 1) return drawing;
      points[0].price = roundToTick(to.price, options.minTick);
      break;
    case 'vline':
      if (handle !== 0 || points.length < 1) return drawing;
      points[0].time = to.time;
      break;
    case 'hray':
      if (handle !== 0 || points.length < 1) return drawing;
      points[0] = normalizePoint(drawing.type, to, options.minTick);
      break;
    case 'rect':
      if (points.length < 2 || handle < 0 || handle > 3) return drawing;
      if (handle === 0) points[0] = { time: to.time, price: to.price };
      else if (handle === 1) {
        points[1].time = to.time;
        points[0].price = to.price;
      } else if (handle === 2) points[1] = { time: to.time, price: to.price };
      else {
        points[0].time = to.time;
        points[1].price = to.price;
      }
      break;
    case 'trendline':
    case 'ray':
    case 'fib': {
      if (points.length < 2 || (handle !== 0 && handle !== 1)) return drawing;
      const other = points[handle === 0 ? 1 : 0];
      points[handle] = constrainHorizontal(drawing.type, other, { time: to.time, price: to.price }, options.horizontal === true);
      break;
    }
    default:
      // Catalogue tools: handle i is point i.
      if (handle < 0 || handle >= points.length) return drawing;
      points[handle] = { time: to.time, price: to.price };
  }
  return { ...drawing, points };
}

/**
 * Pixel distance between two adjacent bars. With `coords.barStep` it is measured through the
 * transforms at several columns across the plot and the widest result wins, which ignores session
 * gaps (where a nominal bar of time covers only a sliver of a slot). Without `barStep` (or when
 * nothing sensible can be measured) it falls back to FALLBACK_NUDGE_PX.
 */
export function barPixelWidth(coords: CoordSpace): number {
  const step = coords.barStep;
  if (step === undefined || !Number.isFinite(step) || step <= 0) return FALLBACK_NUDGE_PX;
  const samples = 24;
  let widest = 0;
  for (let i = 0; i <= samples; i++) {
    const x = (coords.width * i) / samples;
    const w = coords.timeToX(coords.xToTime(x) + step) - x;
    if (Number.isFinite(w) && w > widest) widest = w;
  }
  return widest > 0 ? widest : FALLBACK_NUDGE_PX;
}

/**
 * Keyboard nudge: shifts every point by `bars` bar slots horizontally (positive = newer) and
 * `ticks` price ticks vertically (positive = higher). The horizontal move is done in pixel space
 * (one bar slot = `barPixelWidth`) and converted back to time, so it steps cleanly across session
 * gaps. Axes that cannot affect the drawing are ignored (time for an hline, price for a vline).
 * Returns the SAME object when nothing changes.
 */
export function nudgeDrawing(drawing: Drawing, coords: CoordSpace, bars: number, ticks: number): Drawing {
  const moveTime = bars !== 0 && drawing.type !== 'hline';
  const movePrice = ticks !== 0 && drawing.type !== 'vline' && Number.isFinite(coords.minTick) && coords.minTick > 0;
  if (!moveTime && !movePrice) return drawing;
  const dx = moveTime ? bars * barPixelWidth(coords) : 0;
  const points = drawing.points.map((p) => {
    let time = p.time;
    if (moveTime) {
      const moved = coords.xToTime(coords.timeToX(p.time) + dx);
      if (Number.isFinite(moved)) time = Math.round(moved);
    }
    const price = movePrice ? tidy(p.price + ticks * coords.minTick) : p.price;
    return normalizePoint(drawing.type, { time, price }, coords.minTick);
  });
  if (pointsEqual(points, drawing.points)) return drawing;
  return { ...drawing, points };
}

/** How far a copy is moved from its original so it can be told apart, as a share of its prices. */
export const COPY_PRICE_OFFSET = 0.005;

/**
 * A copy of `drawing` under a new id, moved up by half a percent so that it does not hide its
 * original (a copied horizontal level would otherwise lie exactly on the first). It is not
 * locked or hidden, and keeps every other property.
 */
export function copyDrawing(drawing: Drawing): Drawing {
  const copy: Drawing = {
    ...drawing,
    id: uid('drw'),
    points: drawing.points.map((point) => ({ time: point.time, price: point.price + Math.abs(point.price) * COPY_PRICE_OFFSET })),
  };
  delete copy.locked;
  delete copy.hidden;
  return copy;
}

/**
 * The list the store keeps after the chart reported `edited`, the list of the drawings it was
 * given. The chart is only given the drawings shown on `interval`, so the ones left out are put
 * back where they were: after the drawing that came before them.
 */
export function withHiddenDrawings(stored: readonly Drawing[], edited: readonly Drawing[], interval: string): Drawing[] {
  const out = [...edited];
  stored.forEach((drawing, index) => {
    if (isDrawingShown(drawing, interval)) return;
    let at = 0;
    for (let before = index - 1; before >= 0; before -= 1) {
      const found = out.findIndex((entry) => entry.id === stored[before].id);
      if (found !== -1) {
        at = found + 1;
        break;
      }
    }
    out.splice(at, 0, drawing);
  });
  return out;
}

/** Where a drawing goes in the stacking order, which is the order of the list: the last is on top. */
export type StackMove = 'front' | 'back' | 'forward' | 'backward';

/**
 * The list with the drawing `id` moved in the stacking order. 'forward' and 'backward' pass the
 * next drawing that is shown on `interval` (one that is not shown cannot be in the way). Returns
 * null when there is nothing to move: the drawing is missing, or already as far as it can go.
 */
export function moveInStack(drawings: readonly Drawing[], id: string, move: StackMove, interval: string): Drawing[] | null {
  const from = drawings.findIndex((drawing) => drawing.id === id);
  if (from === -1) return null;
  const shown = (index: number): boolean => index === from || isDrawingShown(drawings[index], interval);
  let to = from;
  if (move === 'front') to = drawings.length - 1;
  else if (move === 'back') to = 0;
  else {
    const step = move === 'forward' ? 1 : -1;
    for (let index = from + step; index >= 0 && index < drawings.length; index += step) {
      if (shown(index)) {
        to = index;
        break;
      }
    }
  }
  if (to === from) return null;
  const next = [...drawings];
  const [moved] = next.splice(from, 1);
  next.splice(to, 0, moved);
  return next;
}

/** Whether `moveInStack` would move the drawing. */
export function canMoveInStack(drawings: readonly Drawing[], id: string, move: StackMove, interval: string): boolean {
  return moveInStack(drawings, id, move, interval) !== null;
}
