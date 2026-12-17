/**
 * Validation of chart-related data that crosses a trust boundary: state read back from
 * localStorage, saved layout snapshots, and patches coming from forms. Every function accepts
 * `unknown`, never throws, and falls back field by field, so one bad field never discards the
 * rest of what the user saved.
 */
import type { ChartType } from '../chart/types';
import { CHART_TYPES } from '../chart/types';
import type { Drawing, DrawingPoint, DrawingStyle, DrawingType, LineStyle } from '../chart/drawings/types';
import { isPictureId } from '../chart/drawings/images';
import { parsePostLink } from '../chart/drawings/post';
import {
  DRAWING_TOOL_META,
  DRAWING_TYPES,
  MAX_DRAWING_TEXT,
  MAX_IMAGE_SIZE,
  MAX_PATTERN_BARS,
  MIN_IMAGE_SIZE,
  TEXT_ALIGNS,
  isLevelType,
  takesLabel,
  maxPoints,
  requiredPoints,
} from '../chart/drawings/types';
import type { IndicatorInstance } from '../indicators/types';
import { uid } from '../lib/id';
import { DEFAULT_DRAWING_COLOR } from '../palette';
import type { Interval } from '../types';
import { INTERVALS } from '../types';
import { cleanParams, indicatorDef, newIndicator, newIndicatorWithPeriod } from './indicatorAdapter';
import { findSymbol, resolveStoredSymbol, symbolUniverse } from './market';
import { asBoolean, clamp, isRecord, oneOf } from './validate';

/** Most indicators a chart can hold. */
export const MAX_INDICATORS = 12;
/** Most drawings kept per symbol. */
export const MAX_DRAWINGS_PER_SYMBOL = 200;
/** Length of the most-recently-used symbol list. */
export const MAX_RECENT_SYMBOLS = 8;
/** Symbol charted on first run. */
export const DEFAULT_SYMBOL = 'BTCUSDT';
/** Interval charted on first run. */
export const DEFAULT_INTERVAL: Interval = '1D';
/** Chart type on first run. */
export const DEFAULT_CHART_TYPE: ChartType = 'candles';
/** Line styles a drawing can use. */
export const LINE_STYLES: readonly LineStyle[] = ['solid', 'dashed', 'dotted'];
/** Thinnest drawing line, in CSS px. */
export const MIN_LINE_WIDTH = 1;
/** Thickest drawing line, in CSS px. */
export const MAX_LINE_WIDTH = 4;
/** Style given to new drawings on first run. */
export const DEFAULT_DRAWING_STYLE: DrawingStyle = { color: DEFAULT_DRAWING_COLOR, lineWidth: 2, lineStyle: 'solid' };

/** Drawings keyed by canonical symbol. A symbol with no drawings has NO key (never an empty array). */
export type DrawingsBySymbol = Record<string, Drawing[]>;

/**
 * The part of the chart state a saved layout captures. Plain JSON: safe to persist, clone and
 * compare structurally.
 */
export interface LayoutSnapshot {
  symbol: string;
  interval: Interval;
  chartType: ChartType;
  showVolume: boolean;
  magnet: boolean;
  indicators: IndicatorInstance[];
  drawingsBySymbol: DrawingsBySymbol;
  drawingsVisible: boolean;
}

const HEX_COLOR = /^#(?:[0-9a-f]{3,4}|[0-9a-f]{6}|[0-9a-f]{8})$/i;
const FUNCTION_COLOR = /^(?:rgb|rgba|hsl|hsla|oklch|oklab|lab|lch|color)\([\w\s.,%/+-]{1,60}\)$/i;
const NAMED_COLOR = /^[a-z]{3,24}$/i;

/** True for strings that look like a CSS colour (hex, a colour function, or a colour keyword). */
export function isCssColor(value: unknown): value is string {
  if (typeof value !== 'string') return false;
  const text = value.trim();
  return HEX_COLOR.test(text) || FUNCTION_COLOR.test(text) || NAMED_COLOR.test(text);
}

/** `raw` trimmed if it looks like a CSS colour, otherwise `fallback`. */
export function sanitizeColor(raw: unknown, fallback: string): string {
  return isCssColor(raw) ? raw.trim() : fallback;
}

/** The symbol charted when nothing valid is stored: BTCUSDT, or the first instrument if it is absent. */
export function defaultSymbol(): string {
  return findSymbol(DEFAULT_SYMBOL)?.symbol ?? symbolUniverse()[0]?.symbol ?? DEFAULT_SYMBOL;
}

/**
 * The intervals a drawing is limited to, in interval order. Anything else (not a list, no valid
 * interval, or every interval) means "all of them" and gives null.
 */
export function sanitizeIntervals(raw: unknown): Interval[] | null {
  if (!Array.isArray(raw)) return null;
  const kept = INTERVALS.filter((interval) => raw.includes(interval));
  return kept.length === 0 || kept.length === INTERVALS.length ? null : kept;
}

/** A complete drawing style from untrusted input; each invalid field takes its value from `fallback`. */
export function sanitizeDrawingStyle(raw: unknown, fallback: DrawingStyle = DEFAULT_DRAWING_STYLE): DrawingStyle {
  const source = isRecord(raw) ? raw : {};
  const width = source.lineWidth;
  return {
    color: sanitizeColor(source.color, fallback.color),
    lineWidth:
      typeof width === 'number' && Number.isFinite(width)
        ? clamp(Math.round(width), MIN_LINE_WIDTH, MAX_LINE_WIDTH)
        : fallback.lineWidth,
    lineStyle: oneOf(source.lineStyle, LINE_STYLES, fallback.lineStyle),
  };
}

function sanitizePoint(raw: unknown): DrawingPoint | null {
  if (!isRecord(raw)) return null;
  const { time, price } = raw;
  if (typeof time !== 'number' || !Number.isFinite(time)) return null;
  if (typeof price !== 'number' || !Number.isFinite(price)) return null;
  return { time, price };
}

/** The copied bars of a bars pattern: whole bars (four finite numbers each), at least two, at most MAX_PATTERN_BARS. */
function sanitizePatternBars(raw: unknown): number[] | null {
  if (!Array.isArray(raw)) return null;
  const count = Math.min(MAX_PATTERN_BARS, Math.floor(raw.length / 4));
  if (count < 2) return null;
  const out: number[] = [];
  for (const value of raw.slice(0, count * 4) as unknown[]) {
    if (typeof value !== 'number' || !Number.isFinite(value)) return null;
    out.push(value);
  }
  return out;
}

/**
 * A valid drawing built from untrusted input, or null when it cannot be salvaged: missing id,
 * unknown type, a view tool (measure, zoom: never stored), or fewer valid anchor points than the
 * tool needs. Surplus points are dropped, style fields fall back to DEFAULT_DRAWING_STYLE, and
 * `locked` is kept only when it is `true`. The fields only some tools have (text, a label and its
 * colour and place, a level's hidden price, a picture and its size, a post's link, a pattern's
 * bars) are kept for those tools when valid and dropped otherwise.
 */
export function sanitizeDrawing(raw: unknown): Drawing | null {
  if (!isRecord(raw)) return null;
  if (typeof raw.id !== 'string' || raw.id === '' || raw.id.length > 64) return null;
  if (typeof raw.type !== 'string' || !(DRAWING_TYPES as readonly string[]).includes(raw.type)) return null;
  const type = raw.type as DrawingType;
  if (DRAWING_TOOL_META[type].transient) return null;
  const needed = requiredPoints(type);
  if (!Array.isArray(raw.points) || raw.points.length < needed) return null;
  const points: DrawingPoint[] = [];
  for (const candidate of raw.points.slice(0, maxPoints(type))) {
    const point = sanitizePoint(candidate);
    if (!point) return null;
    points.push(point);
  }
  const style = sanitizeDrawingStyle(raw);
  const drawing: Drawing = { id: raw.id, type, points, ...style };
  if (raw.locked === true) drawing.locked = true;
  if (DRAWING_TOOL_META[type].text !== undefined && typeof raw.text === 'string') drawing.text = raw.text.slice(0, MAX_DRAWING_TEXT);
  if (takesLabel(type)) {
    if (typeof raw.text === 'string' && raw.text !== '') drawing.text = raw.text.slice(0, MAX_DRAWING_TEXT);
    if (isCssColor(raw.textColor)) drawing.textColor = raw.textColor.trim();
    if (raw.textAlign === 'center' || raw.textAlign === 'right') drawing.textAlign = oneOf(raw.textAlign, TEXT_ALIGNS, 'left');
  }
  if (isLevelType(type) && raw.hidePrice === true) drawing.hidePrice = true;
  if (raw.hidden === true) drawing.hidden = true;
  const intervals = sanitizeIntervals(raw.intervals);
  if (intervals) drawing.intervals = intervals;
  if (type === 'image') {
    if (isPictureId(raw.image)) drawing.image = raw.image;
    if (typeof raw.size === 'number' && Number.isFinite(raw.size)) drawing.size = clamp(Math.round(raw.size), MIN_IMAGE_SIZE, MAX_IMAGE_SIZE);
  }
  if (type === 'post') {
    const link = parsePostLink(raw.link);
    if (link) drawing.link = link.url;
  }
  if (type === 'barsPattern') {
    const bars = sanitizePatternBars(raw.bars);
    if (bars) drawing.bars = bars;
  }
  return drawing;
}

/**
 * A valid drawing list from untrusted input: invalid entries and repeated ids are dropped and the
 * list is capped at MAX_DRAWINGS_PER_SYMBOL (the earliest entries win). Not an array -> [].
 */
export function sanitizeDrawings(raw: unknown): Drawing[] {
  if (!Array.isArray(raw)) return [];
  const seen = new Set<string>();
  const out: Drawing[] = [];
  for (const candidate of raw) {
    if (out.length >= MAX_DRAWINGS_PER_SYMBOL) break;
    const drawing = sanitizeDrawing(candidate);
    if (!drawing || seen.has(drawing.id)) continue;
    seen.add(drawing.id);
    out.push(drawing);
  }
  return out;
}

/**
 * Drawings per symbol from untrusted input. Keys are resolved to canonical tickers; unknown
 * symbols and symbols left with no valid drawing are dropped; two keys that resolve to the same
 * symbol keep the first. Not an object -> {}.
 */
export function sanitizeDrawingsBySymbol(raw: unknown): DrawingsBySymbol {
  const out: DrawingsBySymbol = {};
  if (!isRecord(raw)) return out;
  for (const [key, value] of Object.entries(raw)) {
    const symbol = resolveStoredSymbol(key);
    if (symbol === null || Object.hasOwn(out, symbol)) continue;
    const drawings = sanitizeDrawings(value);
    if (drawings.length > 0) out[symbol] = drawings;
  }
  return out;
}

/**
 * One valid indicator instance from untrusted input, or null for an unknown type. Parameters go
 * through the indicator library's sanitiser; each colour slot keeps a valid stored colour or
 * takes the colour a fresh instance would get; a missing or duplicate id is replaced.
 */
function sanitizeIndicator(raw: unknown, accepted: readonly IndicatorInstance[]): IndicatorInstance | null {
  if (!isRecord(raw)) return null;
  const def = indicatorDef(raw.type);
  if (!def) return null;
  const template = newIndicator(def.type, accepted);
  const storedColors = Array.isArray(raw.colors) ? raw.colors : [];
  const colors = def.colorSlots.map((_, slot) =>
    sanitizeColor(storedColors[slot], template?.colors[slot] ?? DEFAULT_DRAWING_COLOR),
  );
  const idTaken = (id: string) => accepted.some((instance) => instance.id === id);
  let id = typeof raw.id === 'string' && raw.id !== '' && raw.id.length <= 64 && !idTaken(raw.id) ? raw.id : '';
  if (id === '') {
    id = template && !idTaken(template.id) ? template.id : uid('ind');
    while (idTaken(id)) id = uid('ind');
  }
  return { id, type: def.type, params: cleanParams(def.type, raw.params), colors, visible: asBoolean(raw.visible, true) };
}

/**
 * A valid indicator list from untrusted input: unknown types are dropped, ids made unique,
 * parameters and colours repaired, and the list capped at MAX_INDICATORS. Returns null when
 * `raw` is not an array at all, so the caller can tell "nothing stored" (use defaults) from
 * "the user removed every indicator" ([]).
 */
export function sanitizeIndicators(raw: unknown): IndicatorInstance[] | null {
  if (!Array.isArray(raw)) return null;
  const out: IndicatorInstance[] = [];
  for (const candidate of raw) {
    if (out.length >= MAX_INDICATORS) break;
    const instance = sanitizeIndicator(candidate, out);
    if (instance) out.push(instance);
  }
  return out;
}

/**
 * The indicators a new chart starts with: EMA 20 and EMA 50 on the price pane, RSI 14 below.
 * Built through the indicator library on every call, so ids are fresh and colours do not clash.
 * Entries the library cannot create are skipped (the result may be shorter, even empty).
 */
export function createDefaultIndicators(): IndicatorInstance[] {
  const out: IndicatorInstance[] = [];
  const wanted: readonly (readonly [string, number])[] = [
    ['ema', 20],
    ['ema', 50],
    ['rsi', 14],
  ];
  for (const [type, period] of wanted) {
    const def = indicatorDef(type);
    if (!def) continue;
    const instance = newIndicatorWithPeriod(def.type, period, out);
    if (instance) out.push(instance);
  }
  return out;
}

/** The chart configuration of a first run. Creates fresh default indicators on every call. */
export function createDefaultSnapshot(): LayoutSnapshot {
  return {
    symbol: defaultSymbol(),
    interval: DEFAULT_INTERVAL,
    chartType: DEFAULT_CHART_TYPE,
    showVolume: true,
    magnet: false,
    indicators: createDefaultIndicators(),
    drawingsBySymbol: {},
    drawingsVisible: true,
  };
}

/**
 * A valid snapshot from untrusted input. Each field that is missing or invalid takes its value
 * from `fallback` (an unknown symbol falls back to the fallback symbol, an unknown interval to
 * the fallback interval, and so on). The result shares no array or object with `raw`.
 */
export function sanitizeSnapshot(raw: unknown, fallback: LayoutSnapshot): LayoutSnapshot {
  const source = isRecord(raw) ? raw : {};
  return {
    symbol: resolveStoredSymbol(source.symbol) ?? fallback.symbol,
    interval: oneOf(source.interval, INTERVALS, fallback.interval),
    chartType: oneOf(source.chartType, CHART_TYPES, fallback.chartType),
    showVolume: asBoolean(source.showVolume, fallback.showVolume),
    magnet: asBoolean(source.magnet, fallback.magnet),
    indicators: sanitizeIndicators(source.indicators) ?? fallback.indicators,
    drawingsBySymbol: isRecord(source.drawingsBySymbol)
      ? sanitizeDrawingsBySymbol(source.drawingsBySymbol)
      : fallback.drawingsBySymbol,
    drawingsVisible: asBoolean(source.drawingsVisible, fallback.drawingsVisible),
  };
}

/**
 * A most-recently-used symbol list from untrusted input: canonical tickers, unknown symbols and
 * repeats dropped, capped at MAX_RECENT_SYMBOLS. Not an array -> [].
 */
export function sanitizeRecentSymbols(raw: unknown): string[] {
  if (!Array.isArray(raw)) return [];
  const out: string[] = [];
  for (const candidate of raw) {
    if (out.length >= MAX_RECENT_SYMBOLS) break;
    const symbol = resolveStoredSymbol(candidate);
    if (symbol !== null && !out.includes(symbol)) out.push(symbol);
  }
  return out;
}
