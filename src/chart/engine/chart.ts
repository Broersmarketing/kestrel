/**
 * The chart engine: owns the data, the scales, the two canvases and the frame loop, and
 * implements ChartApi. Maths lives in the pure modules next to this file (timeScale, priceScale,
 * ticks, layout, extent), painting in ./render, gestures in ./input; this class wires them up.
 *
 * Frame model: every mutation only sets dirty flags and requests one animation frame. A frame
 *   1. steps kinetic scrolling,
 *   2. re-derives geometry if anything that affects it changed (`stale`): layout, visible bars,
 *      auto price ranges, price-axis width,
 *   3. repaints the base canvas if needed, and the overlay (crosshair) canvas if needed,
 *   4. emits events (layout, visibleRange, needHistory, crosshair) — last, so listeners that
 *      call back into the API never observe a half-updated frame.
 * Nothing is painted when nothing changed.
 */
import type { Candle } from '../../types';
import { INTERVAL_MS, isIntraday } from '../../types';
import { formatPrice } from '../../lib/format';
import type {
  ChartApi,
  ChartEvents,
  ChartIndicator,
  ChartLayout,
  ChartOptions,
  ChartSeriesMeta,
  ChartTheme,
  ChartType,
  CrosshairState,
  CursorMode,
  PriceLine,
  VisibleRange,
} from '../types';
import type {
  CoordSpace,
  Drawing,
  DrawingLayer,
  DrawingLayerHost,
  DrawingPoint,
  DrawingPointer,
  DrawingStyle,
  DrawingTool,
} from '../drawings/types';
import { autoScaleIndicator, autoScalePrice } from './autoRange';
import { buildCrosshairState, describeBar } from './crosshairState';
import type { ChartDom } from './dom';
import { createChartDom } from './dom';
import { Emitter } from './emitter';
import { emptyExtent } from './extent';
import type { InputTarget } from './input';
import { InputController } from './input';
import { kineticStep } from './kinetic';
import type { KeyActions } from './keyboard';
import { handleChartKey } from './keyboard';
import type { EngineLayout } from './layout';
import {
  MIN_PRICE_AXIS_WIDTH,
  PRICE_PANE_ID,
  computeLayout,
  hitTest,
  layoutsEqual,
  paneAt,
  priceAxisWidthFor,
  toPublicLayout,
} from './layout';
import { clamp } from './math';
import {
  cancelFrame,
  context2d,
  nowMs,
  prefersReducedMotion,
  readDevicePixelRatio,
  requestFrame,
  watchDevicePixelRatio,
} from './platform';
import { PriceScale } from './priceScale';
import type { Pane, Scene, SceneScratch } from './scene';
import { paintBase, paintOverlay } from './scene';
import { TimeScale, lowerBoundTime } from './timeScale';
import { computeTimeWeights } from './ticks';
import type { RenderContext } from './render/context';
import { AXIS_FONT_PX, axisFont, textWidth, uiFont } from './render/context';

/** Things the engine needs injected (keeps this file free of a hard dependency on the drawing layer). */
export interface ChartEngineDeps {
  createDrawingLayer(host: DrawingLayerHost): DrawingLayer;
}

/** needHistory fires when fewer than this many bars remain left of the viewport. */
export const HISTORY_THRESHOLD_BARS = 30;
/** Eraser pointer (black on a white outline, readable on both themes); hotspot at the eraser's tip. */
const ERASER_CURSOR = `url("data:image/svg+xml,${encodeURIComponent(
  "<svg xmlns='http://www.w3.org/2000/svg' width='24' height='24' viewBox='0 0 24 24' fill='none' stroke-linecap='round' stroke-linejoin='round'><path d='M8.5 20.5h11M3.9 15.4l9.8-9.8a2 2 0 012.8 0l3.3 3.3a2 2 0 010 2.8L11.6 20H8.5l-4.6-4.6z' stroke='white' stroke-width='4'/><path d='M8.5 20.5h11M3.9 15.4l9.8-9.8a2 2 0 012.8 0l3.3 3.3a2 2 0 010 2.8L11.6 20H8.5l-4.6-4.6zM9 10.3l5.6 5.6' stroke='black' stroke-width='1.6'/></svg>",
)}") 5 18, auto`;

/** Debounce for keyboard-crosshair announcements. */
export const ANNOUNCE_DELAY_MS = 150;

const DEFAULT_META: ChartSeriesMeta = { symbol: '', interval: '1D', pricePrecision: 2, minTick: 0.01 };

type ViewRequest = { kind: 'reset' } | { kind: 'fit' } | { kind: 'range'; from: number; to: number };

interface Crosshair {
  source: 'pointer' | 'touch' | 'keyboard';
  /** Pointer position in container px (pointer / touch sources). */
  x: number;
  y: number;
  /** Bar under the crosshair. Derived from `x` for pointer sources, authoritative for keyboard. */
  index: number;
  /** Pane under the pointer (-1 = none). Always 0 for keyboard. */
  pane: number;
  /** Price of the horizontal line (keyboard source only). */
  price: number;
}

function rangesEqual(a: VisibleRange | null, b: VisibleRange | null): boolean {
  if (a === b) return true;
  if (!a || !b) return false;
  return a.from === b.from && a.to === b.to && a.bars === b.bars && a.atRealtime === b.atRealtime;
}

class ChartEngine implements ChartApi {
  private readonly dom: ChartDom;
  private readonly baseCtx: CanvasRenderingContext2D | null;
  private readonly overlayCtx: CanvasRenderingContext2D | null;
  private readonly baseRc: RenderContext | null;
  private readonly overlayRc: RenderContext | null;
  private readonly input: InputController;
  private readonly layer: DrawingLayer;
  private readonly emitter = new Emitter();
  private readonly keyActions: KeyActions;
  private readonly ts = new TimeScale();
  private readonly pricePane: Pane;
  private readonly coordSpace: CoordSpace;
  private readonly extent = emptyExtent();
  private resizeObserver: ResizeObserver | null = null;
  private unwatchDpr: (() => void) | null = null;

  private theme: ChartTheme;
  private chartType: ChartType;
  private showVolume: boolean;
  private magnet: boolean;
  private cursorMode: CursorMode;

  private candles: Candle[] = [];
  private weights: number[] = [];
  private meta: ChartSeriesMeta = DEFAULT_META;
  private utcCalendar = true;
  /** Visible indicators in display order. */
  private indicators: ChartIndicator[] = [];
  private overlays: ChartIndicator[] = [];
  private panes: Pane[];
  private paneIds: string[] = [];
  private indicatorVersion = 0;
  private priceLines: PriceLine[] = [];

  private width = 0;
  private height = 0;
  private dpr = 1;
  private canvasSizeDirty = true;
  private axisWidth = MIN_PRICE_AXIS_WIDTH;
  private charWidth = 0;
  private layout: EngineLayout;
  private first = 0;
  private last = -1;
  private pendingView: ViewRequest | null = null;
  private readonly scratch: SceneScratch = { timeTicks: [], tickXs: [], markerYs: [] };

  private stale = true;
  private baseDirty = true;
  private overlayDirty = true;
  private framePending = false;
  private frameHandle = 0;
  private destroyed = false;

  private cross: Crosshair | null = null;
  private crossDirty = false;
  private emittedCross: { index: number; price: number | null; candle: Candle; version: number } | null = null;
  private emittedLayout: ChartLayout | null = null;
  private emittedRange: VisibleRange | null = null;

  private historyPending = false;
  private historyExhausted = false;
  private historyCheck = false;
  private historyRequestedFor: number | null = null;

  private flingVelocity = 0;
  private flingTime = 0;
  private announceTimer: ReturnType<typeof setTimeout> | null = null;

  constructor(container: HTMLElement, options: ChartOptions, deps: ChartEngineDeps) {
    this.theme = options.theme;
    this.chartType = options.chartType ?? 'candles';
    this.showVolume = options.showVolume ?? true;
    this.magnet = options.magnet ?? false;
    this.cursorMode = options.cursorMode ?? 'cross';

    this.dom = createChartDom(container, options.ariaLabel ?? 'Price chart');
    this.baseCtx = context2d(this.dom.base);
    this.overlayCtx = context2d(this.dom.overlay);
    this.baseRc = this.baseCtx ? { ctx: this.baseCtx, dpr: 1, theme: this.theme } : null;
    this.overlayRc = this.overlayCtx ? { ctx: this.overlayCtx, dpr: 1, theme: this.theme } : null;

    this.pricePane = {
      id: PRICE_PANE_ID,
      scale: new PriceScale(),
      indicator: null,
      precision: this.meta.pricePrecision,
      top: 0,
      height: 0,
      tickYs: [],
      tickLabels: [],
    };
    this.panes = [this.pricePane];
    this.layout = computeLayout(0, 0, this.paneIds, this.axisWidth);
    this.coordSpace = this.createCoordSpace();
    this.keyActions = this.createKeyActions();
    this.layer = deps.createDrawingLayer(this.createLayerHost());
    this.layer.setEraser(this.cursorMode === 'eraser');
    this.input = new InputController(this.dom.root, this.createInputTarget());

    if (typeof ResizeObserver !== 'undefined') {
      this.resizeObserver = new ResizeObserver(() => this.resize());
      this.resizeObserver.observe(this.dom.root);
    }
    this.measure();
    this.watchDpr();
    this.invalidate();
  }

  /* ------------------------------------------------------------------ data */

  setData(candles: readonly Candle[], meta: ChartSeriesMeta): void {
    if (this.destroyed) return;
    this.flingVelocity = 0;
    // A measurement gives the change and the bars of the symbol it was made on.
    if (meta.symbol !== this.meta.symbol) this.layer.clearMeasurement();
    this.candles = candles.slice();
    this.meta = { ...meta };
    this.utcCalendar = !isIntraday(meta.interval);
    computeTimeWeights(this.candles, this.utcCalendar, this.weights);
    this.ts.setData(this.candles, INTERVAL_MS[meta.interval]);
    for (const pane of this.panes) pane.scale.resetAuto();
    this.refreshPrecision();
    this.pendingView = { kind: 'reset' };
    this.axisWidth = MIN_PRICE_AXIS_WIDTH;
    this.historyPending = false;
    this.historyExhausted = false;
    this.historyRequestedFor = null;
    this.historyCheck = true;
    this.emittedRange = null;
    if (this.cross && this.cross.source === 'keyboard') this.cross = null;
    this.crossDirty = true;
    this.markStale();
  }

  prependData(candles: readonly Candle[]): void {
    if (this.destroyed || candles.length === 0) return;
    const wasEmpty = this.candles.length === 0;
    // Keep only bars strictly older than what is loaded, so an overlapping page cannot corrupt order.
    let end = candles.length;
    if (!wasEmpty) {
      const oldest = this.candles[0].time;
      while (end > 0 && candles[end - 1].time >= oldest) end--;
    }
    if (end === 0) return;
    const added = candles.slice(0, end);
    this.candles = added.concat(this.candles);
    computeTimeWeights(this.candles, this.utcCalendar, this.weights);
    this.ts.setData(this.candles, INTERVAL_MS[this.meta.interval]);
    this.ts.notifyPrepended();
    if (wasEmpty) this.pendingView = { kind: 'reset' };
    if (this.cross && this.cross.source === 'keyboard') this.cross.index += added.length;
    this.historyCheck = true;
    this.crossDirty = true;
    this.markStale();
  }

  updateLast(candle: Candle): void {
    if (this.destroyed) return;
    const n = this.candles.length;
    if (n === 0) {
      this.candles.push(candle);
      computeTimeWeights(this.candles, this.utcCalendar, this.weights);
      this.ts.setData(this.candles, INTERVAL_MS[this.meta.interval]);
      this.pendingView = { kind: 'reset' };
    } else {
      const lastTime = this.candles[n - 1].time;
      if (candle.time === lastTime) {
        this.candles[n - 1] = candle;
      } else if (candle.time > lastTime) {
        const pinned = this.ts.isAtRealtime();
        this.candles.push(candle);
        computeTimeWeights(this.candles, this.utcCalendar, this.weights, n);
        this.ts.notifyAppended(1, pinned);
      } else {
        return; // a tick older than the newest bar is stale: ignore it
      }
    }
    this.crossDirty = true;
    this.markStale();
  }

  historyLoaded(exhausted: boolean): void {
    if (this.destroyed) return;
    this.historyPending = false;
    this.historyExhausted = exhausted;
    // Re-check straight away only if the request actually produced older bars; otherwise wait for
    // the next viewport change so a failing loader cannot be asked in a tight loop.
    if (!exhausted && this.candles.length > 0 && this.candles[0].time !== this.historyRequestedFor) {
      this.historyCheck = true;
    }
    this.invalidate();
  }

  setIndicators(indicators: readonly ChartIndicator[]): void {
    if (this.destroyed) return;
    const visible = indicators.filter((ind) => ind.instance.visible !== false);
    const previous = new Map<string, Pane>();
    for (let i = 1; i < this.panes.length; i++) previous.set(this.panes[i].id, this.panes[i]);

    this.indicators = visible;
    this.overlays = visible.filter((ind) => ind.placement === 'overlay');
    this.panes = [this.pricePane];
    for (const ind of visible) {
      if (ind.placement !== 'pane') continue;
      const old = previous.get(ind.instance.id);
      this.panes.push({
        id: ind.instance.id,
        scale: old ? old.scale : new PriceScale(),
        indicator: ind,
        precision: this.meta.pricePrecision,
        top: old ? old.top : 0,
        height: old ? old.height : 0,
        tickYs: [],
        tickLabels: [],
      });
    }
    this.paneIds = this.panes.slice(1).map((p) => p.id);
    this.refreshPrecision();
    this.indicatorVersion++;
    this.crossDirty = true;
    this.markStale();
  }

  setChartType(type: ChartType): void {
    if (this.destroyed || type === this.chartType) return;
    this.chartType = type;
    this.markStale();
  }

  setShowVolume(show: boolean): void {
    if (this.destroyed || show === this.showVolume) return;
    this.showVolume = show;
    this.markStale();
  }

  setTheme(theme: ChartTheme): void {
    if (this.destroyed) return;
    this.theme = theme;
    if (this.baseRc) this.baseRc.theme = theme;
    if (this.overlayRc) this.overlayRc.theme = theme;
    this.charWidth = 0; // the font may have changed
    this.markStale();
  }

  setPriceLines(lines: readonly PriceLine[]): void {
    if (this.destroyed) return;
    this.priceLines = lines.slice();
    this.markBase();
  }

  /* -------------------------------------------------------------- drawings */

  setDrawings(drawings: readonly Drawing[]): void {
    if (this.destroyed) return;
    this.layer.setDrawings(drawings);
    this.markBase();
  }

  setDrawingTool(tool: DrawingTool): void {
    if (this.destroyed) return;
    this.layer.setTool(tool);
    this.markBase();
  }

  setSelectedDrawing(id: string | null): void {
    if (this.destroyed) return;
    this.layer.setSelected(id);
    this.markBase();
  }

  setDrawingStyle(style: DrawingStyle): void {
    if (this.destroyed) return;
    this.layer.setDefaultStyle(style);
    this.markBase();
  }

  setMagnet(on: boolean): void {
    this.magnet = on;
  }

  setKeepDrawingTool(on: boolean): void {
    if (this.destroyed) return;
    this.layer.setKeepTool(on);
  }

  setDrawingsLocked(on: boolean): void {
    if (this.destroyed) return;
    this.layer.setLockAll(on);
    this.markBase();
  }

  setCursorMode(mode: CursorMode): void {
    if (this.destroyed || mode === this.cursorMode) return;
    this.cursorMode = mode;
    this.layer.setEraser(mode === 'eraser');
    this.markOverlay();
  }

  /** The cursor mode in effect: drawing tools, touch and the keyboard crosshair always get the full cross. */
  private effectiveCursorMode(source: Crosshair['source'] | null): CursorMode {
    if (this.layer.getTool() !== 'cursor' || source === 'touch' || source === 'keyboard') return 'cross';
    return this.cursorMode;
  }

  /* ------------------------------------------------------------------ view */

  setVisibleTimeRange(from: number, to: number): void {
    if (this.destroyed || !Number.isFinite(from) || !Number.isFinite(to)) return;
    this.flingVelocity = 0;
    this.pendingView = { kind: 'range', from: Math.min(from, to), to: Math.max(from, to) };
    this.markStale();
  }

  getVisibleRange(): VisibleRange | null {
    if (this.destroyed) return null;
    this.ensurePrepared();
    return this.computeVisibleRange();
  }

  getLayout(): ChartLayout | null {
    if (this.destroyed) return null;
    this.ensurePrepared();
    return this.width > 0 && this.height > 0 ? toPublicLayout(this.layout) : null;
  }

  zoomBy(factor: number): void {
    if (this.destroyed) return;
    this.ensurePrepared();
    this.flingVelocity = 0;
    this.ts.zoomAt(this.layout.plotWidth / 2, factor);
    this.markStale();
  }

  panBy(bars: number): void {
    if (this.destroyed) return;
    this.ensurePrepared();
    this.flingVelocity = 0;
    this.ts.scrollBars(bars);
    this.markStale();
  }

  resetView(): void {
    if (this.destroyed) return;
    this.flingVelocity = 0;
    this.pendingView = { kind: 'reset' };
    this.markStale();
  }

  scrollToRealtime(): void {
    if (this.destroyed) return;
    this.ensurePrepared();
    this.flingVelocity = 0;
    this.ts.scrollToRealtime();
    this.markStale();
  }

  fitAll(): void {
    if (this.destroyed) return;
    this.flingVelocity = 0;
    this.pendingView = { kind: 'fit' };
    this.markStale();
  }

  on<K extends keyof ChartEvents>(event: K, handler: ChartEvents[K]): () => void {
    const off = this.emitter.on(event, handler);
    // A history request that came due while nobody was listening stays queued (historyCheck);
    // deliver it to the first listener instead of waiting for the next viewport change.
    if (event === 'needHistory' && this.historyCheck) this.invalidate();
    return off;
  }

  resize(): void {
    if (this.destroyed) return;
    if (this.measure()) this.markStale();
  }

  focus(): void {
    if (this.destroyed) return;
    this.dom.root.focus({ preventScroll: true });
  }

  destroy(): void {
    if (this.destroyed) return;
    this.destroyed = true;
    if (this.framePending) cancelFrame(this.frameHandle);
    this.framePending = false;
    if (this.announceTimer !== null) clearTimeout(this.announceTimer);
    this.announceTimer = null;
    this.flingVelocity = 0;
    this.resizeObserver?.disconnect();
    this.resizeObserver = null;
    this.unwatchDpr?.();
    this.unwatchDpr = null;
    this.input.destroy();
    this.emitter.clear();
    this.dom.destroy();
    this.candles = [];
    this.weights = [];
    this.cross = null;
  }

  /* ------------------------------------------------------------ scheduling */

  private invalidate(): void {
    if (this.framePending || this.destroyed) return;
    this.framePending = true;
    this.frameHandle = requestFrame(this.frame);
  }

  private markStale(): void {
    this.stale = true;
    this.invalidate();
  }

  private markBase(): void {
    this.baseDirty = true;
    this.invalidate();
  }

  private markOverlay(): void {
    this.overlayDirty = true;
    this.invalidate();
  }

  private ensurePrepared(): void {
    if (this.stale) {
      this.prepare();
      this.baseDirty = true;
      this.invalidate();
    }
  }

  /**
   * Apply a queued view request (reset / fit / range) now, so that a gesture arriving before the
   * next frame builds on it instead of being overwritten by it.
   */
  private flushPendingView(): void {
    if (this.pendingView) this.ensurePrepared();
  }

  private readonly frame = (): void => {
    this.framePending = false;
    if (this.destroyed) return;
    this.stepFling();
    if (this.stale) {
      this.prepare();
      this.baseDirty = true;
    }
    if (this.canvasSizeDirty) {
      this.applyCanvasSize();
      this.baseDirty = true;
    }
    if (this.baseDirty) {
      this.baseDirty = false;
      this.overlayDirty = true;
      this.drawBase();
    }
    if (this.overlayDirty) {
      this.overlayDirty = false;
      this.drawOverlay();
    }
    this.emitFrameEvents();
    if (this.flingVelocity !== 0) this.invalidate();
  };

  private stepFling(): void {
    if (this.flingVelocity === 0) return;
    const now = nowMs();
    const dt = Math.min(64, now - this.flingTime);
    this.flingTime = now;
    const step = kineticStep(this.flingVelocity, dt);
    this.flingVelocity = step.velocity;
    if (step.dx === 0) return;
    if (this.ts.scrollPx(step.dx)) this.stale = true;
    else this.flingVelocity = 0; // hit a scroll limit
  }

  /* --------------------------------------------------------------- sizing */

  /** Read the container size and pixel ratio. Returns true if anything changed. */
  private measure(): boolean {
    const root = this.dom.root;
    const w = Math.max(0, Math.floor(root.clientWidth || 0));
    const h = Math.max(0, Math.floor(root.clientHeight || 0));
    const dpr = readDevicePixelRatio();
    if (w === this.width && h === this.height && dpr === this.dpr) return false;
    this.width = w;
    this.height = h;
    this.dpr = dpr;
    this.canvasSizeDirty = true;
    return true;
  }

  /** Resize the canvases. Done inside the frame so the cleared canvas is repainted immediately. */
  private applyCanvasSize(): void {
    this.canvasSizeDirty = false;
    const { width, height, dpr } = this;
    for (const canvas of [this.dom.base, this.dom.overlay]) {
      const pw = Math.round(width * dpr);
      const ph = Math.round(height * dpr);
      if (canvas.width !== pw) canvas.width = pw;
      if (canvas.height !== ph) canvas.height = ph;
      canvas.style.width = `${width}px`;
      canvas.style.height = `${height}px`;
    }
    if (this.baseRc) this.baseRc.dpr = dpr;
    if (this.overlayRc) this.overlayRc.dpr = dpr;
  }

  /** Re-measure when the device pixel ratio changes (zoom, moving between monitors). */
  private watchDpr(): void {
    this.unwatchDpr = watchDevicePixelRatio(() => {
      if (this.destroyed) return;
      this.resize();
      this.watchDpr();
    });
  }

  /* ------------------------------------------------------------- geometry */

  private refreshPrecision(): void {
    for (const pane of this.panes) {
      pane.precision = pane.indicator?.result.precision ?? this.meta.pricePrecision;
    }
  }

  private clampIndex(index: number): number {
    return clamp(index, 0, Math.max(0, this.candles.length - 1));
  }

  /**
   * Derive everything that depends on data + size + scroll state. At most two passes: the
   * price-axis width depends on the price range, which depends on the visible bars, which depend
   * on the plot width, which depends on the price-axis width.
   */
  private prepare(): void {
    this.stale = false;
    const n = this.candles.length;
    let applied = false;
    for (let pass = 0; pass < 2; pass++) {
      const layout = computeLayout(this.width, this.height, this.paneIds, this.axisWidth);
      this.layout = layout;
      this.ts.setWidth(layout.plotWidth);
      for (let i = 0; i < this.panes.length; i++) {
        const pane = this.panes[i];
        const rect = layout.panes[i];
        pane.top = rect.top;
        pane.height = rect.height;
        pane.scale.setHeight(rect.height);
      }
      if (this.pendingView && n > 0 && layout.plotWidth > 0) {
        this.applyView(this.pendingView);
        applied = true;
      }
      this.first = this.ts.firstVisible();
      this.last = this.ts.lastVisible();
      this.autoScale();
      const wanted = this.measureAxisWidth();
      if (wanted === this.axisWidth || pass === 1) break;
      this.axisWidth = wanted;
    }
    if (applied || n === 0) this.pendingView = null;

    const cross = this.cross;
    if (cross) {
      if (n === 0) {
        this.cross = null;
      } else if (cross.source === 'keyboard') {
        cross.index = this.clampIndex(cross.index);
      } else {
        cross.index = this.clampIndex(this.ts.barIndexAt(cross.x));
        cross.pane = paneAt(this.layout, cross.y);
      }
      this.crossDirty = true;
    }
  }

  private applyView(view: ViewRequest): void {
    const n = this.candles.length;
    switch (view.kind) {
      case 'reset':
        this.ts.reset();
        for (const pane of this.panes) pane.scale.resetAuto();
        break;
      case 'fit':
        this.ts.fitIndices(0, n - 1, 1);
        this.pricePane.scale.resetAuto();
        break;
      case 'range': {
        // First bar at/after `from`, last bar at/before `to`, both clamped to the loaded data.
        const a = clamp(lowerBoundTime(this.candles, view.from), 0, n - 1);
        const b = clamp(lowerBoundTime(this.candles, view.to + 1) - 1, a, n - 1);
        this.ts.fitIndices(a, b, 0);
        this.pricePane.scale.resetAuto();
        break;
      }
    }
  }

  private autoScale(): void {
    const n = this.candles.length;
    const { first, last } = this;
    autoScalePrice(
      this.pricePane.scale,
      {
        candles: this.candles,
        first,
        last,
        overlays: this.overlays,
        closeOnly: this.chartType === 'line' || this.chartType === 'area',
        showVolume: this.showVolume,
        minTick: this.meta.minTick,
      },
      this.extent,
    );
    for (let i = 1; i < this.panes.length; i++) {
      const pane = this.panes[i];
      if (pane.indicator) autoScaleIndicator(pane.scale, pane.indicator.result, n, first, last, this.extent);
    }
  }

  /**
   * Width the price axis needs for the widest label currently possible. Labels are monospace, so
   * the width is the character count times one measured digit. Grows immediately but only shrinks
   * when clearly narrower, so the plot does not jitter when a label gains or loses a digit.
   */
  private measureAxisWidth(): number {
    const ctx = this.baseCtx;
    if (!ctx) return this.axisWidth;
    if (!(this.charWidth > 0)) {
      ctx.font = axisFont(this.theme);
      this.charWidth = textWidth(ctx, '0000000000') / 10 || AXIS_FONT_PX * 0.62;
    }
    let chars = 0;
    for (const pane of this.panes) {
      chars = Math.max(
        chars,
        formatPrice(pane.scale.max, pane.precision).length,
        formatPrice(pane.scale.min, pane.precision).length,
      );
    }
    const wanted = priceAxisWidthFor(chars * this.charWidth);
    return wanted > this.axisWidth || wanted <= this.axisWidth - 8 ? wanted : this.axisWidth;
  }

  private computeVisibleRange(): VisibleRange | null {
    const n = this.candles.length;
    if (n === 0 || this.layout.plotWidth <= 0 || this.last < this.first) return null;
    return {
      from: this.candles[this.first].time,
      to: this.candles[this.last].time,
      bars: this.last - this.first + 1,
      atRealtime: this.last === n - 1,
    };
  }

  /* -------------------------------------------------------------- painting */

  /** Snapshot of everything the painters need for this frame. */
  private scene(): Scene {
    return {
      width: this.width,
      height: this.height,
      theme: this.theme,
      layout: this.layout,
      ts: this.ts,
      candles: this.candles,
      weights: this.weights,
      utcCalendar: this.utcCalendar,
      interval: this.meta.interval,
      pricePrecision: this.meta.pricePrecision,
      first: this.first,
      last: this.last,
      panes: this.panes,
      overlays: this.overlays,
      priceLines: this.priceLines,
      chartType: this.chartType,
      showVolume: this.showVolume,
      drawDrawings: (ctx) => this.layer.render(ctx),
    };
  }

  /** Container y of the crosshair's horizontal line, or null when it is not inside a pane. */
  private crosshairY(cross: Crosshair): number | null {
    const pane = this.panes[cross.pane];
    if (!pane || pane.height <= 0) return null;
    const y = cross.source === 'keyboard' ? pane.top + pane.scale.valueToY(cross.price) : cross.y;
    return y >= pane.top && y <= pane.top + pane.height ? y : null;
  }

  private drawBase(): void {
    if (this.baseRc) paintBase(this.baseRc, this.scene(), this.scratch);
  }

  private drawOverlay(): void {
    if (!this.overlayRc) return;
    const cross = this.cross;
    paintOverlay(
      this.overlayRc,
      this.scene(),
      cross
        ? {
            index: cross.index,
            pane: cross.pane,
            y: this.crosshairY(cross),
            mode: this.effectiveCursorMode(cross.source),
            pointerX: cross.source === 'keyboard' ? null : cross.x,
          }
        : null,
    );
  }

  /* ---------------------------------------------------------------- events */

  /**
   * Emit whatever changed this frame. Every payload is computed before the first listener runs,
   * because a listener may call back into the API and change the state the payloads are read from.
   */
  private emitFrameEvents(): void {
    let layout: ChartLayout | null = null;
    if (!layoutsEqual(this.emittedLayout, this.layout)) {
      this.emittedLayout = toPublicLayout(this.layout);
      layout = toPublicLayout(this.layout);
    }

    const range = this.computeVisibleRange();
    const rangeChanged = !rangesEqual(range, this.emittedRange);
    if (rangeChanged) {
      this.emittedRange = range;
      if (range) this.historyCheck = true;
    }

    let historyBefore: number | null = null;
    if (this.historyCheck && this.emitter.has('needHistory')) {
      this.historyCheck = false;
      if (range && !this.historyPending && !this.historyExhausted && this.first < HISTORY_THRESHOLD_BARS) {
        historyBefore = this.candles[0].time;
        this.historyPending = true;
        this.historyRequestedFor = historyBefore;
      }
    }

    let crosshair: { state: CrosshairState | null } | null = null;
    if (this.crossDirty) {
      this.crossDirty = false;
      crosshair = this.crosshairEvent();
    }

    if (layout) this.emitter.emit('layout', layout);
    if (rangeChanged && range) this.emitter.emit('visibleRange', range);
    if (historyBefore !== null) this.emitter.emit('needHistory', historyBefore);
    if (crosshair) this.emitter.emit('crosshair', crosshair.state);
  }

  /** The crosshair event to emit, or null when nothing a listener can observe has changed. */
  private crosshairEvent(): { state: CrosshairState | null } | null {
    const cross = this.cross;
    const candle = cross ? this.candles[cross.index] : undefined;
    if (!cross || !candle) {
      if (!this.emittedCross) return null;
      this.emittedCross = null;
      return { state: null };
    }
    let price: number | null = null;
    if (cross.pane === 0) {
      const y = this.crosshairY(cross);
      if (y !== null) price = this.pricePane.scale.yToValue(y - this.pricePane.top);
    }
    const prev = this.emittedCross;
    if (
      prev &&
      prev.index === cross.index &&
      prev.price === price &&
      prev.candle === candle &&
      prev.version === this.indicatorVersion
    ) {
      return null;
    }
    const state = buildCrosshairState(this.candles, cross.index, price, this.indicators);
    if (!state) return null;
    this.emittedCross = { index: cross.index, price, candle, version: this.indicatorVersion };
    return { state };
  }

  /* -------------------------------------------------------------- crosshair */

  private showPointerCrosshair(x: number, y: number, source: 'pointer' | 'touch'): void {
    const n = this.candles.length;
    if (n === 0) {
      this.hidePointerCrosshair();
      return;
    }
    const prev = this.cross;
    if (prev && prev.source === source && prev.x === x && prev.y === y) return;
    this.cross = {
      source,
      x,
      y,
      index: this.clampIndex(this.ts.barIndexAt(x)),
      pane: paneAt(this.layout, y),
      price: 0,
    };
    this.crossDirty = true;
    this.markOverlay();
  }

  private hidePointerCrosshair(): void {
    if (!this.cross || this.cross.source === 'keyboard') return;
    this.cross = null;
    this.crossDirty = true;
    this.markOverlay();
  }

  private hideKeyboardCrosshair(): boolean {
    if (!this.cross || this.cross.source !== 'keyboard') return false;
    this.cross = null;
    this.crossDirty = true;
    this.markOverlay();
    return true;
  }

  /**
   * Make sure a keyboard crosshair exists. A pointer crosshair is taken over where it is;
   * otherwise it starts on the newest visible bar at that bar's close.
   * Returns true if one had to be created.
   */
  private ensureKeyboardCrosshair(): boolean {
    const cross = this.cross;
    if (cross && cross.source === 'keyboard') return false;
    const index = this.clampIndex(cross ? cross.index : this.last);
    this.cross = { source: 'keyboard', x: 0, y: 0, index, pane: 0, price: this.candles[index].close };
    return true;
  }

  /**
   * Scroll the minimum amount needed to bring bar `index` fully into the plot.
   * Returns true if the view moved.
   */
  private revealIndex(index: number): boolean {
    const ts = this.ts;
    const half = ts.barSpacing / 2;
    const pad = Math.min(ts.width / 4, ts.barSpacing * 2);
    const x = ts.indexToX(index);
    if (x - half < 0) return ts.scrollPx(half + pad - x);
    if (x + half > ts.width) return ts.scrollPx(ts.width - half - pad - x);
    return false;
  }

  private toolArmed(): boolean {
    return this.layer.getTool() !== 'cursor' || this.layer.isBusy();
  }

  /**
   * Repaint, announce and (while drawing) let the layer's preview follow the keyboard crosshair.
   * `scrolled` says whether the view moved too (then the series must be repainted, not just the
   * overlay).
   */
  private keyboardCrosshairMoved(scrolled: boolean): void {
    const cross = this.cross;
    if (!cross) return;
    this.flingVelocity = 0;
    if (scrolled) this.stale = true;
    this.overlayDirty = true;
    this.crossDirty = true;
    this.announce();
    if (this.toolArmed()) {
      const p = this.keyboardPointer(false);
      if (p) this.layer.pointerMove(p);
    }
    this.invalidate();
  }

  /** The keyboard crosshair as a drawing-layer pointer (price-pane plot coordinates). */
  private keyboardPointer(shiftKey: boolean): DrawingPointer | null {
    const cross = this.cross;
    if (!cross || cross.source !== 'keyboard') return null;
    this.ensurePrepared();
    return {
      x: this.ts.indexToX(cross.index),
      y: this.pricePane.scale.valueToY(cross.price),
      pointerType: 'mouse',
      shiftKey,
    };
  }

  private moveCrosshairBars(delta: number): void {
    this.ensurePrepared();
    // With no crosshair on screen the first press only shows it (on the newest visible bar), so
    // that bar is announced too. A crosshair taken over from the pointer moves straight away.
    const appeared = this.cross === null;
    this.ensureKeyboardCrosshair();
    const cross = this.cross;
    if (!cross) return;
    if (!appeared) {
      cross.index = this.clampIndex(cross.index + delta);
      // While drawing, the price is the user's to set; otherwise the line tracks each bar's close.
      if (!this.toolArmed()) cross.price = this.candles[cross.index].close;
    }
    this.keyboardCrosshairMoved(this.revealIndex(cross.index));
  }

  private moveCrosshairPrice(direction: 1 | -1, big: boolean): void {
    this.ensurePrepared();
    this.ensureKeyboardCrosshair();
    const cross = this.cross;
    const pane = this.pricePane;
    if (!cross || pane.height <= 0) return;
    const step = Math.max(2, Math.round(pane.height / 100)) * (big ? 10 : 1);
    const y = clamp(pane.scale.valueToY(cross.price) - direction * step, 0, pane.height);
    cross.price = pane.scale.yToValue(y);
    this.keyboardCrosshairMoved(false);
  }

  private jumpToBar(index: number, toNewest: boolean): void {
    this.ensurePrepared();
    this.ensureKeyboardCrosshair();
    const cross = this.cross;
    if (!cross) return;
    cross.index = this.clampIndex(index);
    if (!this.toolArmed()) cross.price = this.candles[cross.index].close;
    let scrolled = true;
    if (toNewest) {
      this.ts.scrollToRealtime();
      // Zoomed far in on a narrow plot the default right margin can push the newest bar partly
      // off the left edge; bring it wholly into view.
      this.revealIndex(cross.index);
    } else {
      scrolled = this.revealIndex(cross.index);
    }
    this.keyboardCrosshairMoved(scrolled);
  }

  /** Enter / Space: a click at the keyboard crosshair, delivered to the drawing layer. */
  private activateAtCrosshair(shiftKey: boolean): void {
    this.ensurePrepared();
    if (this.ensureKeyboardCrosshair()) {
      const cross = this.cross;
      this.keyboardCrosshairMoved(cross ? this.revealIndex(cross.index) : false);
      return;
    }
    const p = this.keyboardPointer(shiftKey);
    if (!p) return;
    this.layer.pointerMove(p);
    this.layer.pointerDown(p);
    this.layer.pointerUp(p);
    this.markBase();
  }

  private announce(): void {
    if (this.announceTimer !== null) clearTimeout(this.announceTimer);
    this.announceTimer = setTimeout(() => {
      this.announceTimer = null;
      const cross = this.cross;
      const candle = cross ? this.candles[cross.index] : undefined;
      if (this.destroyed || !candle) return;
      this.dom.live.textContent = describeBar(candle, this.meta.interval, this.meta.pricePrecision);
    }, ANNOUNCE_DELAY_MS);
  }

  /* -------------------------------------------------------------- keyboard */

  private createKeyActions(): KeyActions {
    return {
      hasData: () => this.candles.length > 0,
      drawingWantsKeys: () => this.layer.getSelected() !== null || this.toolArmed() || this.layer.hasMeasurement(),
      toolArmed: () => this.toolArmed(),
      drawingKey: (key) => {
        const used = this.layer.keyDown(key);
        if (used) this.markBase();
        return used;
      },
      moveCrosshairBars: (delta) => this.moveCrosshairBars(delta),
      moveCrosshairPrice: (direction, big) => this.moveCrosshairPrice(direction, big),
      zoom: (factor) => this.keyZoom(factor),
      jumpTo: (end) => this.jumpToBar(end === 'oldest' ? 0 : this.candles.length - 1, end === 'newest'),
      activate: (shiftKey) => this.activateAtCrosshair(shiftKey),
      hideCrosshair: () => this.hideKeyboardCrosshair(),
      resetView: () => this.resetView(),
    };
  }

  /** Keyboard zoom: about the keyboard crosshair when it is on screen, else the plot centre. */
  private keyZoom(factor: number): void {
    this.ensurePrepared();
    this.flingVelocity = 0;
    const plotW = this.layout.plotWidth;
    let anchor = plotW / 2;
    const cross = this.cross;
    if (cross && cross.source === 'keyboard') {
      const x = this.ts.indexToX(cross.index);
      if (x >= 0 && x <= plotW) anchor = x;
    }
    this.ts.zoomAt(anchor, factor);
    this.markStale();
  }

  /* ------------------------------------------------------------ collaborators */

  private createInputTarget(): InputTarget {
    return {
      hit: (x, y) => {
        // Hit-test against current geometry, not the last painted frame's.
        this.ensurePrepared();
        return hitTest(this.layout, x, y);
      },
      hasData: () => this.candles.length > 0,
      layer: () => this.layer,
      pricePaneTop: () => this.pricePane.top,
      plotCursor: () => {
        const mode = this.effectiveCursorMode('pointer');
        if (mode === 'dot') return 'none';
        if (mode === 'arrow') return 'default';
        if (mode === 'eraser') return ERASER_CURSOR;
        return 'crosshair';
      },
      pageSize: () => Math.max(1, this.pricePane.height),
      scrollPx: (dx) => {
        this.flushPendingView();
        if (this.ts.scrollPx(dx)) this.markStale();
      },
      shiftPrice: (pane, dy) => {
        this.flushPendingView();
        const scale = this.panes[pane]?.scale;
        if (!scale || scale.mode !== 'manual') return;
        scale.shiftPx(dy);
        this.markStale();
      },
      zoomAt: (x, factor) => {
        this.flushPendingView();
        this.ts.zoomAt(clamp(x, 0, this.layout.plotWidth), factor);
        this.markStale();
      },
      scalePrice: (pane, factor) => {
        this.flushPendingView();
        const scale = this.panes[pane]?.scale;
        if (!scale) return;
        scale.scaleBy(factor);
        this.markStale();
      },
      autoScalePrice: (pane) => {
        this.flushPendingView();
        const scale = this.panes[pane]?.scale;
        if (!scale) return;
        scale.resetAuto();
        this.markStale();
      },
      resetView: () => this.resetView(),
      showCrosshair: (x, y, source) => this.showPointerCrosshair(x, y, source),
      hideCrosshair: () => this.hidePointerCrosshair(),
      fling: (velocity) => {
        if (prefersReducedMotion()) return;
        this.flingVelocity = velocity;
        this.flingTime = nowMs();
        this.invalidate();
      },
      stopFling: () => {
        this.flingVelocity = 0;
      },
      handleKey: (event) => !this.destroyed && handleChartKey(event, this.keyActions),
      blur: () => {
        this.hideKeyboardCrosshair();
      },
    };
  }

  private createLayerHost(): DrawingLayerHost {
    return {
      coords: () => {
        if (this.destroyed) return null;
        this.ensurePrepared();
        const pane = this.pricePane;
        if (this.candles.length === 0 || this.layout.plotWidth <= 0 || pane.height <= 0) return null;
        const space = this.coordSpace;
        space.width = this.layout.plotWidth;
        space.height = pane.height;
        space.minTick = this.meta.minTick;
        space.barStep = INTERVAL_MS[this.meta.interval];
        return space;
      },
      requestRender: () => this.markBase(),
      theme: () => ({
        selection: this.theme.selection,
        background: this.theme.background,
        text: this.theme.text,
        font: uiFont(this.theme),
      }),
      onChange: (drawings, change) => {
        this.markBase();
        this.emitter.emit('drawingsChange', drawings, change);
      },
      onSelect: (id) => {
        this.markBase();
        this.emitter.emit('drawingSelect', id);
      },
      onToolDone: () => {
        this.markBase();
        this.emitter.emit('toolDone');
      },
      onZoomRange: (from, to) => {
        this.setVisibleTimeRange(from, to);
        this.emitter.emit('zoomArea');
      },
      formatPrice: (price) => formatPrice(price, this.meta.pricePrecision),
    };
  }

  /** One CoordSpace object is reused; its size fields are refreshed each time it is handed out. */
  private createCoordSpace(): CoordSpace {
    const ts = this.ts;
    const scale = this.pricePane.scale;
    return {
      width: 0,
      height: 0,
      minTick: this.meta.minTick,
      barStep: INTERVAL_MS[this.meta.interval],
      timeToX: (time) => ts.timeToX(time),
      xToTime: (x) => ts.xToTime(x),
      priceToY: (price) => scale.valueToY(price),
      yToPrice: (y) => scale.yToValue(y),
      snap: (x, y, radius) => this.snap(x, y, radius),
      // Candles are structurally DrawingBars; a slice keeps the drawing layer from holding the live array.
      bars: (from, to) => {
        const start = lowerBoundTime(this.candles, from);
        const end = Number.isFinite(to) ? lowerBoundTime(this.candles, to + 1) : this.candles.length;
        return this.candles.slice(start, Math.max(start, end));
      },
    };
  }

  /**
   * Magnet: the open/high/low/close of the bar under `x` that is vertically nearest to `y`, if it
   * is within `radius` px. Null when magnet mode is off, there is no bar under `x`, or nothing is
   * close enough.
   */
  private snap(x: number, y: number, radius: number): DrawingPoint | null {
    if (!this.magnet) return null;
    const index = this.ts.barIndexAt(x);
    const candle = this.candles[index];
    if (!candle) return null;
    const scale = this.pricePane.scale;
    let best: number | null = null;
    let bestDistance = radius;
    const consider = (price: number): void => {
      const d = Math.abs(scale.valueToY(price) - y);
      if (d <= bestDistance) {
        bestDistance = d;
        best = price;
      }
    };
    consider(candle.open);
    consider(candle.high);
    consider(candle.low);
    consider(candle.close);
    return best === null ? null : { time: candle.time, price: best };
  }
}

/**
 * Create a chart inside `container` and return its imperative API. `deps.createDrawingLayer`
 * supplies the drawing layer (the public `createChart` passes the real one; tests can pass a fake).
 */
export function createChartEngine(container: HTMLElement, options: ChartOptions, deps: ChartEngineDeps): ChartApi {
  return new ChartEngine(container, options, deps);
}
