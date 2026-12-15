/**
 * Chart engine contracts. The engine (src/chart/engine) is a framework-free canvas renderer;
 * React talks to it only through `ChartApi`.
 */
import type { Candle, Interval } from '../types';
import type { IndicatorInstance, IndicatorResult } from '../indicators/types';
import type { Drawing, DrawingChangeKind, DrawingStyle, DrawingTool } from './drawings/types';

export type ChartType = 'candles' | 'hollow' | 'bars' | 'line' | 'area';

export const CHART_TYPES: readonly ChartType[] = ['candles', 'hollow', 'bars', 'line', 'area'];

/**
 * How the pointer looks over the plot while no drawing tool is armed:
 *  - cross: dashed horizontal and vertical lines with price and time labels (the default)
 *  - horizontal / vertical: only that line, with its axis label
 *  - dot: a small dot at the pointer with both labels, no lines
 *  - arrow: the normal arrow pointer, no lines or labels
 *  - eraser: like arrow, and clicking a drawing removes it (locked drawings are kept)
 * Drawing tools, touch and the keyboard crosshair always use the full cross.
 */
export type CursorMode = 'cross' | 'horizontal' | 'vertical' | 'dot' | 'arrow' | 'eraser';

export const CURSOR_MODES: readonly CursorMode[] = ['cross', 'horizontal', 'vertical', 'dot', 'arrow', 'eraser'];

export const CHART_TYPE_LABELS: Record<ChartType, string> = {
  candles: 'Candles',
  hollow: 'Hollow candles',
  bars: 'OHLC bars',
  line: 'Line',
  area: 'Area',
};

/**
 * Colours of the parts of a candle, per direction. "up" is a bar that closed at or above its open.
 * Also used for OHLC bars (body colour) and the last-price line (body colour).
 */
export interface CandleColors {
  upBody: string;
  downBody: string;
  upBorder: string;
  downBorder: string;
  upWick: string;
  downWick: string;
}

/** The parts of a candle that can be coloured, in display order. */
export const CANDLE_PARTS = ['Body', 'Border', 'Wick'] as const;
export type CandlePart = (typeof CANDLE_PARTS)[number];

/** The candle colours `theme` paints with: its own `candles`, or every part in the up / down colour. */
export function candleColorsOf(theme: Pick<ChartTheme, 'up' | 'down' | 'candles'>): CandleColors {
  return (
    theme.candles ?? {
      upBody: theme.up,
      downBody: theme.down,
      upBorder: theme.up,
      downBorder: theme.down,
      upWick: theme.up,
      downWick: theme.down,
    }
  );
}

/**
 * The colour that stands for a direction where a candle has no room for its parts (thin and dense
 * bars, OHLC bars, the last-price line, volume): the body colour, or the border colour when the
 * body is transparent.
 */
export function candleAccent(colors: CandleColors, up: boolean): string {
  const body = up ? colors.upBody : colors.downBody;
  return body.trim().toLowerCase() === 'transparent' ? (up ? colors.upBorder : colors.downBorder) : body;
}

/** Resolved colours for the canvas. Built from CSS custom properties by src/chart/theme.ts. */
export interface ChartTheme {
  background: string;
  grid: string;
  axisText: string;
  axisLine: string;
  crosshair: string;
  labelBackground: string;
  labelText: string;
  up: string;
  down: string;
  volumeUp: string;
  volumeDown: string;
  line: string;
  areaTop: string;
  areaBottom: string;
  selection: string;
  /** Text colour for in-pane legends drawn on canvas (pane titles). */
  text: string;
  textMuted: string;
  fontFamily: string;
  monoFontFamily: string;
  /** User-chosen candle colours; when absent every part uses `up` / `down`. */
  candles?: CandleColors;
}

export interface ChartSeriesMeta {
  symbol: string;
  interval: Interval;
  pricePrecision: number;
  minTick: number;
}

/** An indicator ready to paint: its configuration, display names, and computed values. */
export interface ChartIndicator {
  instance: IndicatorInstance;
  shortName: string;
  placement: 'overlay' | 'pane';
  result: IndicatorResult;
}

/** A labelled horizontal marker owned by the app (open position, working order). Not user-editable. */
export interface PriceLine {
  id: string;
  price: number;
  color: string;
  /** Short text shown at the right edge, e.g. 'Long 10 @ 231.40' or 'Buy limit 5'. */
  label: string;
  lineStyle: 'solid' | 'dashed' | 'dotted';
}

/** Emitted as the crosshair moves; `null` when it leaves the chart. */
export interface CrosshairState {
  /** Index into the loaded candles of the bar under the crosshair. */
  index: number;
  candle: Candle;
  /** Close of the bar before `candle`, or null for the first bar. */
  prevClose: number | null;
  /** Price at the crosshair's vertical position (price pane only, else null). */
  price: number | null;
  /** One entry per visible indicator, in display order; values aligned with result.plots. */
  indicatorValues: { id: string; values: (number | null)[] }[];
}

export interface VisibleRange {
  /** Open time of the first / last visible bar. */
  from: number;
  to: number;
  /** Number of bars currently visible. */
  bars: number;
  /** True when the newest bar is on screen. */
  atRealtime: boolean;
}

/** Geometry of one pane in CSS px relative to the chart container's top-left. */
export interface PaneRect {
  /** 'price' for the main pane, otherwise the indicator instance id that owns the pane. */
  id: string;
  top: number;
  height: number;
}

/** Emitted whenever panes are added/removed or the chart resizes, so HTML legends can be positioned over panes. */
export interface ChartLayout {
  panes: PaneRect[];
  /** Width of the plot area (container width minus the price axis). */
  plotWidth: number;
  priceAxisWidth: number;
  timeAxisHeight: number;
}

export interface ChartEvents {
  layout: (layout: ChartLayout) => void;
  crosshair: (state: CrosshairState | null) => void;
  visibleRange: (range: VisibleRange) => void;
  /**
   * The user scrolled near the oldest loaded bar. The owner should fetch bars before
   * `oldestTime` and call `prependData`. Fired at most once per oldest bar.
   */
  needHistory: (oldestTime: number) => void;
  /** User changed drawings (one event per completed gesture). */
  drawingsChange: (drawings: Drawing[], change: { kind: DrawingChangeKind; id: string }) => void;
  drawingSelect: (id: string | null) => void;
  /** A drawing tool finished or was cancelled; the owner should set the tool back to 'cursor'. */
  toolDone: () => void;
  /** The zoom tool changed the visible time range (a deliberate view change, like a pan or pinch). */
  zoomArea: () => void;
}

export interface ChartOptions {
  theme: ChartTheme;
  chartType?: ChartType;
  showVolume?: boolean;
  magnet?: boolean;
  /** Default 'cross'. */
  cursorMode?: CursorMode;
  /** Accessible name for the focusable chart surface. */
  ariaLabel?: string;
}

/**
 * Imperative chart API implemented by `createChart(container, options)` in src/chart/index.ts.
 *
 * Input model the engine must implement on its canvas:
 *  - Mouse: drag = pan; wheel = zoom around the cursor (ctrl/⌘+wheel and trackpad pinch also zoom,
 *    horizontal wheel/trackpad swipe pans); drag on the price axis = scale price; drag on the time
 *    axis = zoom time; double-click price axis = back to auto-scale; double-click plot = reset view.
 *  - Touch: one-finger drag = pan; two-finger pinch = zoom; long-press (~350ms) = show crosshair
 *    and scrub while held.
 *  - Keyboard (when the chart surface has focus): ←/→ move the crosshair one bar (Shift = 10 bars),
 *    ↑/↓ move the crosshair price while a drawing tool is armed, +/- zoom, Home/End jump to the
 *    oldest/newest bar, Enter/Space place a drawing point at the crosshair, Escape cancels,
 *    Delete/Backspace removes the selected drawing, 0 or R resets the view.
 */
export interface ChartApi {
  /** Replace the series (new symbol or interval). Resets the viewport to the most recent bars. */
  setData(candles: readonly Candle[], meta: ChartSeriesMeta): void;
  /** Add older bars to the left without moving what the user is looking at. */
  prependData(candles: readonly Candle[]): void;
  /** Live tick: replaces the last bar if `candle.time` equals it, appends if newer. */
  updateLast(candle: Candle): void;
  /** Tell the engine a history request settled (so `needHistory` can fire again). `exhausted` = no older data exists. */
  historyLoaded(exhausted: boolean): void;

  setIndicators(indicators: readonly ChartIndicator[]): void;
  setChartType(type: ChartType): void;
  setShowVolume(show: boolean): void;
  setTheme(theme: ChartTheme): void;
  setPriceLines(lines: readonly PriceLine[]): void;

  setDrawings(drawings: readonly Drawing[]): void;
  setDrawingTool(tool: DrawingTool): void;
  setSelectedDrawing(id: string | null): void;
  setDrawingStyle(style: DrawingStyle): void;
  setMagnet(on: boolean): void;
  /** Stay in drawing mode: a finished drawing leaves its tool armed for the next one. */
  setKeepDrawingTool(on: boolean): void;
  /** Lock all drawings: they can be selected and deleted, but not moved or reshaped. */
  setDrawingsLocked(on: boolean): void;
  /** How the pointer looks over the plot while no drawing tool is armed. */
  setCursorMode(mode: CursorMode): void;

  /** Show bars whose open time is within [from, to] (clamped to loaded data), with auto price scale. */
  setVisibleTimeRange(from: number, to: number): void;
  getVisibleRange(): VisibleRange | null;
  getLayout(): ChartLayout | null;
  /** Zoom around the centre of the plot. factor > 1 zooms in. */
  zoomBy(factor: number): void;
  /** Positive = towards newer bars. */
  panBy(bars: number): void;
  /** Default view: newest bars at the default bar spacing, auto price scale. */
  resetView(): void;
  scrollToRealtime(): void;
  /** Fit every loaded bar in view. */
  fitAll(): void;

  on<K extends keyof ChartEvents>(event: K, handler: ChartEvents[K]): () => void;

  /** Re-measure the container. The engine also observes its container with ResizeObserver. */
  resize(): void;
  /** Move keyboard focus to the chart surface. */
  focus(): void;
  destroy(): void;
}
