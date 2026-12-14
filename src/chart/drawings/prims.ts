/**
 * Drawing primitives: the small vocabulary (segments, paths, ellipses, text) that the catalogue
 * tools in tools.ts are built from, with the painting, hit testing and bounds they share. Pixel
 * coordinates are relative to the top-left of the price pane's plot area.
 */
import type { LineStyle } from './types';

/** A position in CSS pixels relative to the top-left of the price pane's plot area. */
export interface P {
  x: number;
  y: number;
}

/** Overrides of the drawing's own style for one primitive. */
export interface PrimStyle {
  /** CSS colour; default the drawing's colour. */
  color?: string;
  /** Fill opacity (0..1) for closed paths and ellipses; default no fill. */
  fill?: number;
  /** Draw the outline. Default true. */
  stroke?: boolean;
  /** Default the drawing's line style. */
  dash?: LineStyle;
  /** Absolute stroke width; default the drawing's. */
  width?: number;
  /** Stroke opacity (0..1). Default 1. */
  alpha?: number;
  /** Round caps and joins (brushes). */
  round?: boolean;
  /** Not hit-testable (decorations such as fills behind a pattern's legs). */
  ghost?: boolean;
}

export type TextBox = 'none' | 'chip' | 'bubble';

export type Prim =
  | { k: 'seg'; a: P; b: P; arrow?: 'start' | 'end' | 'both'; style?: PrimStyle }
  | { k: 'path'; pts: P[]; closed?: boolean; arrow?: 'end'; style?: PrimStyle }
  | {
      k: 'ellipse';
      c: P;
      rx: number;
      ry: number;
      /** Arc start and end angles in radians (canvas convention: clockwise from +x). Default full. */
      from?: number;
      to?: number;
      style?: PrimStyle;
    }
  | {
      k: 'text';
      at: P;
      /** `\n` separates lines. */
      text: string;
      align?: 'left' | 'center' | 'right';
      base?: 'top' | 'middle' | 'bottom';
      /** 'chip' = translucent background, 'bubble' = filled with the colour, text in contrast. */
      box?: TextBox;
      /** Font size in px; default the theme's label size. */
      size?: number;
      bold?: boolean;
      color?: string;
    };

/** Everything a primitive needs from the theme to be painted or measured. */
export interface PrimTheme {
  background: string;
  text: string;
  font: string;
}

const ARROW_LENGTH = 10;
const ARROW_HALF_WIDTH = 5;
const CHIP_ALPHA = 0.82;
const PAD_X = 5;
const PAD_Y = 3;
const LINE_GAP = 1.25;
const DEFAULT_FONT_PX = 11;

/* ------------------------------------------------------------------ helpers */

function fontPx(font: string): number {
  const match = /(\d+(?:\.\d+)?)px/.exec(font);
  const size = match ? Number(match[1]) : NaN;
  return Number.isFinite(size) && size > 0 ? size : DEFAULT_FONT_PX;
}

function fontFor(font: string, size: number | undefined, bold: boolean | undefined): string {
  let out = size ? font.replace(/(\d+(?:\.\d+)?)px/, `${size}px`) : font;
  if (bold && !/\bbold\b|\b[6-9]00\b/.test(out)) out = `600 ${out}`;
  return out;
}

/** Approximate text width when no canvas is at hand (hit testing). */
function estimateWidth(text: string, size: number): number {
  let width = 0;
  for (const ch of text) width += /\p{Extended_Pictographic}/u.test(ch) ? size * 1.2 : size * 0.6;
  return width;
}

/** The text box of a text primitive: its rectangle (including padding) and line metrics. */
export function textBox(
  prim: Extract<Prim, { k: 'text' }>,
  theme: PrimTheme,
  measure?: (line: string) => number,
): { left: number; top: number; width: number; height: number; lineHeight: number; lines: string[] } {
  const size = prim.size ?? fontPx(theme.font);
  const lines = prim.text.split('\n');
  const lineHeight = Math.round(size * LINE_GAP);
  const textWidth = Math.max(...lines.map((line) => (measure ? measure(line) : estimateWidth(line, size))));
  const padX = prim.box && prim.box !== 'none' ? PAD_X : 0;
  const padY = prim.box && prim.box !== 'none' ? PAD_Y : 0;
  const width = textWidth + padX * 2;
  const height = lineHeight * lines.length + padY * 2;
  const align = prim.align ?? 'left';
  const base = prim.base ?? 'middle';
  const left = align === 'left' ? prim.at.x : align === 'right' ? prim.at.x - width : prim.at.x - width / 2;
  const top = base === 'top' ? prim.at.y : base === 'bottom' ? prim.at.y - height : prim.at.y - height / 2;
  return { left, top, width, height, lineHeight, lines };
}

/** Points along an ellipse (or its arc), for hit testing and bounds. */
export function ellipsePoints(prim: Extract<Prim, { k: 'ellipse' }>, steps = 48): P[] {
  const from = prim.from ?? 0;
  const to = prim.to ?? Math.PI * 2;
  const out: P[] = [];
  for (let i = 0; i <= steps; i++) {
    const t = from + ((to - from) * i) / steps;
    out.push({ x: prim.c.x + prim.rx * Math.cos(t), y: prim.c.y + prim.ry * Math.sin(t) });
  }
  return out;
}

function distToSeg(p: P, a: P, b: P): number {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const len = dx * dx + dy * dy;
  if (len === 0) return Math.hypot(p.x - a.x, p.y - a.y);
  const t = Math.min(1, Math.max(0, ((p.x - a.x) * dx + (p.y - a.y) * dy) / len));
  return Math.hypot(p.x - (a.x + t * dx), p.y - (a.y + t * dy));
}

function distToPolyline(p: P, pts: readonly P[], closed: boolean): number {
  let best = Infinity;
  for (let i = 1; i < pts.length; i++) best = Math.min(best, distToSeg(p, pts[i - 1], pts[i]));
  if (closed && pts.length > 2) best = Math.min(best, distToSeg(p, pts[pts.length - 1], pts[0]));
  if (pts.length === 1) best = Math.hypot(p.x - pts[0].x, p.y - pts[0].y);
  return best;
}

function insidePolygon(p: P, pts: readonly P[]): boolean {
  let inside = false;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
    const a = pts[i];
    const b = pts[j];
    if (a.y > p.y !== b.y > p.y && p.x < ((b.x - a.x) * (p.y - a.y)) / (b.y - a.y) + a.x) inside = !inside;
  }
  return inside;
}

function finite(p: P): boolean {
  return Number.isFinite(p.x) && Number.isFinite(p.y);
}

/* -------------------------------------------------------------- hit testing */

/** True when (x, y) is within `tolerance` px of a primitive's visible parts. */
export function hitPrim(prim: Prim, p: P, tolerance: number, theme: PrimTheme): boolean {
  if (prim.k !== 'text' && prim.style?.ghost) return false;
  switch (prim.k) {
    case 'seg':
      return distToSeg(p, prim.a, prim.b) <= tolerance;
    case 'path':
      if (prim.closed && prim.style?.fill && insidePolygon(p, prim.pts)) return true;
      return distToPolyline(p, prim.pts, prim.closed === true) <= tolerance + (prim.style?.width ? prim.style.width / 2 : 0);
    case 'ellipse': {
      const pts = ellipsePoints(prim);
      const full = prim.from === undefined && prim.to === undefined;
      if (full && prim.style?.fill && insidePolygon(p, pts)) return true;
      return distToPolyline(p, pts, false) <= tolerance;
    }
    case 'text': {
      const box = textBox(prim, theme);
      return p.x >= box.left - 2 && p.x <= box.left + box.width + 2 && p.y >= box.top - 2 && p.y <= box.top + box.height + 2;
    }
  }
}

/** Bounding box of a list of primitives (text boxes estimated). */
export function primsBounds(prims: readonly Prim[], theme: PrimTheme): { left: number; top: number; right: number; bottom: number } {
  let left = Infinity;
  let top = Infinity;
  let right = -Infinity;
  let bottom = -Infinity;
  const add = (q: P): void => {
    if (!finite(q)) return;
    left = Math.min(left, q.x);
    right = Math.max(right, q.x);
    top = Math.min(top, q.y);
    bottom = Math.max(bottom, q.y);
  };
  for (const prim of prims) {
    if (prim.k === 'seg') {
      add(prim.a);
      add(prim.b);
    } else if (prim.k === 'path') prim.pts.forEach(add);
    else if (prim.k === 'ellipse') {
      add({ x: prim.c.x - prim.rx, y: prim.c.y - prim.ry });
      add({ x: prim.c.x + prim.rx, y: prim.c.y + prim.ry });
    } else {
      const box = textBox(prim, theme);
      add({ x: box.left, y: box.top });
      add({ x: box.left + box.width, y: box.top + box.height });
    }
  }
  return { left, top, right, bottom };
}

/* ----------------------------------------------------------------- painting */

/** What `paintPrims` needs to know about the drawing being painted. */
export interface PrimPaint {
  color: string;
  lineWidth: number;
  /** Dash pattern for a line style at the drawing's width. */
  dash: (style: LineStyle) => number[];
  lineStyle: LineStyle;
  /** Soft halo under strokes (hover). */
  halo: boolean;
}

function arrowHead(ctx: CanvasRenderingContext2D, from: P, tip: P, width: number): void {
  const angle = Math.atan2(tip.y - from.y, tip.x - from.x);
  const length = ARROW_LENGTH + width * 1.5;
  const half = ARROW_HALF_WIDTH + width;
  ctx.save();
  ctx.setLineDash([]);
  ctx.beginPath();
  ctx.moveTo(tip.x, tip.y);
  ctx.lineTo(tip.x - length * Math.cos(angle) + half * Math.sin(angle), tip.y - length * Math.sin(angle) - half * Math.cos(angle));
  ctx.lineTo(tip.x - length * Math.cos(angle) - half * Math.sin(angle), tip.y - length * Math.sin(angle) + half * Math.cos(angle));
  ctx.closePath();
  ctx.fill();
  ctx.restore();
}

/** Picks black or white text for a filled bubble of `color`. */
function contrastText(color: string): string {
  const hex = /^#([0-9a-f]{6})$/i.exec(color.trim());
  if (!hex) return '#ffffff';
  const n = parseInt(hex[1], 16);
  const lum = 0.2126 * ((n >> 16) & 255) + 0.7152 * ((n >> 8) & 255) + 0.0722 * (n & 255);
  return lum > 150 ? '#111111' : '#ffffff';
}

function paintText(ctx: CanvasRenderingContext2D, prim: Extract<Prim, { k: 'text' }>, paint: PrimPaint, theme: PrimTheme): void {
  ctx.save();
  ctx.setLineDash([]);
  ctx.font = fontFor(theme.font, prim.size, prim.bold);
  ctx.textBaseline = 'middle';
  ctx.textAlign = 'left';
  const box = textBox(prim, theme, (line) => {
    const width = ctx.measureText(line)?.width;
    return Number.isFinite(width) ? width : estimateWidth(line, prim.size ?? fontPx(theme.font));
  });
  const color = prim.color ?? paint.color;
  let textColor = color;
  if (prim.box === 'chip') {
    ctx.globalAlpha = CHIP_ALPHA;
    ctx.fillStyle = theme.background;
    ctx.fillRect(Math.round(box.left), Math.round(box.top), Math.ceil(box.width), Math.ceil(box.height));
    ctx.globalAlpha = 1;
    textColor = prim.color ?? theme.text;
  } else if (prim.box === 'bubble') {
    ctx.fillStyle = color;
    ctx.beginPath();
    const r = 4;
    const { left: x, top: y, width: w, height: h } = box;
    ctx.moveTo(x + r, y);
    ctx.arcTo(x + w, y, x + w, y + h, r);
    ctx.arcTo(x + w, y + h, x, y + h, r);
    ctx.arcTo(x, y + h, x, y, r);
    ctx.arcTo(x, y, x + w, y, r);
    ctx.closePath();
    ctx.fill();
    textColor = contrastText(color);
  }
  ctx.fillStyle = textColor;
  const padX = prim.box && prim.box !== 'none' ? PAD_X : 0;
  const padY = prim.box && prim.box !== 'none' ? PAD_Y : 0;
  box.lines.forEach((line, i) => {
    ctx.fillText(line, box.left + padX, box.top + padY + box.lineHeight * (i + 0.5));
  });
  ctx.restore();
}

function tracePrim(ctx: CanvasRenderingContext2D, prim: Exclude<Prim, { k: 'text' }>): void {
  if (prim.k === 'seg') {
    ctx.moveTo(prim.a.x, prim.a.y);
    ctx.lineTo(prim.b.x, prim.b.y);
  } else if (prim.k === 'path') {
    prim.pts.forEach((q, i) => (i === 0 ? ctx.moveTo(q.x, q.y) : ctx.lineTo(q.x, q.y)));
    if (prim.closed) ctx.closePath();
  } else {
    const from = prim.from ?? 0;
    const to = prim.to ?? Math.PI * 2;
    ctx.ellipse(prim.c.x, prim.c.y, Math.max(0, prim.rx), Math.max(0, prim.ry), 0, from, to);
  }
}

/**
 * Paints primitives in order. Fills come before their outline; text is painted last so labels
 * sit on top of lines. Context state is restored.
 */
export function paintPrims(ctx: CanvasRenderingContext2D, prims: readonly Prim[], paint: PrimPaint, theme: PrimTheme): void {
  const texts: Extract<Prim, { k: 'text' }>[] = [];
  for (const prim of prims) {
    if (prim.k === 'text') {
      texts.push(prim);
      continue;
    }
    const style = prim.style ?? {};
    const color = style.color ?? paint.color;
    const width = style.width ?? paint.lineWidth;
    ctx.save();
    ctx.strokeStyle = color;
    ctx.fillStyle = color;
    ctx.lineWidth = width;
    ctx.lineCap = style.round ? 'round' : 'butt';
    ctx.lineJoin = 'round';
    ctx.setLineDash(paint.dash(style.dash ?? paint.lineStyle));
    const closed = prim.k === 'ellipse' ? prim.from === undefined : prim.k === 'path' && prim.closed === true;
    if (style.fill && closed) {
      ctx.save();
      ctx.globalAlpha = style.fill;
      ctx.beginPath();
      tracePrim(ctx, prim);
      ctx.fill();
      ctx.restore();
    }
    if (style.stroke !== false) {
      if (paint.halo && !style.ghost) {
        ctx.save();
        ctx.globalAlpha = 0.22;
        ctx.lineWidth = width + 4;
        ctx.lineCap = 'round';
        ctx.setLineDash([]);
        ctx.beginPath();
        tracePrim(ctx, prim);
        ctx.stroke();
        ctx.restore();
      }
      ctx.globalAlpha = style.alpha ?? 1;
      ctx.beginPath();
      tracePrim(ctx, prim);
      ctx.stroke();
      ctx.globalAlpha = 1;
    }
    if (prim.k === 'seg' && prim.arrow) {
      if (prim.arrow !== 'start') arrowHead(ctx, prim.a, prim.b, width);
      if (prim.arrow !== 'end') arrowHead(ctx, prim.b, prim.a, width);
    } else if (prim.k === 'path' && prim.arrow && prim.pts.length >= 2) {
      arrowHead(ctx, prim.pts[prim.pts.length - 2], prim.pts[prim.pts.length - 1], width);
    }
    ctx.restore();
  }
  for (const text of texts) paintText(ctx, text, paint, theme);
}
