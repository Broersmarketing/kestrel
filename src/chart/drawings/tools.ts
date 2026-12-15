/**
 * The catalogue tools: every drawing type except the seven original ones (trend line, ray,
 * horizontal level and ray, vertical line, rectangle, Fibonacci retracement), which keep their
 * own shapes in geometry.ts / render.ts.
 *
 * Each tool is a builder that turns the drawing's anchor points (in pixels) into primitives
 * (prims.ts). Hit testing, bounds and painting then work the same way for all of them.
 */
import { formatPrice } from '../../lib/format';
import { barPixelWidth } from './edit';
import { hasPicture, imageRatio } from './images';
import { parsePostLink } from './post';
import type { P, Prim, PrimStyle, PrimTheme, TextMeasure } from './prims';
import { estimateMeasure, themeFontPx } from './prims';
import { tableCells } from './table';
import type { CoordSpace, Drawing, DrawingBar, DrawingPoint, DrawingType } from './types';
import { DEFAULT_IMAGE_SIZE, DRAWING_TOOL_META, MAX_IMAGE_SIZE, MAX_PATTERN_BARS, MIN_IMAGE_SIZE } from './types';
import type { VolumeProfile } from './volumeProfile';
import { volumeProfile } from './volumeProfile';

/** Formats a price for a label. */
export type Fmt = (price: number) => string;

/** What a builder gets. */
export interface BuildEnv {
  coords: CoordSpace;
  drawing: Drawing;
  /** The anchor points in pixels, in the drawing's point order. */
  px: P[];
  fmt: Fmt;
  theme: PrimTheme;
  /** Width of a piece of text in px (a canvas when painting, an estimate otherwise). */
  measure: TextMeasure;
}

type Builder = (env: BuildEnv) => Prim[];

/** Profit / loss colours of the position tools. */
export const POSITION_UP = '#22ab94';
export const POSITION_DOWN = '#f23645';

const FILL = 0.1;
const FIB_EXT_LEVELS = [0, 0.382, 0.618, 1, 1.272, 1.618, 2, 2.618];
const FIB_RATIOS = [0, 0.236, 0.382, 0.5, 0.618, 0.786, 1];
const FIB_NUMBERS = [0, 1, 2, 3, 5, 8, 13, 21, 34, 55, 89, 144, 233, 377];
const FAN_LEVELS = [0.25, 0.382, 0.5, 0.618, 0.75];
const GANN_LEVELS = [0, 0.25, 0.382, 0.5, 0.618, 0.75, 1];
const GANN_FAN: readonly [string, number][] = [
  ['1x8', 1 / 8],
  ['1x4', 1 / 4],
  ['1x3', 1 / 3],
  ['1x2', 1 / 2],
  ['1x1', 1],
  ['2x1', 2],
  ['3x1', 3],
  ['4x1', 4],
  ['8x1', 8],
];
const PHI = (1 + Math.sqrt(5)) / 2;
/** Cap on repeated elements (cycle lines, arcs) so a tiny unit cannot flood the canvas. */
const MAX_REPEATS = 400;
/** Most sketch bars one ghost feed draws. */
const MAX_GHOST_BARS = 400;
/** Height divided by width of an image frame until its picture has loaded. */
const IMAGE_FRAME_RATIO = 0.62;

/* ------------------------------------------------------------------ vectors */

const add = (a: P, b: P): P => ({ x: a.x + b.x, y: a.y + b.y });
const sub = (a: P, b: P): P => ({ x: a.x - b.x, y: a.y - b.y });
const mul = (a: P, k: number): P => ({ x: a.x * k, y: a.y * k });
const mid = (a: P, b: P): P => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 });
const len = (a: P): number => Math.hypot(a.x, a.y);
const lerp = (a: P, b: P, t: number): P => ({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t });

/**
 * Far end of the ray from `origin` through `through`, where it leaves the plot (with a margin so
 * thick strokes reach the edge). Never closer than `through`.
 */
function rayTo(origin: P, through: P, w: number, h: number): P {
  const dx = through.x - origin.x;
  const dy = through.y - origin.y;
  if (dx === 0 && dy === 0) return { ...through };
  const m = 4;
  let t = Infinity;
  if (dx > 0) t = Math.min(t, (w + m - origin.x) / dx);
  else if (dx < 0) t = Math.min(t, (-m - origin.x) / dx);
  if (dy > 0) t = Math.min(t, (h + m - origin.y) / dy);
  else if (dy < 0) t = Math.min(t, (-m - origin.y) / dy);
  t = Math.max(t, 1);
  return { x: origin.x + dx * t, y: origin.y + dy * t };
}

function seg(a: P, b: P, style?: PrimStyle, arrow?: 'start' | 'end' | 'both'): Prim {
  return { k: 'seg', a, b, style, arrow };
}

function poly(pts: P[], closed = false, style?: PrimStyle): Prim {
  return { k: 'path', pts, closed, style };
}

function zone(pts: P[], color?: string, fill = FILL): Prim {
  return { k: 'path', pts, closed: true, style: { fill, stroke: false, ghost: true, color } };
}

function chip(at: P, text: string, align: 'left' | 'center' | 'right' = 'left', base: 'top' | 'middle' | 'bottom' = 'middle', color?: string): Prim {
  return { k: 'text', at, text, align, base, box: 'chip', color };
}

function bubble(at: P, text: string, align: 'left' | 'center' | 'right' = 'center', base: 'top' | 'middle' | 'bottom' = 'middle', color?: string): Prim {
  return { k: 'text', at, text, align, base, box: 'bubble', color };
}

function dot(at: P, r = 3): Prim {
  return { k: 'ellipse', c: at, rx: r, ry: r, style: { fill: 1, stroke: false } };
}

/** Corners of the axis-aligned rectangle between two opposite corners. */
function box(x0: number, y0: number, x1: number, y1: number): P[] {
  return [
    { x: x0, y: y0 },
    { x: x1, y: y0 },
    { x: x1, y: y1 },
    { x: x0, y: y1 },
  ];
}

function clampNumber(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

/** Samples f(t) for t in [0, 1]. */
function sample(f: (t: number) => P, steps = 48): P[] {
  const out: P[] = [];
  for (let i = 0; i <= steps; i++) out.push(f(i / steps));
  return out;
}

function quad(a: P, c: P, b: P): P[] {
  return sample((t) => ({
    x: (1 - t) * (1 - t) * a.x + 2 * (1 - t) * t * c.x + t * t * b.x,
    y: (1 - t) * (1 - t) * a.y + 2 * (1 - t) * t * c.y + t * t * b.y,
  }));
}

function cubic(a: P, c1: P, c2: P, b: P): P[] {
  return sample((t) => {
    const u = 1 - t;
    return {
      x: u * u * u * a.x + 3 * u * u * t * c1.x + 3 * u * t * t * c2.x + t * t * t * b.x,
      y: u * u * u * a.y + 3 * u * u * t * c1.y + 3 * u * t * t * c2.y + t * t * t * b.y,
    };
  });
}

/** Control point of a quadratic curve from a to b that passes through `through` halfway. */
function controlThrough(a: P, b: P, through: P): P {
  return sub(mul(through, 2), mid(a, b));
}

/* ----------------------------------------------------------------- numbers */

function signed(value: number, fmt: Fmt): string {
  return `${value >= 0 ? '+' : '−'}${fmt(Math.abs(value))}`;
}

function percent(from: number, to: number): string {
  if (from === 0 || !Number.isFinite(from)) return '—';
  const pct = ((to - from) / Math.abs(from)) * 100;
  return `${pct >= 0 ? '+' : '−'}${Math.abs(pct).toFixed(2)}%`;
}

/**
 * Bars from one time to another (negative backwards), or null when the bar length is unknown.
 * Real bars are counted where bars are loaded, so a weekend or a night between two sessions adds
 * nothing; only past the ends of what is loaded (the empty space after the newest bar) does the
 * count go by the nominal bar length.
 */
function bars(coords: CoordSpace, from: number, to: number): number | null {
  const step = coords.barStep;
  if (!step || !Number.isFinite(step) || step <= 0) return null;
  const lo = Math.min(from, to);
  const hi = Math.max(from, to);
  const inside = coords.bars?.(lo, hi);
  if (!coords.bars || !inside || inside.length === 0) return Math.round((to - from) / step);
  const first = inside[0].time;
  const last = inside[inside.length - 1].time;
  const before = coords.bars(Number.NEGATIVE_INFINITY, first - 1).length === 0 ? Math.max(0, Math.round((first - lo) / step)) : 0;
  const after = coords.bars(last + 1, Number.POSITIVE_INFINITY).length === 0 ? Math.max(0, Math.round((hi - last) / step)) : 0;
  return (to < from ? -1 : 1) * (inside.length - 1 + before + after);
}

/** "3d 4h", "45m" … for a time span in ms. */
export function formatSpan(ms: number): string {
  const abs = Math.abs(ms);
  const minutes = Math.round(abs / 60_000);
  const days = Math.floor(minutes / 1440);
  const hours = Math.floor((minutes % 1440) / 60);
  const mins = minutes % 60;
  const parts: string[] = [];
  if (days) parts.push(`${days}d`);
  if (hours) parts.push(`${hours}h`);
  if (mins && days === 0) parts.push(`${mins}m`);
  return parts.length ? parts.join(' ') : '0m';
}

function spanText(coords: CoordSpace, from: number, to: number): string {
  const count = bars(coords, from, to);
  const span = formatSpan(to - from);
  return count === null ? span : `${count} bars, ${span}`;
}

function ratio(num: number, den: number): string {
  return den === 0 ? '—' : (Math.abs(num) / Math.abs(den)).toFixed(3);
}

/** Label goes above a local high and below a local low (pixel y grows downwards). */
function letterAt(px: P[], i: number, text: string): Prim {
  const p = px[i];
  const neighbours = [px[i - 1], px[i + 1]].filter(Boolean);
  const avg = neighbours.length ? neighbours.reduce((s, q) => s + q.y, 0) / neighbours.length : p.y + 1;
  const above = p.y <= avg;
  return { k: 'text', at: { x: p.x, y: p.y + (above ? -6 : 6) }, text, align: 'center', base: above ? 'bottom' : 'top', bold: true };
}

function textOf(drawing: Drawing): string {
  const fallback = DRAWING_TOOL_META[drawing.type].text ?? '';
  return drawing.text !== undefined && drawing.text.trim() !== '' ? drawing.text : fallback;
}

/**
 * The text of a table or an idea. Unlike a label, these have structure that is itself only white
 * space (the tabs and line breaks of emptied cells), so their starting text stands in only until
 * they have a text of their own, never for one that was emptied.
 */
export function contentOf(drawing: Drawing): string {
  return drawing.text ?? DRAWING_TOOL_META[drawing.type].text ?? '';
}

/**
 * Greedy word wrap: at most `width` characters a line and `maxLines` lines. Line breaks in the
 * text are kept, a word longer than a line (a link) is cut, and text that does not fit ends in
 * an ellipsis.
 */
export function wrapText(text: string, width: number, maxLines: number): string[] {
  const out: string[] = [];
  for (const raw of text.split('\n')) {
    let line = '';
    for (const word of raw.split(/\s+/).filter(Boolean)) {
      let rest = word;
      while (rest.length > width) {
        if (line) out.push(line);
        line = '';
        out.push(rest.slice(0, width));
        rest = rest.slice(width);
      }
      if (!line) line = rest;
      else if (line.length + 1 + rest.length <= width) line += ` ${rest}`;
      else {
        out.push(line);
        line = rest;
      }
    }
    out.push(line);
  }
  while (out.length > 1 && out[out.length - 1] === '') out.pop();
  if (out.length <= maxLines) return out;
  const kept = out.slice(0, maxLines);
  kept[maxLines - 1] = `${kept[maxLines - 1].slice(0, Math.max(0, width - 1))}…`;
  return kept;
}

function clip(text: string, max: number): string {
  return text.length > max ? `${text.slice(0, Math.max(0, max - 1))}…` : text;
}

/** One line of a card. */
interface CardLine {
  text: string;
  bold?: boolean;
  size?: number;
  /** Space kept free at the start of the line (for a mark painted there). */
  inset?: number;
}

const CARD_PAD_X = 10;
const CARD_PAD_Y = 8;
/** How far a card sits up and to the right of the point it is about. */
const CARD_OFFSET = 14;

/**
 * A card of text up and to the right of `anchor`, tied to it by a short line: an opaque panel in
 * the chart's background colour with a border and an accent bar in the drawing's colour.
 */
function card(env: BuildEnv, anchor: P, lines: CardLine[]): { prims: Prim[]; left: number; top: number; lineHeight: number } {
  const base = themeFontPx(env.theme);
  const heights = lines.map((line) => Math.round((line.size ?? base) * 1.4));
  const width = Math.max(60, ...lines.map((line) => env.measure(line.text, line.size ?? base, line.bold) + (line.inset ?? 0))) + CARD_PAD_X * 2 + 3;
  const height = heights.reduce((sum, h) => sum + h, 0) + CARD_PAD_Y * 2;
  const left = anchor.x + CARD_OFFSET;
  const bottom = anchor.y - CARD_OFFSET;
  const top = bottom - height;
  const prims: Prim[] = [
    seg(anchor, { x: left, y: bottom }, { dash: 'solid', alpha: 0.8 }),
    dot(anchor),
    poly(box(left, top, left + width, bottom), true, { fill: 0.95, stroke: false, color: env.theme.background }),
    poly(box(left, top, left + width, bottom), true, { dash: 'solid', width: 1 }),
    poly(box(left, top, left + 3, bottom), true, { fill: 1, stroke: false, ghost: true }),
  ];
  let y = top + CARD_PAD_Y;
  lines.forEach((line, i) => {
    prims.push({
      k: 'text',
      at: { x: left + 3 + CARD_PAD_X + (line.inset ?? 0), y: y + heights[i] / 2 },
      text: line.text,
      align: 'left',
      base: 'middle',
      size: line.size,
      bold: line.bold,
      color: env.theme.text,
    });
    y += heights[i];
  });
  return { prims, left, top, lineHeight: heights[0] ?? 0 };
}

/* ------------------------------------------------------------------- lines */

function extendBoth(a: P, b: P, w: number, h: number): [P, P] {
  if (a.x === b.x && a.y === b.y) return [a, b];
  return [rayTo(b, a, w, h), rayTo(a, b, w, h)];
}

/** Offset that moves line a–b onto c (vertically, or horizontally for a vertical line). */
function channelOffset(a: P, b: P, c: P): P {
  if (b.x === a.x) return { x: c.x - a.x, y: 0 };
  const yAt = a.y + ((b.y - a.y) * (c.x - a.x)) / (b.x - a.x);
  return { x: 0, y: c.y - yAt };
}

function pitchforkOrigin(type: DrawingType, a: P, b: P, c: P): P {
  const m = mid(b, c);
  if (type === 'schiffPitchfork') return { x: a.x, y: (a.y + b.y) / 2 };
  if (type === 'modifiedSchiffPitchfork') return mid(a, b);
  if (type === 'insidePitchfork') return mid(a, m);
  return a;
}

const pitchfork: Builder = ({ px, coords, drawing }) => {
  const [a, b, c] = px;
  const { width: w, height: h } = coords;
  const o = pitchforkOrigin(drawing.type, a, b, c);
  const m = mid(b, c);
  const dir = sub(m, o);
  const bFar = rayTo(b, add(b, dir), w, h);
  const cFar = rayTo(c, add(c, dir), w, h);
  const out: Prim[] = [zone([b, bFar, cFar, c], undefined, 0.06), seg(o, rayTo(o, m, w, h)), seg(b, bFar), seg(c, cFar), seg(b, c)];
  if (o !== a) out.push(seg(a, o, { dash: 'dashed', alpha: 0.6 }));
  return out;
};

const BUILDERS: Partial<Record<DrawingType, Builder>> = {
  infoLine: ({ px, drawing, coords, fmt }) => {
    const [a, b] = px;
    const [p0, p1] = drawing.points;
    const angle = (Math.atan2(-(b.y - a.y), b.x - a.x) * 180) / Math.PI;
    const text = `${signed(p1.price - p0.price, fmt)} (${percent(p0.price, p1.price)})\n${spanText(coords, p0.time, p1.time)}\n${angle.toFixed(1)}°`;
    return [seg(a, b), chip({ x: mid(a, b).x, y: Math.max(a.y, b.y) + 10 }, text, 'center', 'top')];
  },

  extendedLine: ({ px, coords }) => {
    const [s, e] = extendBoth(px[0], px[1], coords.width, coords.height);
    return [seg(s, e)];
  },

  trendAngle: ({ px }) => {
    const [a, b] = px;
    const theta = Math.atan2(b.y - a.y, b.x - a.x);
    const r = Math.max(12, Math.min(40, len(sub(b, a)) * 0.6));
    const deg = (-theta * 180) / Math.PI;
    return [
      seg(a, b),
      seg(a, { x: a.x + r + 18, y: a.y }, { dash: 'dashed', alpha: 0.6 }),
      { k: 'ellipse', c: a, rx: r, ry: r, from: Math.min(0, theta), to: Math.max(0, theta), style: { dash: 'solid', alpha: 0.8 } },
      chip({ x: a.x + r + 22, y: a.y + (theta < 0 ? -10 : 10) }, `${deg.toFixed(1)}°`),
    ];
  },

  crossLine: ({ px, drawing, coords, fmt }) => {
    const a = px[0];
    return [
      seg({ x: 0, y: a.y }, { x: coords.width, y: a.y }),
      seg({ x: a.x, y: 0 }, { x: a.x, y: coords.height }),
      chip({ x: coords.width - 6, y: a.y - 10 }, fmt(drawing.points[0].price), 'right'),
    ];
  },

  parallelChannel: ({ px }) => {
    const [a, b, c] = px;
    const off = channelOffset(a, b, c);
    const a2 = add(a, off);
    const b2 = add(b, off);
    return [zone([a, b, b2, a2]), seg(a, b), seg(a2, b2), seg(mid(a, a2), mid(b, b2), { dash: 'dashed', alpha: 0.6 })];
  },

  regressionTrend: ({ px, drawing, coords }) => {
    const [p0, p1] = drawing.points;
    const list = coords.bars?.(Math.min(p0.time, p1.time), Math.max(p0.time, p1.time)) ?? [];
    if (list.length < 2) return [seg(px[0], px[1])];
    const n = list.length;
    let sx = 0;
    let sy = 0;
    let sxy = 0;
    let sxx = 0;
    list.forEach((bar, i) => {
      sx += i;
      sy += bar.close;
      sxy += i * bar.close;
      sxx += i * i;
    });
    const slope = (n * sxy - sx * sy) / (n * sxx - sx * sx);
    const intercept = (sy - slope * sx) / n;
    let sq = 0;
    list.forEach((bar, i) => {
      sq += (bar.close - (intercept + slope * i)) ** 2;
    });
    const dev = 2 * Math.sqrt(sq / n);
    const x0 = coords.timeToX(list[0].time);
    const x1 = coords.timeToX(list[n - 1].time);
    const at = (x: number, i: number, k: number): P => ({ x, y: coords.priceToY(intercept + slope * i + k * dev) });
    const up = [at(x0, 0, 1), at(x1, n - 1, 1)];
    const down = [at(x0, 0, -1), at(x1, n - 1, -1)];
    return [zone([up[0], up[1], down[1], down[0]]), seg(at(x0, 0, 0), at(x1, n - 1, 0)), seg(up[0], up[1], { dash: 'dashed' }), seg(down[0], down[1], { dash: 'dashed' })];
  },

  flatTopBottom: ({ px }) => {
    const [a, b, c] = px;
    const fa = { x: a.x, y: c.y };
    const fb = { x: b.x, y: c.y };
    return [zone([a, b, fb, fa]), seg(a, b), seg(fa, fb)];
  },

  disjointChannel: ({ px }) => {
    const [a, b, c] = px;
    const c2 = { x: c.x + (b.x - a.x), y: c.y - (b.y - a.y) };
    return [zone([a, b, c2, c]), seg(a, b), seg(c, c2)];
  },

  pitchfork,
  schiffPitchfork: pitchfork,
  modifiedSchiffPitchfork: pitchfork,
  insidePitchfork: pitchfork,

  /* --------------------------------------------------------------- Fib / Gann */

  fibExtension: ({ px, drawing, coords, fmt }) => {
    const [a, b, c] = px;
    const [p0, p1, p2] = drawing.points;
    const right = Math.max(coords.width, c.x + 60);
    const out: Prim[] = [seg(a, b, { dash: 'dashed', alpha: 0.6 }), seg(b, c, { dash: 'dashed', alpha: 0.6 })];
    let prevY: number | null = null;
    FIB_EXT_LEVELS.forEach((level, i) => {
      const price = p2.price + (p1.price - p0.price) * level;
      const y = coords.priceToY(price);
      if (prevY !== null) out.push(zone([{ x: c.x, y: prevY }, { x: right, y: prevY }, { x: right, y }, { x: c.x, y }], undefined, i % 2 ? 0.05 : 0.09));
      prevY = y;
      out.push(seg({ x: c.x, y }, { x: right, y }), chip({ x: c.x + 4, y: y - 9 }, `${level}  ${fmt(price)}`));
    });
    return out;
  },

  fibChannel: ({ px, coords }) => {
    const [a, b, c] = px;
    const off = channelOffset(a, b, c);
    const out: Prim[] = [];
    for (const level of [...FIB_RATIOS, 1.618]) {
      const p = add(a, mul(off, level));
      const q = add(b, mul(off, level));
      out.push(seg(p, rayTo(p, q, coords.width, coords.height)), chip({ x: p.x - 4, y: p.y }, String(level), 'right'));
    }
    return out;
  },

  fibTimeZone: ({ px, coords }) => {
    const [a, b] = px;
    const unit = b.x - a.x;
    const out: Prim[] = [];
    if (Math.abs(unit) < 2) return [seg({ x: a.x, y: 0 }, { x: a.x, y: coords.height })];
    for (const n of FIB_NUMBERS) {
      const x = a.x + unit * n;
      if ((unit > 0 && x > coords.width + 4) || (unit < 0 && x < -4)) break;
      out.push(seg({ x, y: 0 }, { x, y: coords.height }), chip({ x: x + 4, y: 10 }, String(n)));
    }
    return out;
  },

  fibFan: ({ px, coords }) => {
    const [a, b] = px;
    const d = sub(b, a);
    const out: Prim[] = [poly([a, { x: b.x, y: a.y }, b, { x: a.x, y: b.y }], true, { dash: 'dotted', alpha: 0.4, ghost: true })];
    for (const level of [...FAN_LEVELS, 1]) {
      const price = { x: b.x, y: a.y + d.y * level };
      out.push(seg(a, rayTo(a, price, coords.width, coords.height)), chip({ x: b.x + 4, y: price.y }, String(level)));
      if (level !== 1) {
        const time = { x: a.x + d.x * level, y: b.y };
        out.push(seg(a, rayTo(a, time, coords.width, coords.height), { alpha: 0.6 }));
      }
    }
    return out;
  },

  fibTimeExtension: ({ px, coords }) => {
    const [a, b, c] = px;
    const unit = b.x - a.x;
    const out: Prim[] = [seg(a, b, { dash: 'dashed', alpha: 0.6 }), seg(b, c, { dash: 'dashed', alpha: 0.6 })];
    for (const level of FIB_EXT_LEVELS) {
      const x = c.x + unit * level;
      out.push(seg({ x, y: 0 }, { x, y: coords.height }), chip({ x: x + 4, y: 10 }, String(level)));
    }
    return out;
  },

  fibCircles: ({ px }) => {
    const [a, b] = px;
    const c = mid(a, b);
    const base = len(sub(b, a)) / 2;
    const out: Prim[] = [seg(a, b, { dash: 'dashed', alpha: 0.6 })];
    for (const level of [0.236, 0.382, 0.5, 0.618, 0.786, 1, 1.618, 2.618]) {
      const r = base * level;
      out.push({ k: 'ellipse', c, rx: r, ry: r }, chip({ x: c.x + r + 2, y: c.y }, String(level)));
    }
    return out;
  },

  fibSpiral: ({ px }) => {
    const [a, b] = px;
    const r0 = len(sub(b, a));
    if (r0 < 1) return [dot(a)];
    const t0 = Math.atan2(b.y - a.y, b.x - a.x);
    const pts: P[] = [];
    for (let t = -6 * Math.PI; t <= 4 * Math.PI; t += Math.PI / 40) {
      const r = r0 * PHI ** (t / (Math.PI / 2));
      if (r < 0.5 || r > 6000) continue;
      pts.push({ x: a.x + r * Math.cos(t0 + t), y: a.y + r * Math.sin(t0 + t) });
    }
    return [seg(a, b, { dash: 'dashed', alpha: 0.6 }), poly(pts)];
  },

  fibArcs: ({ px }) => {
    const [a, b] = px;
    const radius = len(sub(a, b));
    const towards = Math.atan2(a.y - b.y, a.x - b.x);
    const out: Prim[] = [seg(a, b, { dash: 'dashed', alpha: 0.6 })];
    for (const level of [0.236, 0.382, 0.5, 0.618, 0.786, 1]) {
      const r = radius * level;
      out.push({ k: 'ellipse', c: b, rx: r, ry: r, from: towards - Math.PI / 2, to: towards + Math.PI / 2 });
      out.push(chip(add(b, { x: r * Math.cos(towards), y: r * Math.sin(towards) }), String(level), 'center'));
    }
    return out;
  },

  fibWedge: ({ px }) => {
    const [a, b, c] = px;
    const radius = len(sub(b, a));
    const tb = Math.atan2(b.y - a.y, b.x - a.x);
    const tc = Math.atan2(c.y - a.y, c.x - a.x);
    let delta = tc - tb;
    while (delta > Math.PI) delta -= 2 * Math.PI;
    while (delta <= -Math.PI) delta += 2 * Math.PI;
    const from = delta >= 0 ? tb : tb + delta;
    const to = delta >= 0 ? tb + delta : tb;
    const edgeC = add(a, { x: radius * Math.cos(tc), y: radius * Math.sin(tc) });
    const out: Prim[] = [seg(a, b), seg(a, edgeC)];
    for (const level of [0.236, 0.382, 0.5, 0.618, 0.786, 1]) {
      const r = radius * level;
      out.push({ k: 'ellipse', c: a, rx: r, ry: r, from, to }, chip(add(a, { x: r * Math.cos(tb), y: r * Math.sin(tb) }), String(level)));
    }
    return out;
  },

  pitchfan: ({ px, coords }) => {
    const [a, b, c] = px;
    const out: Prim[] = [seg(b, c)];
    for (const level of [0, 0.25, 0.382, 0.5, 0.618, 0.75, 1]) {
      const p = lerp(b, c, level);
      out.push(seg(a, rayTo(a, p, coords.width, coords.height)), chip({ x: p.x + 4, y: p.y }, String(level)));
    }
    return out;
  },

  gannBox: ({ px }) => {
    const [a, b] = px;
    const out: Prim[] = [zone([a, { x: b.x, y: a.y }, b, { x: a.x, y: b.y }], undefined, 0.06)];
    for (const level of GANN_LEVELS) {
      const x = a.x + (b.x - a.x) * level;
      const y = a.y + (b.y - a.y) * level;
      const edge = level === 0 || level === 1 ? undefined : { alpha: 0.6 };
      out.push(seg({ x, y: a.y }, { x, y: b.y }, edge), seg({ x: a.x, y }, { x: b.x, y }, edge));
      out.push(chip({ x, y: Math.min(a.y, b.y) - 9 }, String(level), 'center'), chip({ x: Math.min(a.x, b.x) - 4, y }, String(level), 'right'));
    }
    return out;
  },

  gannSquareFixed: ({ px }) => {
    const [a, b] = px;
    const c = squareCorner(a, b);
    const side = Math.abs(c.x - a.x);
    if (side < 1) return [dot(a)];
    const corners = box(a.x, a.y, c.x, c.y);
    const out: Prim[] = [zone(corners, undefined, 0.05), poly(corners, true), seg(a, c)];
    const parts = 5;
    // Quarter arcs around the first corner, between the two edges that meet there.
    const start = c.x > a.x ? 0 : Math.PI;
    let delta = (c.y > a.y ? Math.PI / 2 : -Math.PI / 2) - start;
    while (delta > Math.PI) delta -= 2 * Math.PI;
    while (delta <= -Math.PI) delta += 2 * Math.PI;
    const from = delta >= 0 ? start : start + delta;
    const to = delta >= 0 ? start + delta : start;
    for (let k = 1; k <= parts; k++) {
      const t = k / parts;
      const x = a.x + (c.x - a.x) * t;
      const y = a.y + (c.y - a.y) * t;
      if (k < parts) {
        out.push(seg({ x, y: a.y }, { x, y: c.y }, { alpha: 0.45 }), seg({ x: a.x, y }, { x: c.x, y }, { alpha: 0.45 }));
        out.push(seg(a, { x: c.x, y }, { alpha: 0.65 }), seg(a, { x, y: c.y }, { alpha: 0.65 }));
      }
      out.push({ k: 'ellipse', c: a, rx: side * t, ry: side * t, from, to, style: { alpha: 0.6 } });
      out.push(chip({ x, y: a.y + (c.y > a.y ? -9 : 9) }, String(k), 'center'));
    }
    return out;
  },

  gannSquare: ({ px }) => {
    const [a, b] = px;
    const corners = [a, { x: b.x, y: a.y }, b, { x: a.x, y: b.y }];
    const out: Prim[] = [zone(corners, undefined, 0.06), poly(corners, true), seg(a, b), seg(corners[1], corners[3])];
    for (const level of [0.25, 0.5, 0.75]) {
      const x = a.x + (b.x - a.x) * level;
      const y = a.y + (b.y - a.y) * level;
      out.push(seg({ x, y: a.y }, { x, y: b.y }, { alpha: 0.5 }), seg({ x: a.x, y }, { x: b.x, y }, { alpha: 0.5 }));
    }
    const r = Math.min(Math.abs(b.x - a.x), Math.abs(b.y - a.y));
    out.push({ k: 'ellipse', c: a, rx: Math.abs(b.x - a.x), ry: Math.abs(b.y - a.y), style: { alpha: 0.5, ghost: true } });
    if (r > 0) out.push({ k: 'ellipse', c: a, rx: Math.abs(b.x - a.x) / 2, ry: Math.abs(b.y - a.y) / 2, style: { alpha: 0.5, ghost: true } });
    return out;
  },

  gannFan: ({ px, coords }) => {
    const [a, b] = px;
    const d = sub(b, a);
    const out: Prim[] = [];
    for (const [name, k] of GANN_FAN) {
      const target = { x: a.x + d.x, y: a.y + d.y * k };
      const end = rayTo(a, target, coords.width, coords.height);
      out.push(seg(a, end, k === 1 ? undefined : { alpha: 0.7 }), chip(target, name));
    }
    return out;
  },

  /* ------------------------------------------------------------- patterns */

  xabcd: harmonic(['X', 'A', 'B', 'C', 'D'], [
    [0, 2, [1, 2], [0, 1]],
    [1, 3, [2, 3], [1, 2]],
    [2, 4, [3, 4], [2, 3]],
    [0, 4, [1, 4], [0, 1]],
  ]),

  cypher: harmonic(['X', 'A', 'B', 'C', 'D'], [
    [0, 2, [1, 2], [0, 1]],
    [1, 3, [2, 3], [0, 1]],
    [0, 4, [3, 4], [0, 3]],
  ]),

  abcd: harmonic(['A', 'B', 'C', 'D'], [
    [0, 2, [1, 2], [0, 1]],
    [1, 3, [2, 3], [1, 2]],
  ]),

  headShoulders: ({ px, coords }) => {
    const [s, ls, n1, head, n2, rs, e] = px;
    const [l, r] = extendBoth(n1, n2, coords.width, coords.height);
    return [
      zone([s, ls, n1]),
      zone([n1, head, n2]),
      zone([n2, rs, e]),
      poly(px),
      seg(l, r, { dash: 'dashed' }),
      letterAt(px, 1, 'Left shoulder'),
      letterAt(px, 3, 'Head'),
      letterAt(px, 5, 'Right shoulder'),
    ];
  },

  trianglePattern: ({ px, coords }) => {
    const [a, b, c, d] = px;
    return [
      zone([a, b, c, d]),
      poly(px),
      seg(a, rayTo(a, c, coords.width, coords.height), { dash: 'dashed' }),
      seg(b, rayTo(b, d, coords.width, coords.height), { dash: 'dashed' }),
      ...['A', 'B', 'C', 'D'].map((name, i) => letterAt(px, i, name)),
    ];
  },

  threeDrives: ({ px, drawing }) => {
    const prices = drawing.points.map((p) => p.price);
    return [
      poly(px),
      seg(px[1], px[3], { dash: 'dashed', alpha: 0.7 }),
      seg(px[3], px[5], { dash: 'dashed', alpha: 0.7 }),
      chip(mid(px[1], px[3]), ratio(prices[3] - prices[2], prices[2] - prices[1]), 'center'),
      chip(mid(px[3], px[5]), ratio(prices[5] - prices[4], prices[4] - prices[3]), 'center'),
      letterAt(px, 1, 'Drive 1'),
      letterAt(px, 3, 'Drive 2'),
      letterAt(px, 5, 'Drive 3'),
    ];
  },

  elliottImpulse: wave(['(1)', '(2)', '(3)', '(4)', '(5)']),
  elliottCorrection: wave(['(A)', '(B)', '(C)']),
  elliottTriangle: wave(['(A)', '(B)', '(C)', '(D)', '(E)']),
  elliottDoubleCombo: wave(['(W)', '(X)', '(Y)']),
  elliottTripleCombo: wave(['(W)', '(X)', '(Y)', '(X)', '(Z)']),

  cyclicLines: ({ px, coords }) => {
    const [a, b] = px;
    const unit = Math.abs(b.x - a.x);
    if (unit < 3) return [seg({ x: a.x, y: 0 }, { x: a.x, y: coords.height })];
    const out: Prim[] = [];
    const first = a.x - Math.ceil(a.x / unit) * unit;
    for (let x = first, i = 0; x <= coords.width + unit && i < MAX_REPEATS; x += unit, i++) {
      out.push(seg({ x, y: 0 }, { x, y: coords.height }, x === a.x ? undefined : { alpha: 0.7 }));
    }
    return out;
  },

  timeCycles: ({ px, coords }) => {
    const [a, b] = px;
    const d = Math.abs(b.x - a.x);
    if (d < 3) return [dot(a)];
    const ry = Math.max(Math.abs(b.y - a.y), d / 4);
    const out: Prim[] = [seg({ x: 0, y: a.y }, { x: coords.width, y: a.y }, { alpha: 0.4, ghost: true })];
    const left = Math.min(a.x, b.x);
    const first = left - Math.ceil((left + d) / d) * d;
    for (let x = first, i = 0; x <= coords.width + d && i < MAX_REPEATS; x += d, i++) {
      out.push({ k: 'ellipse', c: { x: x + d / 2, y: a.y }, rx: d / 2, ry, from: Math.PI, to: 2 * Math.PI, style: { fill: 0.06 } });
    }
    return out;
  },

  sineLine: ({ px, coords }) => {
    const [a, b] = px;
    const half = b.x - a.x;
    if (Math.abs(half) < 2) return [seg(a, b)];
    const amp = (a.y - b.y) / 2;
    const midY = (a.y + b.y) / 2;
    const pts: P[] = [];
    for (let x = -8; x <= coords.width + 8; x += 3) pts.push({ x, y: midY + amp * Math.cos((Math.PI * (x - a.x)) / half) });
    return [poly(pts)];
  },

  /* ---------------------------------------------------- forecasting / measuring */

  longPosition: position(true),
  shortPosition: position(false),

  forecast: ({ px, drawing, coords, fmt }) => {
    const [a, b] = px;
    const [p0, p1] = drawing.points;
    const color = p1.price >= p0.price ? POSITION_UP : POSITION_DOWN;
    const text = `${signed(p1.price - p0.price, fmt)} (${percent(p0.price, p1.price)})\n${spanText(coords, p0.time, p1.time)}`;
    return [seg(a, b, { dash: 'dashed' }, 'end'), dot(a), bubble({ x: b.x + 8, y: b.y }, text, 'left', 'middle', color)];
  },

  barsPattern: ({ px, drawing, coords }) => {
    const [a, b] = px;
    const data = drawing.bars;
    if (!data || data.length < 8) {
      // Still being placed (or its bars were lost): mark the bars that would be copied.
      const [p0, p1] = drawing.points;
      const count = coords.bars?.(Math.min(p0.time, p1.time), Math.max(p0.time, p1.time)).length ?? 0;
      const label = count >= 2 ? `${Math.min(count, MAX_PATTERN_BARS)} bars` : 'Pick at least two bars';
      return [
        zone(box(a.x, 0, b.x, coords.height), undefined, 0.07),
        seg({ x: a.x, y: 0 }, { x: a.x, y: coords.height }, { dash: 'dashed' }),
        seg({ x: b.x, y: 0 }, { x: b.x, y: coords.height }, { dash: 'dashed' }),
        chip({ x: (a.x + b.x) / 2, y: 12 }, label, 'center'),
      ];
    }
    const count = Math.min(MAX_PATTERN_BARS, Math.floor(data.length / 4));
    const slot = count > 1 ? (b.x - a.x) / (count - 1) : 0;
    const half = clampNumber(Math.abs(slot) * 0.32, 0.5, 9);
    const yOf = (ratio: number): number => a.y + (b.y - a.y) * ratio;
    const out: Prim[] = [];
    for (let i = 0; i < count; i++) {
      const x = a.x + slot * i;
      const open = yOf(data[i * 4]);
      const close = yOf(data[i * 4 + 3]);
      out.push(seg({ x, y: yOf(data[i * 4 + 1]) }, { x, y: yOf(data[i * 4 + 2]) }, { dash: 'solid', width: 1 }));
      out.push(candleBody(x, half, open, close, close <= open ? 0.15 : 0.7));
    }
    return out;
  },

  ghostFeed: ({ px, coords, measure }) => {
    const out: Prim[] = [poly(px, false, { dash: 'dashed', alpha: 0.45 })];
    const barPx = Math.max(3, barPixelWidth(coords));
    const wanted: number[] = [];
    for (let i = 1; i < px.length; i++) wanted.push(Math.max(1, Math.round(Math.abs(px[i].x - px[i - 1].x) / barPx)));
    const total = wanted.reduce((sum, n) => sum + n, 0);
    const scale = total > MAX_GHOST_BARS ? MAX_GHOST_BARS / total : 1;
    let previous = px[0].y;
    for (let leg = 0; leg < wanted.length; leg++) {
      const a = px[leg];
      const b = px[leg + 1];
      const n = Math.max(1, Math.round(wanted[leg] * scale));
      const slot = (b.x - a.x) / n;
      const half = clampNumber(Math.abs(slot) * 0.32, 1, 8);
      // How far a sketch bar strays from the path: more on a steep leg, never invisible.
      const stray = Math.max(3, (Math.abs(b.y - a.y) / n) * 1.4);
      for (let k = 1; k <= n; k++) {
        const x = a.x + slot * (k - 0.5);
        const open = previous;
        // The last bar of a leg closes on the turning point itself.
        const close = a.y + ((b.y - a.y) * k) / n + (k < n ? (noise(leg, k, 1) - 0.5) * 2 * stray : 0);
        const high = Math.min(open, close) - noise(leg, k, 2) * stray * 0.7;
        const low = Math.max(open, close) + noise(leg, k, 3) * stray * 0.7;
        out.push(seg({ x, y: high }, { x, y: low }, { dash: 'solid', width: 1, alpha: 0.7 }));
        out.push(candleBody(x, half, open, close, close <= open ? 0.12 : 0.5));
        previous = close;
      }
    }
    // Under the sketch, starting where it starts, and never past the plot's right edge: a feed
    // is usually drawn into the empty space there.
    const label = 'Ghost feed: a sketch, not prices';
    const left = Math.min(...px.map((q) => q.x));
    const bottom = Math.max(...px.map((q) => q.y));
    const room = coords.width - measure(label) - 16;
    out.push(chip({ x: Math.max(4, Math.min(left, room)), y: bottom + 12 }, label, 'left', 'top'));
    return out;
  },

  sector: ({ px }) => {
    const [a, b, c] = px;
    const radius = len(sub(b, a));
    if (radius < 1) return [dot(a)];
    const tb = Math.atan2(b.y - a.y, b.x - a.x);
    let delta = Math.atan2(c.y - a.y, c.x - a.x) - tb;
    while (delta > Math.PI) delta -= 2 * Math.PI;
    while (delta <= -Math.PI) delta += 2 * Math.PI;
    const arc = sample((t) => ({ x: a.x + radius * Math.cos(tb + delta * t), y: a.y + radius * Math.sin(tb + delta * t) }));
    return [poly([a, ...arc], true, { fill: FILL })];
  },

  anchoredVwap: ({ px, drawing, coords }) => {
    const a = px[0];
    const list = coords.bars?.(drawing.points[0].time, Number.POSITIVE_INFINITY) ?? [];
    const marker = seg({ x: a.x, y: a.y - 10 }, { x: a.x, y: a.y + 10 });
    let pv = 0;
    let vol = 0;
    const pts: P[] = [];
    for (const bar of list) {
      const typical = (bar.high + bar.low + bar.close) / 3;
      pv += typical * bar.volume;
      vol += bar.volume;
      if (vol > 0) pts.push({ x: coords.timeToX(bar.time), y: coords.priceToY(pv / vol) });
    }
    if (pts.length < 2) return [marker, dot(a)];
    return [poly(pts), marker, chip({ x: pts[pts.length - 1].x + 4, y: pts[pts.length - 1].y }, 'VWAP')];
  },

  fixedRangeVolumeProfile: (env) => {
    const { px, drawing, coords } = env;
    const [p0, p1] = drawing.points;
    const from = Math.min(p0.time, p1.time);
    const to = Math.max(p0.time, p1.time);
    return profilePrims(env, coords.bars?.(from, to) ?? [], Math.min(px[0].x, px[1].x), Math.max(px[0].x, px[1].x));
  },

  anchoredVolumeProfile: (env) => {
    const { px, drawing, coords } = env;
    const list = coords.bars?.(drawing.points[0].time, Number.POSITIVE_INFINITY) ?? [];
    const end = list.length > 0 ? coords.timeToX(list[list.length - 1].time) : px[0].x;
    return [...profilePrims(env, list, px[0].x, Math.max(end, px[0].x)), seg({ x: px[0].x, y: px[0].y - 10 }, { x: px[0].x, y: px[0].y + 10 }), dot(px[0])];
  },

  priceRange: ({ px, drawing, coords, fmt }) => {
    const [a, b] = px;
    const [p0, p1] = drawing.points;
    const x = (a.x + b.x) / 2;
    const ticks = coords.minTick > 0 ? Math.round((p1.price - p0.price) / coords.minTick) : null;
    const text = `${signed(p1.price - p0.price, fmt)} (${percent(p0.price, p1.price)})${ticks === null ? '' : `, ${ticks} ticks`}`;
    return [
      zone([a, { x: b.x, y: a.y }, b, { x: a.x, y: b.y }]),
      seg(a, { x: b.x, y: a.y }),
      seg({ x: a.x, y: b.y }, b),
      seg({ x, y: a.y }, { x, y: b.y }, undefined, 'end'),
      chip({ x, y: b.y + (b.y < a.y ? -8 : 8) }, text, 'center', b.y < a.y ? 'bottom' : 'top'),
    ];
  },

  dateRange: ({ px, drawing, coords }) => {
    const [a, b] = px;
    const [p0, p1] = drawing.points;
    const y = (a.y + b.y) / 2;
    return [
      zone([a, { x: b.x, y: a.y }, b, { x: a.x, y: b.y }]),
      seg(a, { x: a.x, y: b.y }),
      seg({ x: b.x, y: a.y }, b),
      seg({ x: a.x, y }, { x: b.x, y }, undefined, 'end'),
      chip({ x: (a.x + b.x) / 2, y: Math.max(a.y, b.y) + 8 }, spanText(coords, p0.time, p1.time), 'center', 'top'),
    ];
  },

  dateAndPriceRange,
  measure: dateAndPriceRange,

  zoomArea: ({ px, coords }) => {
    const [a, b] = px;
    return [
      zone(box(a.x, 0, b.x, coords.height), undefined, 0.12),
      seg({ x: a.x, y: 0 }, { x: a.x, y: coords.height }, { dash: 'dashed' }),
      seg({ x: b.x, y: 0 }, { x: b.x, y: coords.height }, { dash: 'dashed' }),
    ];
  },

  /* ---------------------------------------------------------------- shapes */

  brush: ({ px }) => [poly(px, false, { round: true })],
  highlighter: ({ px, drawing }) => [poly(px, false, { round: true, width: Math.max(10, drawing.lineWidth * 5), alpha: 0.35, dash: 'solid' })],
  arrowMarker: ({ px, drawing }) => {
    const [tail, tip] = px;
    const length = len(sub(tip, tail));
    if (length < 1) return [dot(tail)];
    const dir = mul(sub(tip, tail), 1 / length);
    const side = { x: -dir.y, y: dir.x };
    const head = Math.min(length * 0.55, 14 + drawing.lineWidth * 5);
    const headHalf = head * 0.62;
    const shaftHalf = headHalf * 0.42;
    const neck = sub(tip, mul(dir, head));
    // A block arrow whose shaft narrows towards the tail.
    return [
      poly(
        [
          add(tail, mul(side, shaftHalf * 0.3)),
          add(neck, mul(side, shaftHalf)),
          add(neck, mul(side, headHalf)),
          tip,
          sub(neck, mul(side, headHalf)),
          sub(neck, mul(side, shaftHalf)),
          sub(tail, mul(side, shaftHalf * 0.3)),
        ],
        true,
        { fill: 1, stroke: false },
      ),
    ];
  },
  arrow: ({ px }) => [seg(px[0], px[1], undefined, 'end')],
  arrowMarkUp: ({ px, drawing }) => [arrowMark(px[0], drawing.lineWidth, true)],
  arrowMarkDown: ({ px, drawing }) => [arrowMark(px[0], drawing.lineWidth, false)],

  rotatedRect: ({ px }) => {
    const [a, b, c] = px;
    const side = sub(b, a);
    const l = len(side);
    if (l === 0) return [seg(a, c)];
    const n = { x: -side.y / l, y: side.x / l };
    const off = mul(n, (c.x - b.x) * n.x + (c.y - b.y) * n.y);
    return [poly([a, b, add(b, off), add(a, off)], true, { fill: FILL })];
  },

  path: ({ px }) => [{ k: 'path', pts: px, arrow: 'end' }],
  polyline: ({ px }) => [poly(px)],
  circle: ({ px }) => {
    const r = len(sub(px[1], px[0]));
    return [{ k: 'ellipse', c: px[0], rx: r, ry: r, style: { fill: FILL } }];
  },
  ellipse: ({ px }) => {
    const [a, b] = px;
    return [{ k: 'ellipse', c: mid(a, b), rx: Math.abs(b.x - a.x) / 2, ry: Math.abs(b.y - a.y) / 2, style: { fill: FILL } }];
  },
  triangle: ({ px }) => [poly(px.slice(0, 3), true, { fill: FILL })],
  arc: ({ px }) => [poly(quad(px[0], controlThrough(px[0], px[1], px[2]), px[1]), true, { fill: FILL })],
  curve: ({ px }) => [poly(quad(px[0], controlThrough(px[0], px[1], px[2]), px[1]))],
  doubleCurve: ({ px }) => [poly(cubic(px[0], px[2], px[3], px[1]))],

  /* ------------------------------------------------------------------- text */

  text: ({ px, drawing }) => [{ k: 'text', at: px[0], text: textOf(drawing), align: 'left', base: 'middle', size: 14 }],
  note: ({ px, drawing }) => {
    const a = px[0];
    const top = { x: a.x, y: a.y - 12 };
    return [seg(a, top, { dash: 'solid' }), dot(a), bubble(top, textOf(drawing), 'center', 'bottom')];
  },
  pin: ({ px, drawing, theme }) => {
    const tip = px[0];
    const r = 7 + drawing.lineWidth;
    const centre = { x: tip.x, y: tip.y - r * 2.2 };
    // The head is a circle; its sides run straight down to the tip from where they touch it.
    const spread = Math.acos(1 / 2.2);
    const from = Math.PI / 2 + spread;
    const sweep = 2 * Math.PI - 2 * spread;
    const head = sample((t) => ({ x: centre.x + r * Math.cos(from + sweep * t), y: centre.y + r * Math.sin(from + sweep * t) }), 32);
    const out: Prim[] = [
      poly([tip, ...head], true, { fill: 1, stroke: false }),
      { k: 'ellipse', c: centre, rx: r * 0.38, ry: r * 0.38, style: { fill: 1, stroke: false, color: theme.background, ghost: true } },
    ];
    const label = textOf(drawing).trim();
    if (label !== '') out.push(bubble({ x: tip.x, y: centre.y - r - 5 }, label, 'center', 'bottom'));
    return out;
  },
  table: ({ px, drawing, theme, measure }) => {
    const rows = tableCells(contentOf(drawing)).map((row) => row.map((cell) => clip(cell, 28)));
    const size = themeFontPx(theme);
    const rowHeight = Math.round(size * 2);
    const pad = 8;
    const columns = rows[0].length;
    const widths = Array.from({ length: columns }, (_, column) =>
      clampNumber(Math.max(...rows.map((row, r) => measure(row[column], size, r === 0))) + pad * 2, 44, 240),
    );
    const left = px[0].x;
    const top = px[0].y;
    const right = left + widths.reduce((sum, w) => sum + w, 0);
    const bottom = top + rowHeight * rows.length;
    const out: Prim[] = [
      poly(box(left, top, right, bottom), true, { fill: 0.95, stroke: false, color: theme.background }),
      poly(box(left, top, right, top + rowHeight), true, { fill: 0.18, stroke: false, ghost: true }),
      poly(box(left, top, right, bottom), true, { dash: 'solid', width: 1 }),
    ];
    for (let r = 1; r < rows.length; r++) {
      out.push(seg({ x: left, y: top + rowHeight * r }, { x: right, y: top + rowHeight * r }, { dash: 'solid', width: 1, alpha: 0.5 }));
    }
    let x = left;
    for (let column = 0; column < columns; column++) {
      if (column > 0) out.push(seg({ x, y: top }, { x, y: bottom }, { dash: 'solid', width: 1, alpha: 0.5 }));
      rows.forEach((row, r) => {
        if (row[column] === '') return;
        out.push({ k: 'text', at: { x: x + pad, y: top + rowHeight * (r + 0.5) }, text: row[column], align: 'left', base: 'middle', bold: r === 0, color: theme.text });
      });
      x += widths[column];
    }
    return out;
  },
  callout: ({ px, drawing }) => [seg(px[0], px[1], { dash: 'solid' }), dot(px[0]), bubble(px[1], textOf(drawing))],
  comment: ({ px, drawing }) => {
    const a = px[0];
    return [
      { k: 'path', pts: [a, { x: a.x - 3, y: a.y - 13 }, { x: a.x + 7, y: a.y - 13 }], closed: true, style: { fill: 1, stroke: false } },
      bubble({ x: a.x - 10, y: a.y - 12 }, textOf(drawing), 'left', 'bottom'),
    ];
  },
  priceLabel: ({ px, drawing, fmt }) => {
    const a = px[0];
    return [
      { k: 'path', pts: [a, { x: a.x + 10, y: a.y - 6 }, { x: a.x + 10, y: a.y + 6 }], closed: true, style: { fill: 1, stroke: false } },
      bubble({ x: a.x + 9, y: a.y }, fmt(drawing.points[0].price), 'left', 'middle'),
    ];
  },
  priceNote: ({ px, drawing, fmt }) => [seg(px[0], px[1], { dash: 'solid' }), dot(px[0]), bubble(px[1], fmt(drawing.points[0].price))],
  signpost: ({ px, drawing }) => {
    const a = px[0];
    const top = { x: a.x, y: a.y - 40 };
    return [seg(a, top, { dash: 'solid' }), dot(a), bubble(top, textOf(drawing), 'center', 'bottom')];
  },
  flag: ({ px }) => {
    const a = px[0];
    const top = { x: a.x, y: a.y - 26 };
    return [
      seg(a, top, { dash: 'solid', width: 2 }),
      { k: 'path', pts: [top, { x: a.x + 18, y: a.y - 20.5 }, { x: a.x, y: a.y - 15 }], closed: true, style: { fill: 1, stroke: false } },
    ];
  },
  image: ({ px, drawing }) => {
    const a = px[0];
    const width = imageWidth(drawing);
    // A frame until a picture is chosen, and again when its picture is no longer kept in this browser.
    if (!hasPicture(drawing.image)) {
      const height = Math.round(width * IMAGE_FRAME_RATIO);
      const sun = Math.max(3, width * 0.04);
      return [
        poly(box(a.x, a.y, a.x + width, a.y + height), true, { fill: 0.06, dash: 'dashed' }),
        poly(
          [
            { x: a.x + width * 0.12, y: a.y + height * 0.86 },
            { x: a.x + width * 0.36, y: a.y + height * 0.5 },
            { x: a.x + width * 0.52, y: a.y + height * 0.7 },
            { x: a.x + width * 0.68, y: a.y + height * 0.44 },
            { x: a.x + width * 0.88, y: a.y + height * 0.86 },
          ],
          false,
          { dash: 'solid', alpha: 0.5, ghost: true },
        ),
        { k: 'ellipse', c: { x: a.x + width * 0.24, y: a.y + height * 0.26 }, rx: sun, ry: sun, style: { dash: 'solid', alpha: 0.5, ghost: true } },
        chip({ x: a.x + width / 2, y: a.y + height + 6 }, 'Choose a picture in the toolbar', 'center', 'top'),
      ];
    }
    const ratio = imageRatio(drawing.image) ?? IMAGE_FRAME_RATIO;
    return [{ k: 'image', at: a, w: width, h: Math.max(1, Math.round(width * ratio)), src: drawing.image }];
  },
  post: (env) => {
    const { px, drawing, theme } = env;
    const link = parsePostLink(drawing.link);
    const [first = '', ...rest] = (drawing.text ?? '').trim().split('\n');
    const header = first.trim() || (link ? `@${link.handle}` : 'Post');
    const said = rest.join('\n').trim();
    const body = said || (link ? `x.com/${link.handle}/status/${link.id}` : 'Paste the link to a post in the toolbar');
    const mark = 9;
    const made = card(env, px[0], [{ text: clip(header, 46), bold: true, inset: mark + 7 }, ...wrapText(body, 44, 7).map((text) => ({ text }))]);
    // A small cross before the author: the post lives on X.
    const mx = made.left + 3 + CARD_PAD_X;
    const my = made.top + CARD_PAD_Y + (made.lineHeight - mark) / 2;
    const stroke: PrimStyle = { dash: 'solid', width: 1.6, color: theme.text, ghost: true };
    return [...made.prims, seg({ x: mx, y: my }, { x: mx + mark, y: my + mark }, stroke), seg({ x: mx + mark, y: my }, { x: mx, y: my + mark }, stroke)];
  },
  idea: (env) => {
    const [first = '', ...rest] = contentOf(env.drawing).split('\n');
    const title = clip(first.trim() || 'Idea', 48);
    const body = rest.join('\n').trim();
    const lines: CardLine[] = [{ text: title, bold: true, size: themeFontPx(env.theme) + 1 }];
    if (body !== '') lines.push(...wrapText(body, 42, 9).map((text) => ({ text })));
    return card(env, env.px[0], lines).prims;
  },
  emoji: ({ px, drawing }) => [{ k: 'text', at: px[0], text: textOf(drawing), align: 'center', base: 'middle', size: 26 }],
};

/** Harmonic patterns: the legs, filled triangles, dashed ratio connectors and point letters. */
function harmonic(names: string[], ratios: readonly [number, number, [number, number], [number, number]][]): Builder {
  return ({ px, drawing }) => {
    const prices = drawing.points.map((p) => p.price);
    const out: Prim[] = [];
    for (let i = 0; i + 2 < px.length; i += 2) out.push(zone([px[i], px[i + 1], px[i + 2]], undefined, 0.12));
    out.push(poly(px));
    for (const [from, to, [n0, n1], [d0, d1]] of ratios) {
      out.push(seg(px[from], px[to], { dash: 'dashed', alpha: 0.7 }));
      out.push(chip(mid(px[from], px[to]), ratio(prices[n1] - prices[n0], prices[d1] - prices[d0]), 'center'));
    }
    names.forEach((name, i) => out.push(letterAt(px, i, name)));
    return out;
  };
}

/** Elliott waves: the legs and a label at the end of each wave (the start is unlabelled). */
function wave(labels: string[]): Builder {
  return ({ px }) => [poly(px), ...labels.map((label, i) => letterAt(px, i + 1, label))];
}

function arrowMark(tip: P, lineWidth: number, up: boolean): Prim {
  const s = 14 + lineWidth * 2;
  const dir = up ? 1 : -1;
  const y = (k: number): number => tip.y + dir * s * k;
  return {
    k: 'path',
    pts: [tip, { x: tip.x + s / 2, y: y(0.6) }, { x: tip.x + s / 5, y: y(0.6) }, { x: tip.x + s / 5, y: y(1.4) }, { x: tip.x - s / 5, y: y(1.4) }, { x: tip.x - s / 5, y: y(0.6) }, { x: tip.x - s / 2, y: y(0.6) }],
    closed: true,
    style: { fill: 1, stroke: false },
  };
}

/** Far corner of the fixed Gann square: as tall as it is wide on screen, towards the second point. */
function squareCorner(a: P, b: P): P {
  const side = Math.abs(b.x - a.x);
  return { x: b.x, y: a.y + (b.y > a.y ? side : -side) };
}

/** The body of a candle or sketch bar centred on column `x`, at least a pixel tall. */
function candleBody(x: number, half: number, open: number, close: number, fill: number): Prim {
  const top = Math.min(open, close);
  const bottom = Math.max(open, close, top + 1);
  return poly(box(x - half, top, x + half, bottom), true, { fill, dash: 'solid', width: 1 });
}

/** A repeatable number in [0, 1) for one sketch bar, so a ghost feed looks the same on every paint. */
function noise(leg: number, bar: number, salt: number): number {
  let h = Math.imul(leg + 1, 374761393) ^ Math.imul(bar + 1, 668265263) ^ Math.imul(salt, 2246822519);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
}

function imageWidth(drawing: Drawing): number {
  const size = drawing.size;
  return typeof size === 'number' && Number.isFinite(size) ? clampNumber(size, MIN_IMAGE_SIZE, MAX_IMAGE_SIZE) : DEFAULT_IMAGE_SIZE;
}

/** Date and price range, also what the measure tool shows. A declaration, so the builder table above can name it. */
function dateAndPriceRange({ px, drawing, coords, fmt }: BuildEnv): Prim[] {
  const [a, b] = px;
  const [p0, p1] = drawing.points;
  const cx = (a.x + b.x) / 2;
  const cy = (a.y + b.y) / 2;
  const text = `${signed(p1.price - p0.price, fmt)} (${percent(p0.price, p1.price)})\n${spanText(coords, p0.time, p1.time)}`;
  return [
    zone([a, { x: b.x, y: a.y }, b, { x: a.x, y: b.y }]),
    poly([a, { x: b.x, y: a.y }, b, { x: a.x, y: b.y }], true, { alpha: 0.6 }),
    seg({ x: cx, y: a.y }, { x: cx, y: b.y }, undefined, 'end'),
    seg({ x: a.x, y: cy }, { x: b.x, y: cy }, undefined, 'end'),
    chip({ x: cx, y: Math.max(a.y, b.y) + 8 }, text, 'center', 'top'),
  ];
}

/** The profile of a stored drawing is kept until its bars change (hover hit tests rebuild shapes on every move). */
const PROFILES = new WeakMap<Drawing, { key: string; profile: VolumeProfile | null }>();

function profileOf(drawing: Drawing, list: readonly DrawingBar[]): VolumeProfile | null {
  const last = list[list.length - 1];
  const key = last ? `${list.length}:${list[0].time}:${last.time}:${last.high}:${last.low}:${last.close}:${last.volume}` : '0';
  const known = PROFILES.get(drawing);
  if (known && known.key === key) return known.profile;
  const profile = volumeProfile(list);
  PROFILES.set(drawing, { key, profile });
  return profile;
}

/**
 * A volume profile of `list` between columns x0 and x1: one row per price step growing from x0,
 * split into volume from rising bars (stronger) and falling bars (lighter), the value area
 * brighter than the rest, and a line at the point of control.
 */
function profilePrims(env: BuildEnv, list: readonly DrawingBar[], x0: number, x1: number): Prim[] {
  const { coords, drawing, fmt } = env;
  const profile = profileOf(drawing, list);
  if (!profile) {
    const text = list.length === 0 ? 'No bars in this range' : 'No volume for these bars';
    return [
      seg({ x: x0, y: 0 }, { x: x0, y: coords.height }, { dash: 'dashed' }),
      seg({ x: x1, y: 0 }, { x: x1, y: coords.height }, { dash: 'dashed' }),
      chip({ x: (x0 + x1) / 2, y: 12 }, text, 'center'),
    ];
  }
  const top = coords.priceToY(profile.high);
  const bottom = coords.priceToY(profile.low);
  const reach = clampNumber((x1 - x0) * 0.4, 48, 240);
  const out: Prim[] = [zone(box(x0, top, x1, bottom), undefined, 0.04), poly(box(x0, top, x1, bottom), true, { dash: 'dotted', alpha: 0.5, width: 1 })];
  const rows = profile.up.length;
  for (let row = 0; row < rows; row++) {
    const sum = profile.up[row] + profile.down[row];
    if (sum <= 0) continue;
    const yLow = coords.priceToY(profile.low + profile.step * row);
    const yHigh = coords.priceToY(profile.low + profile.step * (row + 1));
    // One pixel between rows, and never thinner than a pixel.
    const y0 = Math.min(yLow, yHigh);
    const y1 = Math.max(y0 + 1, Math.max(yLow, yHigh) - 1);
    const length = (sum / profile.max) * reach;
    const split = x0 + (length * profile.up[row]) / sum;
    const inValue = row >= profile.valueLow && row <= profile.valueHigh;
    if (profile.up[row] > 0) out.push(poly(box(x0, y0, split, y1), true, { fill: inValue ? 0.6 : 0.3, stroke: false }));
    if (profile.down[row] > 0) out.push(poly(box(split, y0, x0 + length, y1), true, { fill: inValue ? 0.32 : 0.16, stroke: false }));
  }
  const pocPrice = profile.low + profile.step * (profile.poc + 0.5);
  const pocY = coords.priceToY(pocPrice);
  out.push(seg({ x: x0, y: pocY }, { x: Math.max(x1, x0 + reach), y: pocY }, { dash: 'solid' }));
  out.push(chip({ x: Math.max(x1, x0 + reach) + 4, y: pocY }, `POC ${fmt(pocPrice)}`));
  return out;
}

/** Long / short position: entry line, profit and loss zones and their labels. */
function position(long: boolean): Builder {
  return ({ px, drawing, fmt }) => {
    const [e, t, s] = px;
    const [pe, pt, ps] = drawing.points;
    const x0 = e.x;
    const x1 = Math.max(t.x, x0 + 12);
    const box = (y0: number, y1: number): P[] => [{ x: x0, y: y0 }, { x: x1, y: y0 }, { x: x1, y: y1 }, { x: x0, y: y1 }];
    const reward = long ? pt.price - pe.price : pe.price - pt.price;
    const risk = long ? pe.price - ps.price : ps.price - pe.price;
    const rr = risk > 0 ? (reward / risk).toFixed(2) : '—';
    const cx = (x0 + x1) / 2;
    const labelAt = (y: number, away: number): P => ({ x: cx, y: y + (y < away ? -6 : 6) });
    return [
      poly(box(e.y, t.y), true, { fill: 0.18, stroke: false, color: POSITION_UP }),
      poly(box(e.y, s.y), true, { fill: 0.18, stroke: false, color: POSITION_DOWN }),
      seg({ x: x0, y: e.y }, { x: x1, y: e.y }, { dash: 'solid' }),
      seg({ x: x0, y: t.y }, { x: x1, y: t.y }, { dash: 'solid', color: POSITION_UP, alpha: 0.8 }),
      seg({ x: x0, y: s.y }, { x: x1, y: s.y }, { dash: 'solid', color: POSITION_DOWN, alpha: 0.8 }),
      bubble(labelAt(t.y, e.y), `Target ${fmt(pt.price)} (${percent(pe.price, pt.price)})`, 'center', t.y < e.y ? 'bottom' : 'top', POSITION_UP),
      bubble(labelAt(s.y, e.y), `Stop ${fmt(ps.price)} (${percent(pe.price, ps.price)})`, 'center', s.y < e.y ? 'bottom' : 'top', POSITION_DOWN),
      chip({ x: cx, y: e.y }, `${long ? 'Long' : 'Short'} ${fmt(pe.price)} · risk/reward ${rr}`, 'center'),
    ];
  };
}

/* ------------------------------------------------------------------ public */

/** True when `type` is drawn by a catalogue builder (not one of the original seven shapes). */
export function isCatalogueTool(type: DrawingType): boolean {
  return BUILDERS[type] !== undefined;
}

const DEFAULT_THEME: PrimTheme = { background: '#000', text: '#fff', font: '11px sans-serif' };

/**
 * The primitives of a catalogue drawing, or null when the type has no builder or a point maps to
 * a non-finite pixel. `fmt`, `theme` and `measure` only affect labels (their text and measured
 * size); without `measure` text widths are estimated.
 */
export function buildPrims(drawing: Drawing, coords: CoordSpace, fmt?: Fmt, theme: PrimTheme = DEFAULT_THEME, measure?: TextMeasure): Prim[] | null {
  const builder = BUILDERS[drawing.type];
  if (!builder) return null;
  const px: P[] = [];
  for (const point of drawing.points) {
    const x = coords.timeToX(point.time);
    const y = coords.priceToY(point.price);
    if (!Number.isFinite(x) || !Number.isFinite(y)) return null;
    px.push({ x, y });
  }
  const format = fmt ?? ((price: number) => formatPrice(price, 2));
  return builder({ coords, drawing, px, fmt: format, theme, measure: measure ?? estimateMeasure(theme) }).filter((prim) => {
    if (prim.k === 'seg') return Number.isFinite(prim.a.x + prim.a.y + prim.b.x + prim.b.y);
    if (prim.k === 'image') return Number.isFinite(prim.at.x + prim.at.y + prim.w + prim.h);
    if (prim.k === 'path') return prim.pts.length > 0 && prim.pts.every((q) => Number.isFinite(q.x + q.y));
    if (prim.k === 'ellipse') return Number.isFinite(prim.c.x + prim.c.y + prim.rx + prim.ry);
    return Number.isFinite(prim.at.x + prim.at.y);
  });
}

/**
 * The points stored for a new drawing from the points the user placed. Only the position tools
 * add points: a target above (long) or below (short) the entry and a stop on the other side,
 * reaching 150 px to the right.
 */
export function completePoints(type: DrawingType, placed: readonly DrawingPoint[], coords: CoordSpace | null): DrawingPoint[] {
  const copy = placed.map((p) => ({ time: p.time, price: p.price }));
  if ((type !== 'longPosition' && type !== 'shortPosition') || copy.length !== 1 || !coords) return copy;
  const entry = copy[0];
  const x = coords.timeToX(entry.time);
  const y = coords.priceToY(entry.price);
  const dir = type === 'longPosition' ? -1 : 1;
  const end = Math.round(coords.xToTime(x + 150));
  const target = coords.yToPrice(y + dir * 60);
  const stop = coords.yToPrice(y - dir * 30);
  if (![end, target, stop].every(Number.isFinite)) return copy;
  return [entry, { time: end, price: target }, { time: entry.time, price: stop }];
}

/** What a finished creation stores: its points and, for a bars pattern, the copied bars. */
export interface Completion {
  points: DrawingPoint[];
  bars?: number[];
}

/**
 * Everything stored for a new drawing from the points the user placed, or null when the tool
 * cannot make one there (a bars pattern over fewer than two bars).
 *
 * A bars pattern copies the bars between the two picked times (the first MAX_PATTERN_BARS of
 * them). Its points become the first bar at the lowest low and the last bar at the highest high,
 * and every open, high, low and close is stored as a position between those two prices.
 */
export function completeDrawing(type: DrawingType, placed: readonly DrawingPoint[], coords: CoordSpace | null): Completion | null {
  if (type !== 'barsPattern') return { points: completePoints(type, placed, coords) };
  if (placed.length < 2 || !coords?.bars) return null;
  const from = Math.min(placed[0].time, placed[1].time);
  const to = Math.max(placed[0].time, placed[1].time);
  const list = coords.bars(from, to).slice(0, MAX_PATTERN_BARS);
  if (list.length < 2) return null;
  let low = Infinity;
  let high = -Infinity;
  for (const bar of list) {
    low = Math.min(low, bar.low, bar.open, bar.close);
    high = Math.max(high, bar.high, bar.open, bar.close);
  }
  if (!Number.isFinite(low) || !Number.isFinite(high)) return null;
  const span = high - low;
  const ratio = (price: number): number => (span > 0 ? Number(((price - low) / span).toFixed(5)) : 0.5);
  const tick = Number.isFinite(coords.minTick) && coords.minTick > 0 ? coords.minTick : 1;
  return {
    points: [
      { time: list[0].time, price: low },
      { time: list[list.length - 1].time, price: span > 0 ? high : low + tick },
    ],
    bars: list.flatMap((bar) => [ratio(bar.open), ratio(bar.high), ratio(bar.low), ratio(bar.close)]),
  };
}

/**
 * Handle positions of the tools whose handles are not simply their points, or null. The fixed
 * Gann square keeps its second handle on the square's far corner.
 */
export function customHandles(type: DrawingType, px: readonly P[]): P[] | null {
  if (type === 'gannSquareFixed' && px.length >= 2) return [px[0], squareCorner(px[0], px[1])];
  return null;
}
