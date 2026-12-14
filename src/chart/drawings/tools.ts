/**
 * The catalogue tools: every drawing type except the seven original ones (trend line, ray,
 * horizontal level and ray, vertical line, rectangle, Fibonacci retracement), which keep their
 * own shapes in geometry.ts / render.ts.
 *
 * Each tool is a builder that turns the drawing's anchor points (in pixels) into primitives
 * (prims.ts). Hit testing, bounds and painting then work the same way for all of them.
 */
import { formatPrice } from '../../lib/format';
import type { P, Prim, PrimStyle, PrimTheme } from './prims';
import type { CoordSpace, Drawing, DrawingPoint, DrawingType } from './types';
import { DRAWING_TOOL_META } from './types';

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

function bars(coords: CoordSpace, from: number, to: number): number | null {
  const step = coords.barStep;
  if (!step || !Number.isFinite(step) || step <= 0) return null;
  return Math.round((to - from) / step);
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

  dateAndPriceRange: ({ px, drawing, coords, fmt }) => {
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
  },

  /* ---------------------------------------------------------------- shapes */

  brush: ({ px }) => [poly(px, false, { round: true })],
  highlighter: ({ px, drawing }) => [poly(px, false, { round: true, width: Math.max(10, drawing.lineWidth * 5), alpha: 0.35, dash: 'solid' })],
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
 * a non-finite pixel. `fmt` and `theme` only affect labels (their text and measured size).
 */
export function buildPrims(drawing: Drawing, coords: CoordSpace, fmt?: Fmt, theme: PrimTheme = DEFAULT_THEME): Prim[] | null {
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
  return builder({ coords, drawing, px, fmt: format, theme }).filter((prim) => {
    if (prim.k === 'seg') return Number.isFinite(prim.a.x + prim.a.y + prim.b.x + prim.b.y);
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
