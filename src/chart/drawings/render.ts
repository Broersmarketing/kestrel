/**
 * Canvas painting for drawings. Every function wraps its work in save()/restore(), so the
 * caller's context state is never left modified, and silently skips drawings that are malformed
 * or entirely off-screen.
 */
import { clampLineWidth } from './edit';
import type { DrawingShape, Pt } from './geometry';
import { HANDLE_RADIUS, drawingShape, isShapeVisible } from './geometry';
import { canvasMeasure, paintPrims } from './prims';
import { buildPrims } from './tools';
import type { CoordSpace, Drawing, DrawingLayerTheme, LineStyle } from './types';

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
const FIB_FILL_ALPHAS: readonly [number, number] = [0.05, 0.09];
const FIB_CONNECTOR_ALPHA = 0.55;
const LABEL_BACKGROUND_ALPHA = 0.82;
const LABEL_PAD_X = 4;
const LABEL_EDGE_GAP = 6;
const DEFAULT_LABEL_FONT_PX = 11;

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

/** Text of one fib level label: ratio, two spaces, formatted price — e.g. "0.618  123.45". */
export function fibLabel(ratio: number, price: number, formatPrice: PriceFormatter): string {
  return `${ratio}  ${formatPrice(price)}`;
}

function fontPx(font: string): number {
  const match = /(\d+(?:\.\d+)?)px/.exec(font);
  const size = match ? Number(match[1]) : NaN;
  return Number.isFinite(size) && size > 0 ? size : DEFAULT_LABEL_FONT_PX;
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
  const labelHeight = fontPx(theme.font) + 4;
  const offset = labelHeight / 2 + lineWidth / 2 + 2;
  const above = y - offset - labelHeight / 2 >= 0;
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
      // Keep far-off-screen anchors from producing enormous rectangles.
      const left = Math.max(shape.left, -LABEL_EDGE_GAP);
      const right = shape.right;
      ctx.save();
      for (let i = 0; i < shape.levels.length - 1; i++) {
        const y0 = shape.levels[i].y;
        const y1 = shape.levels[i + 1].y;
        ctx.globalAlpha = FIB_FILL_ALPHAS[i % 2];
        ctx.fillRect(left, Math.min(y0, y1), right - left, Math.abs(y1 - y0));
      }
      ctx.restore();

      ctx.save();
      ctx.globalAlpha = FIB_CONNECTOR_ALPHA;
      ctx.lineWidth = 1;
      ctx.setLineDash([3, 3]);
      ctx.beginPath();
      ctx.moveTo(shape.a.x, shape.a.y);
      ctx.lineTo(shape.b.x, shape.b.y);
      ctx.stroke();
      ctx.restore();

      strokePath(
        ctx,
        () => {
          for (const level of shape.levels) {
            const y = crisp(level.y, lineWidth);
            ctx.moveTo(left, y);
            ctx.lineTo(right, y);
          }
        },
        lineWidth,
        halo,
      );

      const labelX = Math.max(shape.left, 0) + LABEL_EDGE_GAP;
      const labelOffset = (fontPx(theme.font) + 4) / 2 + lineWidth / 2 + 1;
      for (const level of shape.levels) {
        if (level.y < -labelOffset || level.y > coords.height + labelOffset * 2) continue;
        drawLabel(ctx, fibLabel(level.ratio, level.price, formatPrice), labelX, level.y - labelOffset, 'left', theme);
      }
      return;
    }
  }
}

/**
 * Paints one drawing (stroke, fill and labels — not its handles) in plot coordinates.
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
    if (shape.kind === 'prims') {
      // Rebuilt with the real formatter and font so labels read and measure right.
      const prims = buildPrims(drawing, coords, formatPrice, theme, canvasMeasure(ctx, theme)) ?? shape.prims;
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
      return;
    }
    paintShape(ctx, shape, drawing, coords, theme, formatPrice, lineWidth, state.hovered === true && !state.selected);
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
