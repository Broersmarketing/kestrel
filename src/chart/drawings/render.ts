/**
 * Canvas painting for drawings. Every function wraps its work in save()/restore(), so the
 * caller's context state is never left modified, and silently skips drawings that are malformed
 * or entirely off-screen.
 */
import { clampLineWidth } from './edit';
import type { DrawingShape, PixelRect, Pt } from './geometry';
import { HANDLE_RADIUS, drawingShape, isShapeVisible, shapeBounds } from './geometry';
import type { Prim } from './prims';
import { canvasMeasure, paintPrims, primsBounds } from './prims';
import { buildPrims } from './tools';
import type { CoordSpace, Drawing, DrawingLayerTheme, DrawingType, LineStyle } from './types';
import { isLevelType, takesLabel } from './types';

/** Formats a price for a label painted on the canvas. */
export type PriceFormatter = (price: number) => string;

/** Interaction state that changes how a drawing is painted. */
export interface DrawingPaintState {
  /** Slightly thicker stroke. Handles are painted separately with `renderHandles`. */
  selected?: boolean;
  /** Soft halo behind the stroke. Ignored while selected. */
  hovered?: boolean;
  /** Asks for a repaint once a picture that was still loading is ready (image tool). */
  invalidate?: () => void;
}

/** Opacity of a rectangle's fill relative to its stroke colour. */
export const RECT_FILL_ALPHA = 0.12;

const HOVER_HALO_ALPHA = 0.22;
const HOVER_HALO_EXTRA_WIDTH = 4;
/** Gap between the right end of a fib's levels and their labels, and between a level and the top of its label. */
const FIB_LABEL_GAP_X = 8;
const FIB_LABEL_GAP_Y = 4;
const LABEL_BACKGROUND_ALPHA = 0.82;
const LABEL_PAD_X = 4;
const LABEL_EDGE_GAP = 6;
const DEFAULT_LABEL_FONT_PX = 11;
/**
 * How far past its points the label of a catalogue drawing follows the drawing's shape, so the
 * tines of a pitchfork, which run to the edge of the plot, do not take its label with them.
 */
const LABEL_REACH = 48;

/**
 * The tools whose label runs along the line through their first two points, as on a trend line.
 * The levels have labels of their own; every other drawing has its label above its shape.
 */
const LABEL_ALONG_LINE: ReadonlySet<DrawingType> = new Set<DrawingType>(['trendline', 'ray', 'extendedLine', 'infoLine', 'trendAngle', 'arrow', 'arrowMarker']);

/**
 * Canvas dash pattern for a line style, scaled by the stroke width so thick lines keep their
 * rhythm: solid -> [], dashed -> [6w, 4w], dotted -> [1.5w, 3w].
 */
export function dashPattern(style: LineStyle, lineWidth: number): number[] {
  const w = clampLineWidth(lineWidth);
  if (style === 'dashed') return [6 * w, 4 * w];
  if (style === 'dotted') return [1.5 * w, 3 * w];
  return [];
}

/**
 * Snaps a coordinate so an axis-aligned stroke of `lineWidth` covers whole pixels: odd widths sit
 * on a half pixel (x.5), even widths on a pixel boundary.
 */
export function crisp(value: number, lineWidth: number): number {
  const w = Math.max(1, Math.round(lineWidth));
  return w % 2 === 1 ? Math.floor(value) + 0.5 : Math.round(value);
}

/** Text of one fib level label: its ratio as a percentage with two decimals, e.g. "50.00%". */
export function fibLabel(ratio: number): string {
  return `${(ratio * 100).toFixed(2)}%`;
}

function fontPx(font: string): number {
  const match = /(\d+(?:\.\d+)?)px/.exec(font);
  const size = match ? Number(match[1]) : NaN;
  return Number.isFinite(size) && size > 0 ? size : DEFAULT_LABEL_FONT_PX;
}

/** Height of a label's background chip. */
function labelHeight(theme: DrawingLayerTheme): number {
  return fontPx(theme.font) + 4;
}

/** Distance from a line of `lineWidth` to the middle of a label beside it. */
function labelOffset(theme: DrawingLayerTheme, lineWidth: number): number {
  return labelHeight(theme) / 2 + lineWidth / 2 + 2;
}

/** Paints a text label vertically centred on `y` over a translucent background chip. */
function drawLabel(
  ctx: CanvasRenderingContext2D,
  text: string,
  x: number,
  y: number,
  align: 'left' | 'center' | 'right',
  theme: DrawingLayerTheme,
  color: string = theme.text,
): void {
  ctx.save();
  ctx.font = theme.font;
  ctx.textBaseline = 'middle';
  ctx.textAlign = align;
  ctx.setLineDash([]);
  const measured = ctx.measureText(text);
  const textWidth = measured && Number.isFinite(measured.width) ? measured.width : text.length * 6;
  const height = fontPx(theme.font) + 4;
  const left = align === 'left' ? x - LABEL_PAD_X : align === 'center' ? x - textWidth / 2 - LABEL_PAD_X : x - textWidth - LABEL_PAD_X;
  ctx.globalAlpha = LABEL_BACKGROUND_ALPHA;
  ctx.fillStyle = theme.background;
  ctx.fillRect(Math.round(left), Math.round(y - height / 2), Math.ceil(textWidth + LABEL_PAD_X * 2), height);
  ctx.globalAlpha = 1;
  ctx.fillStyle = color;
  ctx.fillText(text, x, y);
  ctx.restore();
}

/** Paints plain text, without a background, with its top-left corner (or top-centre, top-right) at (x, y). */
function drawText(ctx: CanvasRenderingContext2D, text: string, x: number, y: number, color: string, theme: DrawingLayerTheme): void {
  ctx.save();
  ctx.font = theme.font;
  ctx.textBaseline = 'top';
  ctx.textAlign = 'left';
  ctx.globalAlpha = 1;
  ctx.fillStyle = color;
  ctx.fillText(text, x, y);
  ctx.restore();
}

/** Strokes the path produced by `trace`, with an optional soft halo underneath for hover. */
function strokePath(ctx: CanvasRenderingContext2D, trace: () => void, lineWidth: number, halo: boolean): void {
  if (halo) {
    ctx.save();
    ctx.globalAlpha = HOVER_HALO_ALPHA;
    ctx.lineWidth = lineWidth + HOVER_HALO_EXTRA_WIDTH;
    ctx.lineCap = 'round';
    ctx.setLineDash([]);
    ctx.beginPath();
    trace();
    ctx.stroke();
    ctx.restore();
  }
  ctx.beginPath();
  trace();
  ctx.stroke();
}

/** Traces a→b, pixel-aligning it when it is exactly horizontal or vertical. */
function traceLine(ctx: CanvasRenderingContext2D, a: Pt, b: Pt, lineWidth: number): void {
  if (a.y === b.y) {
    const y = crisp(a.y, lineWidth);
    ctx.moveTo(a.x, y);
    ctx.lineTo(b.x, y);
  } else if (a.x === b.x) {
    const x = crisp(a.x, lineWidth);
    ctx.moveTo(x, a.y);
    ctx.lineTo(x, b.y);
  } else {
    ctx.moveTo(a.x, a.y);
    ctx.lineTo(b.x, b.y);
  }
}

/** Whether a level's own text sits at the right end of its line, where its price label would be. */
function textAtRightEnd(drawing: Drawing): boolean {
  return drawing.text !== undefined && drawing.text !== '' && drawing.textAlign === 'right';
}

/**
 * Labels of a horizontal line: its price at the right end (unless the drawing leaves it off), above
 * the line or below it when it hugs the top edge or shares the right end with the line's text, and
 * the line's text above it, from `left` to `right` (where the line is on screen).
 */
function drawLevelLabels(
  ctx: CanvasRenderingContext2D,
  y: number,
  left: number,
  right: number,
  drawing: Drawing,
  theme: DrawingLayerTheme,
  formatPrice: PriceFormatter,
  lineWidth: number,
  showPrice: boolean,
): void {
  const offset = labelOffset(theme, lineWidth);
  const above = y - offset - labelHeight(theme) / 2 >= 0;
  if (showPrice) {
    const below = !above || textAtRightEnd(drawing);
    drawLabel(ctx, formatPrice(drawing.points[0].price), right - LABEL_EDGE_GAP, below ? y + offset : y - offset, 'right', theme);
  }
  const text = drawing.text;
  if (text === undefined || text === '') return;
  const align = drawing.textAlign ?? 'left';
  const x = align === 'left' ? left + LABEL_EDGE_GAP : align === 'right' ? right - LABEL_EDGE_GAP : (left + right) / 2;
  drawLabel(ctx, text, x, above ? y - offset : y + offset, align, theme, drawing.textColor ?? theme.text);
}

/**
 * The label of a line, above it and turned with it: at its left end, its middle or its right end.
 * It reads from left to right, and from the bottom up on a vertical line.
 */
function drawLineLabel(ctx: CanvasRenderingContext2D, a: Pt, b: Pt, text: string, drawing: Drawing, theme: DrawingLayerTheme, lineWidth: number): void {
  const [from, to] = a.x < b.x || (a.x === b.x && a.y >= b.y) ? [a, b] : [b, a];
  const length = Math.hypot(to.x - from.x, to.y - from.y);
  const align = drawing.textAlign ?? 'left';
  const along = align === 'left' ? LABEL_EDGE_GAP : align === 'right' ? length - LABEL_EDGE_GAP : length / 2;
  ctx.save();
  ctx.translate(from.x, from.y);
  ctx.rotate(Math.atan2(to.y - from.y, to.x - from.x));
  drawLabel(ctx, text, along, -labelOffset(theme, lineWidth), align, theme, drawing.textColor ?? theme.text);
  ctx.restore();
}

/**
 * The label of any other drawing, above `bounds` (or just inside them when they reach the top of
 * the plot): at their left edge, their middle or their right edge, as far as they are on screen.
 */
function drawShapeLabel(
  ctx: CanvasRenderingContext2D,
  bounds: PixelRect,
  plotWidth: number,
  text: string,
  drawing: Drawing,
  theme: DrawingLayerTheme,
  lineWidth: number,
): void {
  const left = Math.max(bounds.left, 0);
  const right = Math.min(bounds.right, plotWidth);
  if (!(left <= right) || !Number.isFinite(bounds.top)) return;
  const align = drawing.textAlign ?? 'left';
  const x = align === 'left' ? left + LABEL_EDGE_GAP : align === 'right' ? right - LABEL_EDGE_GAP : (left + right) / 2;
  const top = Math.max(bounds.top, 0);
  const offset = labelOffset(theme, lineWidth);
  const above = top - offset;
  const y = above - labelHeight(theme) / 2 >= 0 ? above : top + offset;
  drawLabel(ctx, text, x, y, align, theme, drawing.textColor ?? theme.text);
}

/** `point` in plot pixels, or null when it does not map to a finite one. */
function pixelOf(point: Drawing['points'][number] | undefined, coords: CoordSpace): Pt | null {
  if (!point) return null;
  const x = coords.timeToX(point.time);
  const y = coords.priceToY(point.price);
  return Number.isFinite(x) && Number.isFinite(y) ? { x, y } : null;
}

/**
 * Where the label of a catalogue drawing goes: around its primitives, but no further than
 * LABEL_REACH past its points.
 */
function catalogueLabelBounds(drawing: Drawing, prims: readonly Prim[], coords: CoordSpace, theme: DrawingLayerTheme): PixelRect | null {
  let left = Infinity;
  let top = Infinity;
  let right = -Infinity;
  for (const point of drawing.points) {
    const p = pixelOf(point, coords);
    if (!p) return null;
    left = Math.min(left, p.x);
    right = Math.max(right, p.x);
    top = Math.min(top, p.y);
  }
  const drawn = primsBounds(prims, theme);
  return {
    left: Math.min(left, Math.max(drawn.left, left - LABEL_REACH)),
    right: Math.max(right, Math.min(drawn.right, right + LABEL_REACH)),
    top: Math.min(top, Math.max(drawn.top, top - LABEL_REACH)),
    bottom: drawn.bottom,
  };
}

/** Paints the label of a drawing that is not a level (they paint their own), if it has one. */
function paintLabel(
  ctx: CanvasRenderingContext2D,
  drawing: Drawing,
  shape: DrawingShape,
  prims: readonly Prim[] | null,
  coords: CoordSpace,
  theme: DrawingLayerTheme,
  lineWidth: number,
): void {
  const text = drawing.text;
  if (text === undefined || text === '' || !takesLabel(drawing.type) || isLevelType(drawing.type)) return;
  if (LABEL_ALONG_LINE.has(drawing.type)) {
    const a = pixelOf(drawing.points[0], coords);
    const b = pixelOf(drawing.points[1], coords);
    if (a && b) drawLineLabel(ctx, a, b, text, drawing, theme, lineWidth);
    return;
  }
  const bounds = prims ? catalogueLabelBounds(drawing, prims, coords, theme) : shapeBounds(shape);
  if (bounds) drawShapeLabel(ctx, bounds, coords.width, text, drawing, theme, lineWidth);
}

function paintShape(
  ctx: CanvasRenderingContext2D,
  shape: DrawingShape,
  drawing: Drawing,
  coords: CoordSpace,
  theme: DrawingLayerTheme,
  formatPrice: PriceFormatter,
  lineWidth: number,
  halo: boolean,
): void {
  switch (shape.kind) {
    case 'segment':
      strokePath(ctx, () => traceLine(ctx, shape.a, shape.b, lineWidth), lineWidth, halo);
      return;
    case 'ray':
      strokePath(ctx, () => traceLine(ctx, shape.a, shape.end, lineWidth), lineWidth, halo);
      return;
    case 'hline': {
      const y = crisp(shape.y, lineWidth);
      strokePath(
        ctx,
        () => {
          ctx.moveTo(0, y);
          ctx.lineTo(shape.width, y);
        },
        lineWidth,
        halo,
      );
      drawLevelLabels(ctx, y, 0, shape.width, drawing, theme, formatPrice, lineWidth, drawing.hidePrice !== true);
      return;
    }
    case 'hray': {
      const y = crisp(shape.a.y, lineWidth);
      const end = Math.max(shape.width, shape.a.x);
      strokePath(
        ctx,
        () => {
          ctx.moveTo(shape.a.x, y);
          ctx.lineTo(end, y);
        },
        lineWidth,
        halo,
      );
      // The labels need room: a ray that starts at the right edge has none.
      if (shape.a.x < shape.width - LABEL_EDGE_GAP) {
        drawLevelLabels(ctx, y, Math.max(shape.a.x, 0), shape.width, drawing, theme, formatPrice, lineWidth, drawing.hidePrice !== true);
      }
      return;
    }
    case 'vline': {
      const x = crisp(shape.x, lineWidth);
      strokePath(
        ctx,
        () => {
          ctx.moveTo(x, 0);
          ctx.lineTo(x, shape.height);
        },
        lineWidth,
        halo,
      );
      return;
    }
    case 'rect': {
      const left = crisp(shape.rect.left, lineWidth);
      const right = crisp(shape.rect.right, lineWidth);
      const top = crisp(shape.rect.top, lineWidth);
      const bottom = crisp(shape.rect.bottom, lineWidth);
      ctx.save();
      ctx.globalAlpha = RECT_FILL_ALPHA;
      ctx.fillRect(left, top, right - left, bottom - top);
      ctx.restore();
      strokePath(ctx, () => ctx.rect(left, top, right - left, bottom - top), lineWidth, halo);
      return;
    }
    case 'fib': {
      // Level lines between the two points, each labelled with its ratio past their right end,
      // just under the line, in the drawing's colour.
      strokePath(
        ctx,
        () => {
          for (const level of shape.levels) {
            const y = crisp(level.y, lineWidth);
            ctx.moveTo(shape.left, y);
            ctx.lineTo(shape.right, y);
          }
        },
        lineWidth,
        halo,
      );
      const height = labelHeight(theme);
      for (const level of shape.levels) {
        if (level.y < -height || level.y > coords.height + height) continue;
        drawText(ctx, fibLabel(level.ratio), shape.right + FIB_LABEL_GAP_X, level.y + lineWidth / 2 + FIB_LABEL_GAP_Y, drawing.color, theme);
      }
      return;
    }
  }
}

/**
 * Paints one drawing (stroke, fill and labels, its own label included — not its handles) in plot coordinates.
 *
 * Does nothing when the drawing is malformed or entirely outside the plot. Selected drawings get a
 * stroke 1 px thicker; hovered (and not selected) drawings get a soft halo. The dash pattern
 * follows `lineStyle` scaled by the drawing's own width. Context state is restored even if a
 * formatter throws.
 */
export function renderDrawing(
  ctx: CanvasRenderingContext2D,
  drawing: Drawing,
  coords: CoordSpace,
  theme: DrawingLayerTheme,
  formatPrice: PriceFormatter,
  state: DrawingPaintState = {},
): void {
  const shape = drawingShape(drawing, coords);
  if (!shape || !isShapeVisible(shape, coords.width, coords.height)) return;
  const baseWidth = clampLineWidth(drawing.lineWidth);
  const lineWidth = baseWidth + (state.selected ? 1 : 0);
  ctx.save();
  try {
    ctx.strokeStyle = drawing.color;
    ctx.fillStyle = drawing.color;
    ctx.lineWidth = lineWidth;
    ctx.lineCap = 'butt';
    ctx.lineJoin = 'round';
    ctx.setLineDash(dashPattern(drawing.lineStyle, baseWidth));
    let prims: Prim[] | null = null;
    if (shape.kind === 'prims') {
      // Rebuilt with the real formatter and font so labels read and measure right.
      prims = buildPrims(drawing, coords, formatPrice, theme, canvasMeasure(ctx, theme)) ?? shape.prims;
      paintPrims(
        ctx,
        prims,
        {
          color: drawing.color,
          lineWidth,
          lineStyle: drawing.lineStyle,
          dash: (style) => dashPattern(style, baseWidth),
          halo: state.hovered === true && !state.selected,
          invalidate: state.invalidate,
        },
        theme,
      );
    } else {
      paintShape(ctx, shape, drawing, coords, theme, formatPrice, lineWidth, state.hovered === true && !state.selected);
    }
    paintLabel(ctx, drawing, shape, prims, coords, theme, baseWidth);
  } finally {
    ctx.restore();
  }
}

/**
 * Paints round selection handles (radius HANDLE_RADIUS, filled with the chart background and
 * outlined in the selection colour) at the given pixel positions. With `locked` the handles are
 * drawn as small solid dots instead, signalling that they cannot be dragged.
 */
export function renderHandles(ctx: CanvasRenderingContext2D, points: readonly Pt[], theme: DrawingLayerTheme, locked = false): void {
  if (points.length === 0) return;
  ctx.save();
  ctx.setLineDash([]);
  ctx.lineWidth = 1.5;
  ctx.strokeStyle = theme.selection;
  ctx.fillStyle = locked ? theme.selection : theme.background;
  for (const p of points) {
    if (!Number.isFinite(p.x) || !Number.isFinite(p.y)) continue;
    ctx.beginPath();
    ctx.arc(p.x, p.y, locked ? HANDLE_RADIUS - 2 : HANDLE_RADIUS, 0, Math.PI * 2);
    ctx.fill();
    if (!locked) ctx.stroke();
  }
  ctx.restore();
}
