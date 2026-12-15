/**
 * Pure pixel-space geometry for drawings: distances, the on-screen shape of each drawing type,
 * handle positions, visibility and hit testing. Nothing in this file touches a canvas or keeps
 * state, so everything is directly unit-testable.
 */
import type { Prim, PrimTheme } from './prims';
import { hitPrim, primsBounds } from './prims';
import { buildPrims, customHandles, isCatalogueTool } from './tools';
import type { CoordSpace, Drawing, DrawingPoint, DrawingToolMeta } from './types';
import { DRAWING_TOOL_META, requiredPoints } from './types';

/** Theme used to size labels when no real one is at hand (hit testing, bounds). */
const MEASURE_THEME: PrimTheme = { background: '#000', text: '#fff', font: '11px sans-serif' };

/** A position in CSS pixels relative to the top-left of the price pane's plot area. */
export interface Pt {
  x: number;
  y: number;
}

/** Axis-aligned pixel rectangle with `left <= right` and `top <= bottom`. */
export interface PixelRect {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

/** Retracement ratios drawn by the fib tool, in ascending order. 0 is the end of the move, 1 its start. */
export const FIB_LEVELS: readonly number[] = [0, 0.236, 0.382, 0.5, 0.618, 0.786, 1];

/** Radius in CSS px of the round selection handles. */
export const HANDLE_RADIUS = 5;

/** How far from the plot edge the single handle of an hline / vline is kept so it stays reachable. */
const HANDLE_EDGE_INSET = 16;

/** Extra pixels around the plot area in which a drawing still counts as visible. */
const VISIBILITY_MARGIN = 8;

/** One fib level in data space. */
export interface FibLevelPrice {
  ratio: number;
  price: number;
}

/** One fib level resolved to a pixel row. */
export interface FibLevelLine extends FibLevelPrice {
  y: number;
}

/**
 * The on-screen form of a drawing.
 *  - `segment`: trend line between `a` and `b`.
 *  - `ray`: starts at `a`, passes through `b` and continues to `end` (where it leaves the plot).
 *  - `hline` / `vline`: full-width row `y` / full-height column `x`.
 *  - `hray`: row `a.y` from `a.x` to the right edge (`width`).
 *  - `rect`: normalised rectangle.
 *  - `fib`: anchors `a` (start of the move, ratio 1) and `b` (end of the move, ratio 0); level
 *    lines run from `left` to `right`.
 *  - `prims`: a catalogue tool (tools.ts), as primitives.
 */
export type DrawingShape =
  | { kind: 'segment'; a: Pt; b: Pt }
  | { kind: 'ray'; a: Pt; b: Pt; end: Pt }
  | { kind: 'hline'; y: number; width: number }
  | { kind: 'vline'; x: number; height: number }
  | { kind: 'hray'; a: Pt; width: number }
  | { kind: 'rect'; rect: PixelRect }
  | { kind: 'fib'; a: Pt; b: Pt; left: number; right: number; levels: FibLevelLine[] }
  | { kind: 'prims'; prims: Prim[] };

/** Result of a hit test: the line/zone itself, one of its handles (by index), or a miss. */
export type DrawingHit = 'body' | { handle: number } | null;

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

/** Euclidean distance between two points. */
export function distance(a: Pt, b: Pt): number {
  return Math.hypot(a.x - b.x, a.y - b.y);
}

/**
 * Shortest distance from `p` to the closed segment a–b. A zero-length segment behaves like the
 * single point `a`.
 */
export function distanceToSegment(p: Pt, a: Pt, b: Pt): number {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const lengthSq = dx * dx + dy * dy;
  if (lengthSq === 0) return distance(p, a);
  const t = clamp(((p.x - a.x) * dx + (p.y - a.y) * dy) / lengthSq, 0, 1);
  return Math.hypot(p.x - (a.x + t * dx), p.y - (a.y + t * dy));
}

/**
 * Shortest distance from `p` to the infinite ray that starts at `origin` and passes through
 * `through`. Points "behind" the origin measure to the origin itself. A zero-length direction
 * behaves like the single point `origin`.
 */
export function distanceToRay(p: Pt, origin: Pt, through: Pt): number {
  const dx = through.x - origin.x;
  const dy = through.y - origin.y;
  const lengthSq = dx * dx + dy * dy;
  if (lengthSq === 0) return distance(p, origin);
  const t = Math.max(0, ((p.x - origin.x) * dx + (p.y - origin.y) * dy) / lengthSq);
  return Math.hypot(p.x - (origin.x + t * dx), p.y - (origin.y + t * dy));
}

/** Normalised rectangle spanned by two opposite corners given in any order. */
export function rectFromCorners(a: Pt, b: Pt): PixelRect {
  return {
    left: Math.min(a.x, b.x),
    top: Math.min(a.y, b.y),
    right: Math.max(a.x, b.x),
    bottom: Math.max(a.y, b.y),
  };
}

/** True when `p` lies inside `rect` grown by `pad` px on every side (edges inclusive). */
export function pointInRect(p: Pt, rect: PixelRect, pad = 0): boolean {
  return p.x >= rect.left - pad && p.x <= rect.right + pad && p.y >= rect.top - pad && p.y <= rect.bottom + pad;
}

/** Shortest distance from `p` to the outline (the four edges) of `rect`; 0 on an edge, positive inside and outside. */
export function distanceToRectOutline(p: Pt, rect: PixelRect): number {
  const tl = { x: rect.left, y: rect.top };
  const tr = { x: rect.right, y: rect.top };
  const br = { x: rect.right, y: rect.bottom };
  const bl = { x: rect.left, y: rect.bottom };
  return Math.min(
    distanceToSegment(p, tl, tr),
    distanceToSegment(p, tr, br),
    distanceToSegment(p, br, bl),
    distanceToSegment(p, bl, tl),
  );
}

/**
 * Far end of a ray that starts at `origin` and passes through `through`: the point where it leaves
 * the plot box [0,width] x [0,height]. A ray heading right ends on the right edge and one heading
 * left on the left edge, unless it is steep enough to cross the top or bottom edge first (the plot
 * is clipped there, so the result looks identical while keeping coordinates small).
 *
 * The end is never closer to the origin than `through`, so the ray always covers both anchors even
 * when they lie outside the plot. A zero-length direction returns a copy of `through`.
 */
export function rayEnd(origin: Pt, through: Pt, width: number, height: number): Pt {
  const dx = through.x - origin.x;
  const dy = through.y - origin.y;
  if (dx === 0 && dy === 0) return { x: through.x, y: through.y };
  let t = Infinity;
  if (dx > 0) t = Math.min(t, (width - origin.x) / dx);
  else if (dx < 0) t = Math.min(t, -origin.x / dx);
  if (dy > 0) t = Math.min(t, (height - origin.y) / dy);
  else if (dy < 0) t = Math.min(t, -origin.y / dy);
  t = Math.max(t, 1);
  return { x: origin.x + dx * t, y: origin.y + dy * t };
}

/**
 * Prices of the retracement levels for a move from `startPrice` (first anchor) to `endPrice`
 * (second anchor). Ratio 0 sits at the end of the move and ratio 1 at its start, so 0.618 is the
 * price after giving back 61.8% of the move. Returned in FIB_LEVELS order.
 */
export function fibLevels(startPrice: number, endPrice: number): FibLevelPrice[] {
  return FIB_LEVELS.map((ratio) => ({ ratio, price: endPrice + (startPrice - endPrice) * ratio }));
}

function toPixel(point: DrawingPoint, coords: CoordSpace): Pt | null {
  const x = coords.timeToX(point.time);
  const y = coords.priceToY(point.price);
  return Number.isFinite(x) && Number.isFinite(y) ? { x, y } : null;
}

/**
 * Resolves a drawing to its pixel shape under the current transforms. Returns null when the
 * drawing is malformed (unknown type, too few points) or maps to non-finite coordinates, so
 * callers can simply skip it.
 */
export function drawingShape(drawing: Drawing, coords: CoordSpace): DrawingShape | null {
  const meta = DRAWING_TOOL_META[drawing.type] as DrawingToolMeta | undefined;
  if (!meta || !Array.isArray(drawing.points) || drawing.points.length < requiredPoints(drawing.type)) return null;
  if (isCatalogueTool(drawing.type)) {
    const prims = buildPrims(drawing, coords);
    return prims ? { kind: 'prims', prims } : null;
  }
  const a = toPixel(drawing.points[0], coords);
  if (!a) return null;
  if (drawing.type === 'hline') return { kind: 'hline', y: a.y, width: coords.width };
  if (drawing.type === 'vline') return { kind: 'vline', x: a.x, height: coords.height };
  if (drawing.type === 'hray') return { kind: 'hray', a, width: coords.width };
  const b = toPixel(drawing.points[1], coords);
  if (!b) return null;
  switch (drawing.type) {
    case 'trendline':
      return { kind: 'segment', a, b };
    case 'ray':
      return { kind: 'ray', a, b, end: rayEnd(a, b, coords.width, coords.height) };
    case 'rect':
      return { kind: 'rect', rect: rectFromCorners(a, b) };
    case 'fib': {
      const levels: FibLevelLine[] = [];
      for (const level of fibLevels(drawing.points[0].price, drawing.points[1].price)) {
        const y = coords.priceToY(level.price);
        if (!Number.isFinite(y)) return null;
        levels.push({ ...level, y });
      }
      const left = Math.min(a.x, b.x);
      const right = Math.max(coords.width, a.x, b.x);
      return { kind: 'fib', a, b, left, right, levels };
    }
    default:
      return null;
  }
}

/** Bounding box of a shape in pixels (zero-area for hline / vline). */
export function shapeBounds(shape: DrawingShape): PixelRect {
  switch (shape.kind) {
    case 'segment':
      return rectFromCorners(shape.a, shape.b);
    case 'ray':
      return rectFromCorners(shape.a, shape.end);
    case 'hline':
      return { left: 0, right: shape.width, top: shape.y, bottom: shape.y };
    case 'vline':
      return { left: shape.x, right: shape.x, top: 0, bottom: shape.height };
    case 'hray':
      return { left: shape.a.x, right: Math.max(shape.width, shape.a.x), top: shape.a.y, bottom: shape.a.y };
    case 'rect':
      return shape.rect;
    case 'fib': {
      let top = Math.min(shape.a.y, shape.b.y);
      let bottom = Math.max(shape.a.y, shape.b.y);
      for (const level of shape.levels) {
        top = Math.min(top, level.y);
        bottom = Math.max(bottom, level.y);
      }
      return { left: shape.left, right: shape.right, top, bottom };
    }
    case 'prims':
      return primsBounds(shape.prims, MEASURE_THEME);
  }
}

/**
 * False when the shape's bounding box lies entirely outside the plot area (plus a small margin so
 * thick strokes and labels near the edge are not cut off). Used to skip painting.
 */
export function isShapeVisible(shape: DrawingShape, width: number, height: number, margin = VISIBILITY_MARGIN): boolean {
  const box = shapeBounds(shape);
  return box.right >= -margin && box.left <= width + margin && box.bottom >= -margin && box.top <= height + margin;
}

function insetClamp(value: number, size: number): number {
  if (size <= HANDLE_EDGE_INSET * 2) return size / 2;
  return clamp(value, HANDLE_EDGE_INSET, size - HANDLE_EDGE_INSET);
}

/**
 * Pixel positions of a drawing's drag handles, indexed the way `hitTestDrawing` reports them:
 *  - trendline / ray / fib: [point 1, point 2]
 *  - hline: one handle on the line at the anchor's time, kept inside the plot horizontally
 *  - vline: one handle on the line at the anchor's price, kept inside the plot vertically
 *  - hray: one handle on the anchor
 *  - rect: four corners [point 1, (time 2, price 1), point 2, (time 1, price 2)]
 *  - catalogue tools: one handle per point (none for freehand strokes); the fixed Gann square
 *    keeps its second handle on the square's far corner
 * Returns an empty array for a drawing that cannot be resolved.
 */
export function handlePositions(drawing: Drawing, coords: CoordSpace): Pt[] {
  if (!drawingShape(drawing, coords)) return [];
  if (isCatalogueTool(drawing.type)) {
    if (DRAWING_TOOL_META[drawing.type].freehand) return [];
    const out: Pt[] = [];
    for (const point of drawing.points) {
      const p = toPixel(point, coords);
      if (!p) return [];
      out.push(p);
    }
    return customHandles(drawing.type, out) ?? out;
  }
  const a = toPixel(drawing.points[0], coords);
  if (!a) return [];
  if (drawing.type === 'hline') return [{ x: insetClamp(a.x, coords.width), y: a.y }];
  if (drawing.type === 'vline') return [{ x: a.x, y: insetClamp(a.y, coords.height) }];
  if (drawing.type === 'hray') return [a];
  const b = toPixel(drawing.points[1], coords);
  if (!b) return [];
  if (drawing.type === 'rect') {
    return [a, { x: b.x, y: a.y }, b, { x: a.x, y: b.y }];
  }
  return [a, b];
}

/** Distance within which a pointer grabs a handle: at least the visible handle plus a little slack. */
function handleReach(tolerance: number): number {
  return Math.max(tolerance, HANDLE_RADIUS) + 2;
}

function hitsBody(shape: DrawingShape, p: Pt, tolerance: number): boolean {
  switch (shape.kind) {
    case 'segment':
      return distanceToSegment(p, shape.a, shape.b) <= tolerance;
    case 'ray':
      return distanceToSegment(p, shape.a, shape.end) <= tolerance;
    case 'hline':
      return Math.abs(p.y - shape.y) <= tolerance;
    case 'vline':
      return Math.abs(p.x - shape.x) <= tolerance;
    case 'hray':
      return Math.abs(p.y - shape.a.y) <= tolerance && p.x >= shape.a.x - tolerance;
    case 'rect':
      return pointInRect(p, shape.rect, tolerance);
    case 'fib': {
      if (distanceToSegment(p, shape.a, shape.b) <= tolerance) return true;
      if (p.x < shape.left - tolerance || p.x > shape.right + tolerance) return false;
      return shape.levels.some((level) => Math.abs(p.y - level.y) <= tolerance);
    }
    case 'prims':
      return shape.prims.some((prim) => hitPrim(prim, p, tolerance, MEASURE_THEME));
  }
}

/**
 * Hit-tests one drawing at pixel (x, y).
 *
 * Handles win over the body and are reported by index (see `handlePositions`); they are grabbable
 * within `max(tolerance, HANDLE_RADIUS) + 2` px. The body is hit within `tolerance` px of:
 * the segment (trendline), the ray up to the plot edge, the full-width / full-height line
 * (hline / vline), the outline OR the filled interior (rect), any level line or the anchor
 * connector (fib). Returns null on a miss or for a drawing that cannot be resolved.
 */
export function hitTestDrawing(drawing: Drawing, coords: CoordSpace, x: number, y: number, tolerance: number): DrawingHit {
  const shape = drawingShape(drawing, coords);
  if (!shape) return null;
  const p = { x, y };
  const handles = handlePositions(drawing, coords);
  const reach = handleReach(tolerance);
  let best = -1;
  let bestDistance = Infinity;
  for (let i = 0; i < handles.length; i++) {
    const d = distance(p, handles[i]);
    if (d <= reach && d < bestDistance) {
      best = i;
      bestDistance = d;
    }
  }
  if (best >= 0) return { handle: best };
  return hitsBody(shape, p, tolerance) ? 'body' : null;
}
