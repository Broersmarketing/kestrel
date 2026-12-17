/**
 * Integration smoke tests for the chart engine in jsdom, with a recording fake canvas context,
 * a manual animation-frame queue and a scriptable fake drawing layer.
 */
import type { Candle } from '../../types';
import type { ChartApi, ChartIndicator, ChartLayout, ChartSeriesMeta, CrosshairState, VisibleRange } from '../types';
import { CHART_TYPES } from '../types';
import type { DrawingLayerHost } from '../drawings/types';
import { FALLBACK_CHART_THEME } from '../theme';
import { ANNOUNCE_DELAY_MS, HISTORY_THRESHOLD_BARS, createChartEngine } from './chart';
import { LONG_PRESS_MS } from './input';
import type { ChartEnvironment, FakeDrawingLayer } from './test-utils';
import {
  createFakeDrawingLayer,
  fireKey,
  firePointer,
  fireWheel,
  installChartEnvironment,
  makeCandles,
} from './test-utils';

const META: ChartSeriesMeta = { symbol: 'TEST', interval: '1m', pricePrecision: 2, minTick: 0.01 };
const BAR = 8; // default bar spacing at this size
const OFFSET = 4; // default right offset

interface Harness {
  env: ChartEnvironment;
  container: HTMLDivElement;
  chart: ChartApi;
  layer: FakeDrawingLayer;
  host: DrawingLayerHost;
  root: HTMLElement;
  base: HTMLCanvasElement;
  overlay: HTMLCanvasElement;
  /** Centre x of bar `index` in the default view of `count` bars. */
  xOfBar(index: number, count: number): number;
  plotWidth(): number;
}

let harness: Harness | null = null;

function setup(width = 800, height = 500, options: { magnet?: boolean; showVolume?: boolean } = {}): Harness {
  const env = installChartEnvironment(width, height);
  const container = document.createElement('div');
  document.body.appendChild(container);
  let layer: FakeDrawingLayer | null = null;
  let host: DrawingLayerHost | null = null;
  const chart = createChartEngine(
    container,
    { theme: { ...FALLBACK_CHART_THEME }, ariaLabel: 'TEST price chart', ...options },
    {
      createDrawingLayer: (h) => {
        host = h;
        layer = createFakeDrawingLayer(h);
        return layer;
      },
    },
  );
  const root = container.firstElementChild as HTMLElement;
  const canvases = root.querySelectorAll('canvas');
  if (!layer || !host) throw new Error('drawing layer was not created');
  const h: Harness = {
    env,
    container,
    chart,
    layer,
    host,
    root,
    base: canvases[0],
    overlay: canvases[1],
    plotWidth: () => chart.getLayout()?.plotWidth ?? 0,
    xOfBar: (index, count) => h.plotWidth() - (count - 1 + OFFSET - index + 0.5) * BAR,
  };
  harness = h;
  return h;
}

afterEach(() => {
  if (harness) {
    harness.chart.destroy();
    harness.container.remove();
    harness.env.restore();
    harness = null;
  }
  vi.useRealTimers();
  vi.restoreAllMocks();
});

function lineIndicator(id: string, placement: 'overlay' | 'pane', values: (number | null)[], extra: Partial<ChartIndicator['result']> = {}): ChartIndicator {
  return {
    instance: { id, type: placement === 'overlay' ? 'sma' : 'rsi', params: {}, colors: ['#4f8ff7', '#e08a1e'], visible: true },
    shortName: id.toUpperCase(),
    placement,
    result: { plots: [{ key: 'main', label: 'Main', style: 'line', colorSlot: 0, values }], ...extra },
  };
}

function textsDrawn(h: Harness, canvas: HTMLCanvasElement): string[] {
  return h.env
    .contextOf(canvas)
    .calls.filter((c) => c.name === 'fillText')
    .map((c) => String(c.args[0]));
}

describe('chart engine: DOM and lifecycle', () => {
  it('builds an accessible, focusable surface with two canvases and a live region', () => {
    const h = setup();
    expect(h.container.childElementCount).toBe(1);
    expect(h.root.getAttribute('role')).toBe('application');
    expect(h.root.getAttribute('aria-roledescription')).toBe('price chart');
    expect(h.root.getAttribute('aria-label')).toBe('TEST price chart');
    expect(h.root.tabIndex).toBe(0);
    expect(h.root.style.position).toBe('relative');
    expect(h.root.style.touchAction).toBe('none');
    expect(h.root.style.userSelect).toBe('none');
    expect(h.root.querySelectorAll('canvas')).toHaveLength(2);
    const live = h.root.querySelector('[aria-live="polite"]');
    expect(live).not.toBeNull();
    expect(document.querySelectorAll('style#kestrel-chart-engine-style')).toHaveLength(1);
    h.chart.focus();
    expect(document.activeElement).toBe(h.root);
  });

  it('renders an empty chart without data and reports no visible range', () => {
    const h = setup();
    const layouts: ChartLayout[] = [];
    h.chart.on('layout', (l) => layouts.push(l));
    expect(() => h.env.flushFrames()).not.toThrow();
    expect(h.chart.getVisibleRange()).toBeNull();
    expect(layouts).toHaveLength(1);
    expect(layouts[0].panes).toHaveLength(1);
    expect(layouts[0].panes[0].id).toBe('price');
    expect(layouts[0].timeAxisHeight).toBe(26);
    expect(layouts[0].priceAxisWidth).toBeGreaterThanOrEqual(56);
    expect(h.base.width).toBe(800);
    expect(h.base.style.width).toBe('800px');
    // Keys and wheel do nothing (and are not swallowed) without data.
    expect(fireKey(h.root, 'ArrowLeft').defaultPrevented).toBe(false);
    expect(fireWheel(h.root, 100, 100, { deltaY: 100 }).defaultPrevented).toBe(false);
  });

  it('paints only when something changed', () => {
    const h = setup();
    h.chart.setData(makeCandles(300), META);
    expect(h.env.flushFrames()).toBeGreaterThan(0);
    const base = h.env.contextOf(h.base);
    const overlay = h.env.contextOf(h.overlay);
    expect(base.count('fill')).toBeGreaterThan(0);
    expect(h.layer.log).toContain('render');

    base.reset();
    overlay.reset();
    expect(h.env.pendingFrames()).toBe(0);
    expect(h.env.flushFrames()).toBe(0);
    expect(base.calls).toHaveLength(0);

    // Moving the crosshair repaints the overlay only.
    firePointer(h.root, 'pointermove', 300, 200);
    h.env.flushFrames();
    expect(base.calls).toHaveLength(0);
    expect(overlay.calls.length).toBeGreaterThan(0);
  });

  it('batches many mutations into one frame', () => {
    const h = setup();
    const candles = makeCandles(200);
    for (let i = 0; i < 25; i++) h.chart.setData(candles.slice(0, 100 + i), META);
    h.chart.setChartType('line');
    h.chart.setShowVolume(false);
    expect(h.env.pendingFrames()).toBe(1);
    h.env.flushFrames();
    expect(h.chart.getVisibleRange()?.to).toBe(candles[123].time);
  });

  it('survives a zero-size container and paints once it gets a size', () => {
    const h = setup(0, 0);
    h.chart.setData(makeCandles(100), META);
    h.chart.setIndicators([lineIndicator('rsi', 'pane', new Array<number>(100).fill(50))]);
    expect(() => h.env.flushFrames()).not.toThrow();
    expect(h.chart.getLayout()).toBeNull();
    expect(h.chart.getVisibleRange()).toBeNull();
    expect(h.env.contextOf(h.base).count('fillRect')).toBe(0);
    expect(() => {
      h.chart.zoomBy(2);
      h.chart.panBy(-5);
      h.chart.fitAll();
      h.chart.scrollToRealtime();
      h.chart.setVisibleTimeRange(0, 1);
      h.chart.resetView();
      firePointer(h.root, 'pointermove', 10, 10);
      fireKey(h.root, 'ArrowLeft');
      h.env.flushFrames();
    }).not.toThrow();

    h.env.setSize(640, 400);
    h.env.triggerResize();
    h.env.flushFrames();
    expect(h.chart.getLayout()?.panes).toHaveLength(2);
    expect(h.env.contextOf(h.base).count('fillRect')).toBeGreaterThan(0);
    const range = h.chart.getVisibleRange();
    expect(range?.atRealtime).toBe(true);
    expect(range?.bars).toBeGreaterThan(50);
  });

  it('follows container resizes and device-pixel-ratio changes', () => {
    const h = setup();
    h.chart.setData(makeCandles(300), META);
    h.env.flushFrames();
    const layouts: ChartLayout[] = [];
    h.chart.on('layout', (l) => layouts.push(l));

    h.env.setSize(400, 300);
    h.env.triggerResize();
    h.env.flushFrames();
    expect(layouts).toHaveLength(1);
    expect(layouts[0].plotWidth + layouts[0].priceAxisWidth).toBe(400);
    expect(h.base.width).toBe(400);
    expect(h.chart.getVisibleRange()?.atRealtime).toBe(true);

    const original = window.devicePixelRatio;
    Object.defineProperty(window, 'devicePixelRatio', { configurable: true, value: 2 });
    try {
      h.chart.resize();
      h.env.flushFrames();
      expect(h.base.width).toBe(800);
      expect(h.base.height).toBe(600);
      expect(h.base.style.width).toBe('400px');
      const transforms = h.env.contextOf(h.base).calls.filter((c) => c.name === 'setTransform');
      expect(transforms[transforms.length - 1].args.slice(0, 4)).toEqual([2, 0, 0, 2]);
      // Resizing to the same size is a no-op.
      h.chart.resize();
      expect(h.env.pendingFrames()).toBe(0);
    } finally {
      Object.defineProperty(window, 'devicePixelRatio', { configurable: true, value: original });
    }
  });

  it('destroy removes every listener, observer, timer, frame and DOM node', () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    const h = setup();
    h.chart.setData(makeCandles(300), META);
    h.env.flushFrames();
    expect(h.env.listenerCount(h.root)).toBeGreaterThan(5);
    expect(h.env.activeObservers()).toBe(1);

    // Leave work pending: a frame, an announcement timer and a long-press timer.
    fireKey(h.root, 'ArrowLeft');
    firePointer(h.root, 'pointerdown', 300, 200, { pointerType: 'touch', pointerId: 7 });
    expect(vi.getTimerCount()).toBeGreaterThanOrEqual(2);
    expect(h.env.pendingFrames()).toBe(1);

    const events: string[] = [];
    h.chart.on('crosshair', () => events.push('crosshair'));
    h.chart.destroy();

    expect(h.container.childElementCount).toBe(0);
    expect(document.getElementById('kestrel-chart-engine-style')).toBeNull();
    expect(h.env.listenerCount(h.root)).toBe(0);
    expect(h.env.activeObservers()).toBe(0);
    expect(h.env.pendingFrames()).toBe(0);
    expect(vi.getTimerCount()).toBe(0);

    // The API is inert afterwards.
    expect(() => {
      h.chart.setData(makeCandles(10), META);
      h.chart.updateLast(makeCandles(1)[0]);
      h.chart.prependData(makeCandles(1));
      h.chart.setIndicators([]);
      h.chart.zoomBy(2);
      h.chart.panBy(1);
      h.chart.resetView();
      h.chart.fitAll();
      h.chart.resize();
      h.chart.focus();
      h.chart.historyLoaded(true);
      h.chart.destroy();
    }).not.toThrow();
    expect(h.chart.getVisibleRange()).toBeNull();
    expect(h.chart.getLayout()).toBeNull();
    expect(h.env.pendingFrames()).toBe(0);
    expect(events).toHaveLength(0);
  });

  it('keeps the shared stylesheet until the last chart is destroyed', () => {
    const h = setup();
    const other = document.createElement('div');
    document.body.appendChild(other);
    const second = createChartEngine(other, { theme: FALLBACK_CHART_THEME }, { createDrawingLayer: createFakeDrawingLayer });
    expect(document.querySelectorAll('style#kestrel-chart-engine-style')).toHaveLength(1);
    second.destroy();
    expect(document.getElementById('kestrel-chart-engine-style')).not.toBeNull();
    h.chart.destroy();
    expect(document.getElementById('kestrel-chart-engine-style')).toBeNull();
    other.remove();
  });
});

describe('chart engine: data, view and events', () => {
  it('shows the newest bars after setData and emits the visible range once', () => {
    const h = setup();
    const candles = makeCandles(500);
    const ranges: VisibleRange[] = [];
    h.chart.on('visibleRange', (r) => ranges.push(r));
    h.chart.setData(candles, META);
    h.env.flushFrames();

    expect(ranges).toHaveLength(1);
    const range = ranges[0];
    expect(range.atRealtime).toBe(true);
    expect(range.to).toBe(candles[499].time);
    const expectedBars = Math.ceil(h.plotWidth() / BAR) - OFFSET;
    expect(range.bars).toBe(expectedBars);
    expect(range.from).toBe(candles[500 - expectedBars].time);
    expect(h.chart.getVisibleRange()).toEqual(range);

    // The axis carries price ticks, time ticks and the last price.
    const texts = textsDrawn(h, h.base);
    expect(texts).toContain(candles[499].close.toFixed(2));
    expect(texts.some((t) => /^\d{2}:\d{2}$/.test(t))).toBe(true);
  });

  it('does not mutate or keep a reference to the caller array', () => {
    const h = setup();
    const candles = makeCandles(50);
    const copy = candles.slice();
    h.chart.setData(candles, META);
    h.chart.updateLast({ ...candles[49], time: candles[49].time + 60_000 });
    h.chart.prependData(makeCandles(5, { start: candles[0].time - 5 * 60_000 }));
    h.env.flushFrames();
    expect(candles).toEqual(copy);
    candles.length = 0;
    h.chart.zoomBy(1.1);
    expect(() => h.env.flushFrames()).not.toThrow();
    expect(h.chart.getVisibleRange()?.bars).toBe(56);
  });

  it('lays out one pane per visible pane indicator and skips hidden ones', () => {
    const h = setup();
    const candles = makeCandles(300);
    const layouts: ChartLayout[] = [];
    h.chart.on('layout', (l) => layouts.push(l));
    h.chart.setData(candles, META);
    h.env.flushFrames();
    expect(layouts[layouts.length - 1].panes).toHaveLength(1);

    const sma = lineIndicator('sma1', 'overlay', candles.map((c) => c.close + 1));
    const rsi = lineIndicator('rsi1', 'pane', candles.map((_, i) => 30 + (i % 40)), {
      fixedRange: { min: 0, max: 100 },
      guides: [{ value: 30 }, { value: 70, label: 'Overbought' }],
      precision: 1,
    });
    const macd: ChartIndicator = {
      instance: { id: 'macd1', type: 'macd', params: {}, colors: ['#4f8ff7', '#e08a1e', '#8b93a1'], visible: true },
      shortName: 'MACD',
      placement: 'pane',
      result: {
        plots: [
          { key: 'macd', label: 'MACD', style: 'line', colorSlot: 0, values: candles.map((_, i) => Math.sin(i / 9)) },
          { key: 'signal', label: 'Signal', style: 'dashed', colorSlot: 1, values: candles.map((_, i) => (i < 20 ? null : Math.cos(i / 9))) },
          { key: 'hist', label: 'Hist', style: 'histogram', colorSlot: 2, signColored: true, values: candles.map((_, i) => Math.sin(i / 5) / 2) },
        ],
        guides: [{ value: 0 }],
        fills: [{ from: 'macd', to: 'signal', colorSlot: 0, opacity: 0.1 }],
      },
    };
    const hidden = lineIndicator('hidden', 'pane', candles.map(() => 1));
    hidden.instance.visible = false;

    h.env.contextOf(h.base).reset();
    h.chart.setIndicators([sma, rsi, hidden, macd]);
    h.env.flushFrames();

    const layout = layouts[layouts.length - 1];
    expect(layout.panes.map((p) => p.id)).toEqual(['price', 'rsi1', 'macd1']);
    expect(layout.panes[1].top).toBe(layout.panes[0].height + 1);
    expect(layout.panes[1].height).toBeGreaterThanOrEqual(72);
    expect(h.chart.getLayout()).toEqual(layout);
    const texts = textsDrawn(h, h.base);
    expect(texts).toContain('Overbought');
    expect(texts).toContain('30.0');
    expect(h.env.contextOf(h.base).calls.some((c) => c.name === 'setLineDash' && (c.args[0] as number[]).length > 0)).toBe(true);

    // Removing the panes gives the space back.
    h.chart.setIndicators([sma]);
    h.env.flushFrames();
    expect(layouts[layouts.length - 1].panes).toHaveLength(1);
  });

  it('tolerates indicator results that are out of step with the candles', () => {
    const h = setup();
    const candles = makeCandles(120);
    h.chart.setData(candles, META);
    const states: (CrosshairState | null)[] = [];
    h.chart.on('crosshair', (s) => states.push(s));
    // One value short (a live append is ahead of the recomputed indicator), one long, one empty.
    h.chart.setIndicators([
      lineIndicator('short', 'overlay', candles.slice(1).map((c) => c.close)),
      lineIndicator('long', 'pane', [1, ...candles.map((c) => c.close)]),
      lineIndicator('empty', 'pane', []),
      { ...lineIndicator('fill', 'overlay', candles.map((c) => c.high)), result: { plots: [], fills: [{ from: 'a', to: 'b', colorSlot: 3, opacity: 2 }] } },
    ]);
    expect(() => h.env.flushFrames()).not.toThrow();
    firePointer(h.root, 'pointermove', h.xOfBar(119, 120), 100);
    h.env.flushFrames();
    const state = states[states.length - 1];
    expect(state?.index).toBe(119);
    // Right-aligned: the last value belongs to the last candle.
    expect(state?.indicatorValues).toEqual([
      { id: 'short', values: [candles[119].close] },
      { id: 'long', values: [candles[119].close] },
      { id: 'empty', values: [null] },
      { id: 'fill', values: [] },
    ]);
  });

  it('updateLast replaces the forming bar or appends a new one', () => {
    const h = setup();
    const candles = makeCandles(300);
    h.chart.setData(candles, META);
    h.env.flushFrames();
    const ranges: VisibleRange[] = [];
    h.chart.on('visibleRange', (r) => ranges.push(r));
    const last = candles[299];

    // Replace: same time, new close. No range change, but the last-price label updates.
    h.env.contextOf(h.base).reset();
    h.chart.updateLast({ ...last, close: last.close + 0.37, high: last.high + 1 });
    h.env.flushFrames();
    expect(ranges).toHaveLength(0);
    expect(textsDrawn(h, h.base)).toContain((last.close + 0.37).toFixed(2));

    // Append while pinned to realtime: the view follows.
    const next = { ...last, time: last.time + 60_000 };
    const before = h.chart.getVisibleRange();
    h.chart.updateLast(next);
    h.env.flushFrames();
    expect(ranges).toHaveLength(1);
    expect(ranges[0].to).toBe(next.time);
    expect(ranges[0].atRealtime).toBe(true);
    expect(ranges[0].bars).toBe(before?.bars);
    expect(ranges[0].from).toBe(candles[candles.length - (before?.bars ?? 0) + 1].time);

    // Scrolled back: a new bar must not move what the user is looking at.
    h.chart.panBy(-100);
    h.env.flushFrames();
    const parked = h.chart.getVisibleRange();
    expect(parked?.atRealtime).toBe(false);
    h.chart.updateLast({ ...next, time: next.time + 60_000 });
    h.env.flushFrames();
    expect(h.chart.getVisibleRange()).toEqual(parked);

    // A stale tick older than the newest bar is ignored.
    h.chart.updateLast({ ...last, time: last.time - 60_000 });
    h.env.flushFrames();
    expect(h.chart.getVisibleRange()).toEqual(parked);
  });

  it('updateLast on an empty series starts one', () => {
    const h = setup();
    h.chart.setData([], META);
    h.env.flushFrames();
    expect(h.chart.getVisibleRange()).toBeNull();
    const bar = makeCandles(1)[0];
    h.chart.updateLast(bar);
    h.env.flushFrames();
    expect(h.chart.getVisibleRange()).toEqual({ from: bar.time, to: bar.time, bars: 1, atRealtime: true });
  });

  it('prependData keeps the viewport still', () => {
    const h = setup();
    const candles = makeCandles(300);
    h.chart.setData(candles, META);
    h.chart.panBy(-80);
    h.chart.zoomBy(1.5);
    h.env.flushFrames();
    const before = h.chart.getVisibleRange();
    const ranges: VisibleRange[] = [];
    h.chart.on('visibleRange', (r) => ranges.push(r));

    const older = makeCandles(400, { start: candles[0].time - 400 * 60_000 });
    // An overlapping page must not duplicate bars.
    h.chart.prependData([...older, candles[0], candles[1]]);
    h.env.flushFrames();
    expect(h.chart.getVisibleRange()).toEqual(before);
    expect(ranges).toHaveLength(0);

    h.chart.fitAll();
    h.env.flushFrames();
    expect(h.chart.getVisibleRange()?.bars).toBe(700);
    expect(h.chart.getVisibleRange()?.from).toBe(older[0].time);
  });

  it('draws every chart type, with and without volume', () => {
    const h = setup();
    h.chart.setData(makeCandles(300), META);
    h.env.flushFrames();
    const base = h.env.contextOf(h.base);
    for (const type of CHART_TYPES) {
      for (const volume of [true, false]) {
        for (const zoom of [1, 0.2, 30]) {
          base.reset();
          h.chart.setChartType(type);
          h.chart.setShowVolume(volume);
          h.chart.resetView();
          h.chart.zoomBy(zoom);
          expect(() => h.env.flushFrames()).not.toThrow();
          expect(base.count(type === 'line' ? 'stroke' : 'fill')).toBeGreaterThan(0);
        }
      }
    }
    h.chart.setChartType('area');
    h.env.flushFrames();
    base.reset();
    h.chart.setShowVolume(true);
    h.env.flushFrames();
    expect(base.count('createLinearGradient')).toBe(1);
    h.chart.setChartType('hollow');
    h.chart.resetView();
    base.reset();
    h.env.flushFrames();
    expect(base.calls.some((c) => c.name === 'fill' && c.args[0] === 'evenodd')).toBe(true);
  });

  it('draws app price lines with a tag in the plot and a label on the axis', () => {
    const h = setup();
    const candles = makeCandles(300);
    h.chart.setData(candles, META);
    h.env.flushFrames();
    const base = h.env.contextOf(h.base);
    base.reset();
    const price = candles[299].close + 0.25;
    h.chart.setPriceLines([
      { id: 'pos', price, color: '#4f8ff7', label: 'Long 10 @ entry', lineStyle: 'dashed' },
      { id: 'far', price: 1e9, color: '#e5645a', label: 'Off screen', lineStyle: 'solid' },
      { id: 'bad', price: NaN, color: '#e5645a', label: 'Broken', lineStyle: 'dotted' },
    ]);
    h.env.flushFrames();
    const texts = textsDrawn(h, h.base);
    expect(texts).toContain('Long 10 @ entry');
    expect(texts).toContain(price.toFixed(2));
    expect(texts).not.toContain('Off screen');
    expect(texts).not.toContain('Broken');

    base.reset();
    h.chart.setPriceLines([]);
    h.env.flushFrames();
    expect(textsDrawn(h, h.base)).not.toContain('Long 10 @ entry');
  });

  it('leaves out axis tick labels that the last-price or a price-line label would cover', () => {
    const h = setup();
    const candles = makeCandles(300);
    // Put the last price exactly on a tick value, and a price line exactly on another.
    const last = candles[299];
    candles[299] = { ...last, close: 100, high: Math.max(last.high, 100), low: Math.min(last.low, 100) };
    h.chart.setData(candles, META);
    h.env.flushFrames();
    const axisTexts = (): string[] => {
      const x = h.plotWidth() + 8;
      return h.env
        .contextOf(h.base)
        .calls.filter((c) => c.name === 'fillText' && c.args[1] === x)
        .map((c) => String(c.args[0]));
    };
    let texts = axisTexts();
    expect(texts.length).toBeGreaterThan(3);
    // '100.00' appears once (the filled last-price label), not also as a tick underneath it.
    expect(texts.filter((t) => t === '100.00')).toHaveLength(1);
    const other = texts.find((t) => t !== '100.00') as string;

    h.chart.setPriceLines([{ id: 'p', price: Number(other), color: '#4f8ff7', label: 'Order', lineStyle: 'dashed' }]);
    h.env.contextOf(h.base).reset();
    h.env.flushFrames();
    texts = axisTexts();
    expect(texts.filter((t) => t === other)).toHaveLength(1);
    expect(texts.filter((t) => t === '100.00')).toHaveLength(1);

    // With the markers gone from that spot the tick label is back.
    h.chart.setPriceLines([]);
    h.chart.updateLast({ ...candles[299], close: 100.37 });
    h.env.contextOf(h.base).reset();
    h.env.flushFrames();
    texts = axisTexts();
    expect(texts).toContain(other);
    expect(texts).toContain('100.37');
  });

  it('zoomBy, panBy, resetView, scrollToRealtime, fitAll and setVisibleTimeRange move the view', () => {
    const h = setup();
    const candles = makeCandles(1000);
    h.chart.setData(candles, META);
    h.env.flushFrames();
    const initial = h.chart.getVisibleRange() as VisibleRange;

    h.chart.zoomBy(2);
    const zoomedIn = h.chart.getVisibleRange() as VisibleRange;
    expect(zoomedIn.bars).toBeLessThan(initial.bars * 0.6);
    h.chart.zoomBy(0.25);
    expect((h.chart.getVisibleRange() as VisibleRange).bars).toBeGreaterThan(initial.bars * 1.5);

    h.chart.resetView();
    expect(h.chart.getVisibleRange()).toEqual(initial);

    h.chart.panBy(-200);
    const panned = h.chart.getVisibleRange() as VisibleRange;
    expect(panned.to).toBe(candles[999 - 200 + OFFSET].time);
    expect(panned.atRealtime).toBe(false);
    h.chart.panBy(50);
    expect((h.chart.getVisibleRange() as VisibleRange).to).toBe(candles[999 - 150 + OFFSET].time);

    h.chart.scrollToRealtime();
    expect(h.chart.getVisibleRange()).toEqual(initial);

    h.chart.fitAll();
    const all = h.chart.getVisibleRange() as VisibleRange;
    expect(all.bars).toBe(1000);
    expect(all.from).toBe(candles[0].time);
    expect(all.atRealtime).toBe(true);

    h.chart.setVisibleTimeRange(candles[400].time, candles[499].time);
    const window = h.chart.getVisibleRange() as VisibleRange;
    expect(window.from).toBe(candles[400].time);
    expect(window.to).toBe(candles[499].time);
    expect(window.bars).toBe(100);

    // Times between bars snap inwards; reversed and out-of-range input is clamped to the data.
    h.chart.setVisibleTimeRange(candles[499].time + 1, candles[400].time - 1);
    expect(h.chart.getVisibleRange()).toEqual(window);
    h.chart.setVisibleTimeRange(candles[990].time, candles[999].time + 1e9);
    expect((h.chart.getVisibleRange() as VisibleRange).to).toBe(candles[999].time);
    h.chart.setVisibleTimeRange(-1e12, candles[0].time - 5);
    expect((h.chart.getVisibleRange() as VisibleRange).from).toBe(candles[0].time);
    h.chart.setVisibleTimeRange(NaN, 5);
    expect(() => h.env.flushFrames()).not.toThrow();
  });

  it('requests history near the left edge, once per request, and re-arms on historyLoaded', () => {
    const h = setup();
    const candles = makeCandles(600);
    const requests: number[] = [];
    h.chart.on('needHistory', (t) => requests.push(t));
    h.chart.setData(candles, META);
    h.env.flushFrames();
    expect(requests).toHaveLength(0);

    // Pan until fewer than the threshold of bars remain to the left.
    h.chart.panBy(-(600 - 92 - HISTORY_THRESHOLD_BARS - 20));
    h.env.flushFrames();
    expect(requests).toHaveLength(0);
    h.chart.panBy(-40);
    h.env.flushFrames();
    expect(requests).toEqual([candles[0].time]);

    // While the request is pending nothing more is asked for.
    h.chart.panBy(-10);
    h.env.flushFrames();
    expect(requests).toHaveLength(1);

    // The loader delivers a page that still leaves us near the edge: ask again, for the new oldest bar.
    const older = makeCandles(10, { start: candles[0].time - 10 * 60_000 });
    h.chart.prependData(older);
    h.chart.historyLoaded(false);
    h.env.flushFrames();
    expect(requests).toEqual([candles[0].time, older[0].time]);

    // A request that settles without data is not retried until the viewport moves.
    h.chart.historyLoaded(false);
    h.env.flushFrames();
    expect(requests).toHaveLength(2);
    h.chart.panBy(-1);
    h.env.flushFrames();
    expect(requests).toHaveLength(3);

    // Once exhausted, never again.
    h.chart.historyLoaded(true);
    h.chart.panBy(-3);
    h.env.flushFrames();
    expect(requests).toHaveLength(3);

    // A new series starts fresh; a short series asks immediately.
    h.chart.setData(candles.slice(0, 20), META);
    h.env.flushFrames();
    expect(requests).toHaveLength(4);
  });

  it('delivers a history request that came due before anyone was listening', () => {
    const h = setup();
    const candles = makeCandles(20);
    h.chart.setData(candles, META);
    h.env.flushFrames();
    expect(h.env.pendingFrames()).toBe(0);

    // Subscribing late (after the first frame) must not lose the request for a short series.
    const requests: number[] = [];
    h.chart.on('needHistory', (t) => requests.push(t));
    h.env.flushFrames();
    expect(requests).toEqual([candles[0].time]);

    // A second late listener does not trigger a duplicate while that request is pending.
    const more: number[] = [];
    h.chart.on('needHistory', (t) => more.push(t));
    h.env.flushFrames();
    expect(more).toEqual([]);
    expect(requests).toHaveLength(1);
  });

  it('on() returns an unsubscribe function and isolates throwing listeners', () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    const h = setup();
    const seen: number[] = [];
    const off = h.chart.on('visibleRange', (r) => seen.push(r.bars));
    h.chart.on('visibleRange', () => {
      throw new Error('listener failure');
    });
    const later: number[] = [];
    h.chart.on('visibleRange', (r) => later.push(r.bars));
    h.chart.setData(makeCandles(300), META);
    expect(() => h.env.flushFrames()).not.toThrow();
    expect(seen).toHaveLength(1);
    expect(later).toHaveLength(1);
    // The listener error is re-thrown asynchronously rather than swallowed.
    expect(() => vi.runOnlyPendingTimers()).toThrow('listener failure');

    off();
    off();
    h.chart.zoomBy(2);
    h.env.flushFrames();
    expect(seen).toHaveLength(1);
    expect(later).toHaveLength(2);
    vi.clearAllTimers();
  });

  it('applies a new theme on the next frame', () => {
    const h = setup();
    h.chart.setData(makeCandles(100), META);
    h.env.flushFrames();
    const base = h.env.contextOf(h.base);
    base.reset();
    h.chart.setTheme({ ...FALLBACK_CHART_THEME, background: '#abcdef', up: '#123456' });
    h.env.flushFrames();
    expect(base.count('fillRect')).toBeGreaterThan(0);
    expect(base.ctx.fillStyle).toBeDefined();
    expect(h.host.theme().background).toBe('#abcdef');
  });
});

describe('chart engine: robustness', () => {
  const cases: [string, Candle[], ChartSeriesMeta][] = [
    ['a single bar', makeCandles(1), META],
    ['two bars', makeCandles(2), META],
    ['flat prices', makeCandles(200).map((c) => ({ ...c, open: 50, high: 50, low: 50, close: 50, volume: 0 })), META],
    ['all-zero prices', makeCandles(50).map((c) => ({ ...c, open: 0, high: 0, low: 0, close: 0 })), META],
    ['very large prices', makeCandles(300, { price: 100_000 }), { ...META, symbol: 'BTCUSDT' }],
    [
      'very small prices',
      makeCandles(300).map((c) => ({
        ...c,
        open: c.open * 1e-7,
        high: c.high * 1e-7,
        low: c.low * 1e-7,
        close: c.close * 1e-7,
      })),
      { ...META, pricePrecision: 8, minTick: 1e-8 },
    ],
    [
      'fx precision',
      makeCandles(300).map((c, i) => {
        const p = 1.08 + (i % 7) * 0.00001;
        return { ...c, open: p, high: p + 0.00002, low: p - 0.00001, close: p + 0.00001 };
      }),
      { ...META, pricePrecision: 5, minTick: 0.00001 },
    ],
    ['daily bars', makeCandles(400, { step: 86_400_000, start: Date.UTC(2024, 0, 1) }), { ...META, interval: '1D' }],
    ['weekly bars', makeCandles(600, { step: 7 * 86_400_000, start: Date.UTC(2010, 0, 4) }), { ...META, interval: '1W' }],
    ['non-finite values', makeCandles(60).map((c, i) => (i === 30 ? { ...c, high: NaN, low: Infinity, volume: NaN } : c)), META],
  ];

  it.each(cases)('renders %s in every chart type', (_name, candles, meta) => {
    const h = setup();
    h.chart.setData(candles, meta);
    h.chart.setIndicators([
      lineIndicator('o', 'overlay', candles.map((c) => c.close)),
      lineIndicator('p', 'pane', candles.map((c) => c.close - c.open)),
    ]);
    for (const type of CHART_TYPES) {
      h.chart.setChartType(type);
      expect(() => h.env.flushFrames()).not.toThrow();
    }
    h.chart.fitAll();
    h.chart.zoomBy(3);
    h.chart.panBy(-5);
    firePointer(h.root, 'pointermove', 200, 100);
    fireKey(h.root, 'ArrowLeft');
    expect(() => h.env.flushFrames()).not.toThrow();
    const range = h.chart.getVisibleRange();
    expect(range).not.toBeNull();
    expect(range?.bars).toBeGreaterThan(0);
    // Every label that reached the canvas is real text, never NaN.
    for (const text of textsDrawn(h, h.base)) expect(text).not.toMatch(/NaN|undefined|Infinity/);
  });

  it('labels a multi-year weekly chart with years and months', () => {
    const h = setup();
    h.chart.setData(makeCandles(600, { step: 7 * 86_400_000, start: Date.UTC(2010, 0, 4) }), { ...META, interval: '1W' });
    h.chart.fitAll();
    h.env.flushFrames();
    const texts = textsDrawn(h, h.base);
    expect(texts.some((t) => /^20\d\d$/.test(t))).toBe(true);
    h.chart.resetView();
    h.env.contextOf(h.base).reset();
    h.env.flushFrames();
    expect(textsDrawn(h, h.base).some((t) => /^[A-Z][a-z]{2}$/.test(t))).toBe(true);
  });

  it('pans 20,000 bars touching only the visible ones', () => {
    const h = setup(1200, 700);
    const candles = makeCandles(20_000);
    h.chart.setData(candles, META);
    h.chart.setIndicators([
      lineIndicator('o', 'overlay', candles.map((c) => c.close)),
      lineIndicator('p', 'pane', candles.map((c) => c.close - c.open)),
    ]);
    h.env.flushFrames();
    const base = h.env.contextOf(h.base);
    base.reset();
    h.chart.panBy(-37);
    h.env.flushFrames();
    const perFrame = base.calls.length;
    // A frame's work is bounded by what is on screen (~150 bars), not by the 20k loaded.
    expect(perFrame).toBeLessThan(4000);

    const started = performance.now();
    for (let i = 0; i < 200; i++) {
      base.reset();
      h.chart.panBy(-37);
      h.env.flushFrames();
      expect(base.calls.length).toBeLessThan(perFrame * 1.5 + 200);
    }
    expect(performance.now() - started).toBeLessThan(3000);
  });

  it('recovers when the container is detached and reattached', () => {
    const h = setup();
    h.chart.setData(makeCandles(300), META);
    h.env.flushFrames();
    const parent = h.container.parentElement as HTMLElement;
    const before = h.chart.getVisibleRange();
    h.container.remove();
    h.env.setSize(0, 0);
    h.env.triggerResize();
    h.chart.updateLast({ ...makeCandles(300)[299], close: 99 });
    expect(() => h.env.flushFrames()).not.toThrow();
    expect(h.chart.getVisibleRange()).toBeNull();
    parent.appendChild(h.container);
    h.env.setSize(800, 500);
    h.env.triggerResize();
    h.env.contextOf(h.base).reset();
    h.env.flushFrames();
    expect(h.env.contextOf(h.base).count('fill')).toBeGreaterThan(0);
    // The view comes back exactly as it was, including the empty margin right of the newest bar.
    expect(h.chart.getVisibleRange()).toEqual(before);
    expect(h.host.coords()?.timeToX(makeCandles(300)[299].time)).toBeCloseTo(h.xOfBar(299, 300));
  });

  it('comes back from a hidden container without losing a scrolled-back view', () => {
    const h = setup();
    h.chart.setData(makeCandles(300), META);
    h.chart.panBy(-120);
    h.env.flushFrames();
    const before = h.chart.getVisibleRange();
    expect(before?.atRealtime).toBe(false);
    h.env.setSize(0, 0);
    h.env.triggerResize();
    h.env.flushFrames();
    h.env.setSize(800, 500);
    h.env.triggerResize();
    h.env.flushFrames();
    expect(h.chart.getVisibleRange()).toEqual(before);
  });

  it('keeps following new bars while the container is hidden, and stays put if scrolled back', () => {
    const h = setup();
    const candles = makeCandles(300);
    h.chart.setData(candles, META);
    h.env.flushFrames();
    const stream = (count: number, from: number): number => {
      let time = from;
      for (let i = 0; i < count; i++) {
        time += 60_000;
        h.chart.updateLast({ ...candles[299], time });
        h.env.flushFrames();
      }
      return time;
    };
    const hide = (): void => {
      h.env.setSize(0, 0);
      h.env.triggerResize();
      h.env.flushFrames();
    };
    const show = (): void => {
      h.env.setSize(800, 500);
      h.env.triggerResize();
      h.env.flushFrames();
    };

    // Pinned to the newest bar when hidden: still pinned, with the same right margin, when shown.
    const before = h.chart.getVisibleRange() as VisibleRange;
    hide();
    const newest = stream(20, candles[299].time);
    show();
    const after = h.chart.getVisibleRange() as VisibleRange;
    expect(after.atRealtime).toBe(true);
    expect(after.to).toBe(newest);
    expect(after.bars).toBe(before.bars);

    // Scrolled back when hidden: the bars the user was looking at are still there afterwards.
    h.chart.panBy(-150);
    h.env.flushFrames();
    const scrolled = h.chart.getVisibleRange() as VisibleRange;
    expect(scrolled.atRealtime).toBe(false);
    hide();
    stream(10, newest);
    show();
    expect(h.chart.getVisibleRange()).toEqual(scrolled);
  });

  it('fits 20,000 bars in view and paints them as pixel columns', () => {
    const h = setup(1200, 700);
    const candles = makeCandles(20_000);
    h.chart.setData(candles, META);
    h.chart.fitAll();
    h.env.flushFrames();
    const range = h.chart.getVisibleRange();
    expect(range?.bars).toBe(20_000);
    expect(range?.from).toBe(candles[0].time);
    expect(range?.to).toBe(candles[19_999].time);
    expect(range?.atRealtime).toBe(true);

    const base = h.env.contextOf(h.base);
    for (const type of CHART_TYPES) {
      h.chart.setChartType(type);
      h.chart.setTheme({ ...FALLBACK_CHART_THEME }); // forces a repaint even for the current type
      base.reset();
      h.env.flushFrames();
      // Bar-based types merge bars per pixel column (series + volume), so the path is bounded by
      // the plot width rather than by the bar count.
      if (type === 'candles' || type === 'hollow' || type === 'bars') {
        expect(base.count('rect')).toBeLessThan(h.plotWidth() * 2 + 50);
      }
      expect(base.count('fill')).toBeGreaterThan(0);
    }
    // Zooming back in from a fit returns to one shape per bar.
    h.chart.setChartType('candles');
    h.chart.resetView();
    base.reset();
    h.env.flushFrames();
    expect(h.chart.getVisibleRange()?.bars).toBeLessThan(200);
  });
});

describe('chart engine: mouse and wheel', () => {
  it('emits the bar under the pointer, snapped to the bar, and null on leave', () => {
    const h = setup();
    const candles = makeCandles(300);
    const sma = lineIndicator('sma1', 'overlay', candles.map((c) => c.close + 1));
    const rsi = lineIndicator('rsi1', 'pane', candles.map((_, i) => i));
    h.chart.setData(candles, META);
    h.chart.setIndicators([sma, rsi]);
    h.env.flushFrames();
    const states: (CrosshairState | null)[] = [];
    h.chart.on('crosshair', (s) => states.push(s));

    // Slightly off-centre: still bar 250.
    firePointer(h.root, 'pointermove', h.xOfBar(250, 300) + 3, 120);
    h.env.flushFrames();
    expect(states).toHaveLength(1);
    const state = states[0] as CrosshairState;
    expect(state.index).toBe(250);
    expect(state.candle).toEqual(candles[250]);
    expect(state.prevClose).toBe(candles[249].close);
    expect(typeof state.price).toBe('number');
    expect(state.indicatorValues).toEqual([
      { id: 'sma1', values: [candles[250].close + 1] },
      { id: 'rsi1', values: [250] },
    ]);

    // The overlay shows the time and the price under the pointer.
    const overlayTexts = textsDrawn(h, h.overlay);
    expect(overlayTexts.some((t) => /\d{2}:\d{2}/.test(t))).toBe(true);
    expect(overlayTexts).toContain((state.price as number).toFixed(2));

    // Several moves in one frame produce one event.
    firePointer(h.root, 'pointermove', h.xOfBar(240, 300), 120);
    firePointer(h.root, 'pointermove', h.xOfBar(230, 300), 125);
    firePointer(h.root, 'pointermove', h.xOfBar(220, 300), 130);
    h.env.flushFrames();
    expect(states).toHaveLength(2);
    expect(states[1]?.index).toBe(220);

    // Over an indicator pane there is no price, but the bar is still reported.
    const layout = h.chart.getLayout() as ChartLayout;
    firePointer(h.root, 'pointermove', h.xOfBar(220, 300), layout.panes[1].top + 10);
    h.env.flushFrames();
    expect(states[2]?.index).toBe(220);
    expect(states[2]?.price).toBeNull();

    // Right of the newest bar the crosshair clamps to it.
    firePointer(h.root, 'pointermove', h.plotWidth() - 2, 100);
    h.env.flushFrames();
    expect(states[3]?.index).toBe(299);

    firePointer(h.root, 'pointerleave', 900, 100);
    h.env.flushFrames();
    expect(states[states.length - 1]).toBeNull();
    // No duplicate null.
    firePointer(h.root, 'pointerleave', 900, 100);
    h.env.flushFrames();
    expect(states.filter((s) => s === null)).toHaveLength(1);
  });

  it('re-emits the crosshair when the bar under it changes', () => {
    const h = setup();
    const candles = makeCandles(300);
    h.chart.setData(candles, META);
    h.env.flushFrames();
    const states: (CrosshairState | null)[] = [];
    h.chart.on('crosshair', (s) => states.push(s));
    firePointer(h.root, 'pointermove', h.xOfBar(299, 300), 120);
    h.env.flushFrames();
    expect(states).toHaveLength(1);
    h.chart.updateLast({ ...candles[299], close: candles[299].close + 2 });
    h.env.flushFrames();
    expect(states).toHaveLength(2);
    expect(states[1]?.candle.close).toBe(candles[299].close + 2);
  });

  it('dragging the plot pans, with a grabbing cursor', () => {
    const h = setup();
    const candles = makeCandles(600);
    h.chart.setData(candles, META);
    h.env.flushFrames();
    const before = h.chart.getVisibleRange() as VisibleRange;
    expect(h.root.style.cursor).toBe('crosshair');

    firePointer(h.root, 'pointerdown', 400, 200, { buttons: 1 });
    firePointer(h.root, 'pointermove', 410, 200, { buttons: 1 });
    expect(h.root.style.cursor).toBe('grabbing');
    firePointer(h.root, 'pointermove', 410 + 20 * BAR, 260, { buttons: 1 });
    firePointer(h.root, 'pointerup', 410 + 20 * BAR, 260);
    h.env.flushFrames();
    const after = h.chart.getVisibleRange() as VisibleRange;
    expect(after.to).toBe(before.to - 20 * 60_000 + OFFSET * 60_000);
    expect(after.atRealtime).toBe(false);
    expect(h.root.style.cursor).toBe('crosshair');

    // Right mouse button does nothing.
    firePointer(h.root, 'pointerdown', 400, 200, { button: 2, buttons: 2 });
    firePointer(h.root, 'pointermove', 100, 200, { buttons: 2 });
    firePointer(h.root, 'pointerup', 100, 200, { button: 2 });
    expect(h.chart.getVisibleRange()).toEqual(after);
  });

  it('a drag released over the price axis does not leave its crosshair behind', () => {
    const h = setup();
    h.chart.setData(makeCandles(600), META);
    h.env.flushFrames();
    const states: (CrosshairState | null)[] = [];
    h.chart.on('crosshair', (s) => states.push(s));
    const axisX = h.plotWidth() + 10;

    firePointer(h.root, 'pointerdown', 400, 200, { buttons: 1 });
    firePointer(h.root, 'pointermove', 500, 200, { buttons: 1 });
    firePointer(h.root, 'pointermove', axisX, 200, { buttons: 1 });
    h.env.flushFrames();
    expect(states[states.length - 1]).not.toBeNull();
    firePointer(h.root, 'pointerup', axisX, 200);
    h.env.flushFrames();
    expect(states[states.length - 1]).toBeNull();
    expect(h.root.style.cursor).toBe('ns-resize');

    // Released over the plot, it stays under the pointer as usual.
    firePointer(h.root, 'pointerdown', 400, 200, { buttons: 1 });
    firePointer(h.root, 'pointermove', 450, 200, { buttons: 1 });
    firePointer(h.root, 'pointermove', 460, 200, { buttons: 1 });
    firePointer(h.root, 'pointerup', 460, 200);
    h.env.flushFrames();
    expect(states[states.length - 1]).not.toBeNull();
  });

  it('panning to the left edge by dragging asks for history', () => {
    const h = setup();
    const candles = makeCandles(150);
    const requests: number[] = [];
    h.chart.on('needHistory', (t) => requests.push(t));
    h.chart.setData(candles, META);
    h.env.flushFrames();
    expect(requests).toHaveLength(0);
    firePointer(h.root, 'pointerdown', 100, 200, { buttons: 1 });
    firePointer(h.root, 'pointermove', 110, 200, { buttons: 1 });
    firePointer(h.root, 'pointermove', 110 + 60 * BAR, 200, { buttons: 1 });
    firePointer(h.root, 'pointerup', 110 + 60 * BAR, 200);
    h.env.flushFrames();
    expect(requests).toEqual([candles[0].time]);
  });

  it('the wheel zooms about the cursor, pans sideways and is only consumed over the chart', () => {
    const h = setup();
    const candles = makeCandles(1000);
    h.chart.setData(candles, META);
    h.env.flushFrames();
    const states: (CrosshairState | null)[] = [];
    h.chart.on('crosshair', (s) => states.push(s));
    const x = h.xOfBar(960, 1000);
    firePointer(h.root, 'pointermove', x, 150);
    h.env.flushFrames();
    expect(states[0]?.index).toBe(960);
    const before = h.chart.getVisibleRange() as VisibleRange;

    const zoomIn = fireWheel(h.root, x, 150, { deltaY: -240 });
    expect(zoomIn.defaultPrevented).toBe(true);
    h.env.flushFrames();
    const zoomed = h.chart.getVisibleRange() as VisibleRange;
    expect(zoomed.bars).toBeLessThan(before.bars);
    // The bar under the cursor did not move.
    expect(states[states.length - 1]?.index).toBe(960);

    // Line-mode deltas and ctrl+wheel (trackpad pinch) also zoom.
    fireWheel(h.root, x, 150, { deltaY: 6, deltaMode: 1 });
    expect((h.chart.getVisibleRange() as VisibleRange).bars).toBeGreaterThan(zoomed.bars);
    const pinch = fireWheel(h.root, x, 150, { deltaY: -20, ctrlKey: true });
    expect(pinch.defaultPrevented).toBe(true);
    expect((h.chart.getVisibleRange() as VisibleRange).bars).toBeLessThan(before.bars);

    // Horizontal wheel pans: scrolling left reveals older bars.
    h.chart.resetView();
    const pan = fireWheel(h.root, x, 150, { deltaX: -30 * BAR, deltaY: 2 });
    expect(pan.defaultPrevented).toBe(true);
    const panned = h.chart.getVisibleRange() as VisibleRange;
    expect(panned.to).toBe(before.to - (30 - OFFSET) * 60_000);
    // Shift + vertical wheel pans too.
    fireWheel(h.root, x, 150, { deltaY: 10 * BAR, shiftKey: true });
    expect((h.chart.getVisibleRange() as VisibleRange).to).toBe(before.to - (20 - OFFSET) * 60_000);
  });

  it('a Safari trackpad pinch (gesture events) zooms about the cursor', () => {
    const h = setup();
    const candles = makeCandles(600);
    const gesture = (type: string, scale: number, x = 400): Event => {
      const event = new Event(type, { bubbles: true, cancelable: true });
      Object.assign(event, { scale, clientX: x, clientY: 200 });
      h.root.dispatchEvent(event);
      return event;
    };
    // Without data the browser keeps its default behaviour.
    expect(gesture('gesturestart', 1).defaultPrevented).toBe(false);

    h.chart.setData(candles, META);
    h.env.flushFrames();
    const before = h.chart.getVisibleRange() as VisibleRange;
    const anchorTime = (h.host.coords() as NonNullable<ReturnType<DrawingLayerHost['coords']>>).xToTime(400);
    expect(gesture('gesturestart', 1).defaultPrevented).toBe(true);
    expect(gesture('gesturechange', 1.25).defaultPrevented).toBe(true);
    gesture('gesturechange', 1.6);
    gesture('gestureend', 1.6);
    h.env.flushFrames();
    const after = h.chart.getVisibleRange() as VisibleRange;
    // Scale 1.6 overall: bars are 1.6x wider, so fewer fit, and the bar under the cursor stayed put.
    expect(after.bars).toBeLessThan(before.bars);
    expect(after.bars).toBeGreaterThan(before.bars / 1.6 - 3);
    expect(h.host.coords()?.xToTime(400)).toBeCloseTo(anchorTime, -3);

    // A touch-screen pinch is handled through pointer events; gesture events must not double it.
    firePointer(h.root, 'pointerdown', 300, 200, { pointerId: 11, pointerType: 'touch' });
    gesture('gesturestart', 1);
    gesture('gesturechange', 2);
    firePointer(h.root, 'pointerup', 300, 200, { pointerId: 11, pointerType: 'touch' });
    h.env.flushFrames();
    expect(h.chart.getVisibleRange()?.bars).toBe(after.bars);

    // Events without a usable scale are ignored.
    const odd = new Event('gesturechange', { bubbles: true, cancelable: true });
    h.root.dispatchEvent(odd);
    h.env.flushFrames();
    expect(h.chart.getVisibleRange()?.bars).toBe(after.bars);
  });

  it('dragging the price axis scales manually; double-click returns to auto', () => {
    const h = setup();
    const candles = makeCandles(300);
    h.chart.setData(candles, META);
    h.env.flushFrames();
    const axisX = h.plotWidth() + 10;
    firePointer(h.root, 'pointermove', axisX, 200);
    expect(h.root.style.cursor).toBe('ns-resize');

    const priceAt = (y: number): number => {
      const states: (CrosshairState | null)[] = [];
      const off = h.chart.on('crosshair', (s) => states.push(s));
      firePointer(h.root, 'pointermove', 300, y);
      h.env.flushFrames();
      firePointer(h.root, 'pointerleave', 900, y);
      h.env.flushFrames();
      off();
      return (states[0] as CrosshairState).price as number;
    };
    const autoSpan = priceAt(50) - priceAt(350);

    firePointer(h.root, 'pointerdown', axisX, 200, { buttons: 1 });
    firePointer(h.root, 'pointermove', axisX, 300, { buttons: 1 });
    firePointer(h.root, 'pointerup', axisX, 300);
    h.env.flushFrames();
    const wideSpan = priceAt(50) - priceAt(350);
    expect(wideSpan).toBeGreaterThan(autoSpan * 1.5);
    // Scaling is about the centre of the pane.
    const paneH = (h.chart.getLayout() as ChartLayout).panes[0].height;
    const mid = priceAt(paneH / 2);

    // In manual mode a vertical drag on the plot pans the price scale.
    const top = priceAt(50);
    firePointer(h.root, 'pointerdown', 300, 200, { buttons: 1 });
    firePointer(h.root, 'pointermove', 300, 210, { buttons: 1 });
    firePointer(h.root, 'pointermove', 300, 250, { buttons: 1 });
    firePointer(h.root, 'pointerup', 300, 250);
    h.env.flushFrames();
    expect(priceAt(50)).toBeGreaterThan(top);
    expect(priceAt(paneH / 2 + 40)).toBeCloseTo(mid, 6);

    // Manual mode survives data updates...
    h.chart.updateLast({ ...candles[299], close: 500, high: 500 });
    h.env.flushFrames();
    expect(priceAt(50) - priceAt(350)).toBeCloseTo(wideSpan, 6);

    // ...until the axis is double-clicked.
    h.root.dispatchEvent(new MouseEvent('dblclick', { bubbles: true, clientX: axisX, clientY: 200 }));
    h.env.flushFrames();
    expect(priceAt(50)).toBeGreaterThan(400);
  });

  it('in auto mode a vertical drag does not move the price scale', () => {
    const h = setup();
    h.chart.setData(makeCandles(300), META);
    h.env.flushFrames();
    const texts = (): string[] => {
      h.env.contextOf(h.base).reset();
      h.chart.setPriceLines([]);
      h.env.flushFrames();
      return textsDrawn(h, h.base);
    };
    const before = texts();
    firePointer(h.root, 'pointerdown', 300, 100, { buttons: 1 });
    firePointer(h.root, 'pointermove', 300, 110, { buttons: 1 });
    firePointer(h.root, 'pointermove', 300, 300, { buttons: 1 });
    firePointer(h.root, 'pointerup', 300, 300);
    expect(texts()).toEqual(before);
  });

  it('dragging the time axis zooms; double-clicking the plot resets the view', () => {
    const h = setup();
    h.chart.setData(makeCandles(1000), META);
    h.env.flushFrames();
    const initial = h.chart.getVisibleRange() as VisibleRange;
    const layout = h.chart.getLayout() as ChartLayout;
    const axisY = layout.panes[0].height + 10;
    firePointer(h.root, 'pointermove', 300, axisY);
    expect(h.root.style.cursor).toBe('ew-resize');

    firePointer(h.root, 'pointerdown', 300, axisY, { buttons: 1 });
    firePointer(h.root, 'pointermove', 420, axisY, { buttons: 1 });
    firePointer(h.root, 'pointerup', 420, axisY);
    const zoomed = h.chart.getVisibleRange() as VisibleRange;
    expect(zoomed.bars).toBeLessThan(initial.bars);

    firePointer(h.root, 'pointerdown', 300, 200, { buttons: 1 });
    firePointer(h.root, 'pointerup', 300, 200);
    firePointer(h.root, 'pointerdown', 300, 200, { buttons: 1 });
    firePointer(h.root, 'pointerup', 300, 200);
    h.root.dispatchEvent(new MouseEvent('dblclick', { bubbles: true, clientX: 300, clientY: 200 }));
    expect(h.chart.getVisibleRange()).toEqual(initial);
  });
});

describe('chart engine: touch', () => {
  it('one finger pans and a flick keeps moving briefly', () => {
    const h = setup();
    h.chart.setData(makeCandles(2000), META);
    h.env.flushFrames();
    let clock = 1000;
    vi.spyOn(performance, 'now').mockImplementation(() => clock);
    const touch = { pointerType: 'touch' as const, pointerId: 5 };
    const at = (type: string, x: number, t: number): void => {
      const event = firePointerAt(h.root, type, x, 200, t, touch);
      void event;
    };
    at('pointerdown', 200, 0);
    for (let i = 1; i <= 6; i++) at('pointermove', 200 + i * 20, i * 16);
    h.env.flushFrames();
    const dragged = h.chart.getVisibleRange() as VisibleRange;
    expect(dragged.atRealtime).toBe(false);
    at('pointerup', 320, 100);

    // Each frame advances the clock; the view keeps drifting, then stops by itself.
    let frames = 0;
    while (h.env.pendingFrames() > 0 && frames < 500) {
      clock += 16;
      h.env.flushFramesOnce();
      frames++;
    }
    expect(frames).toBeGreaterThan(3);
    expect(frames).toBeLessThan(500);
    const settled = h.chart.getVisibleRange() as VisibleRange;
    expect(settled.to).toBeLessThan(dragged.to);

    // A new touch stops any momentum immediately.
    at('pointerdown', 200, 2000);
    for (let i = 1; i <= 6; i++) at('pointermove', 200 + i * 20, 2000 + i * 16);
    at('pointerup', 320, 2100);
    at('pointerdown', 300, 2110);
    h.env.flushFrames();
    expect(h.env.pendingFrames()).toBe(0);
    at('pointerup', 300, 2120);
  });

  it('a long press scrubs the crosshair until release', () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    const h = setup();
    const candles = makeCandles(300);
    h.chart.setData(candles, META);
    h.env.flushFrames();
    const states: (CrosshairState | null)[] = [];
    h.chart.on('crosshair', (s) => states.push(s));
    const touch = { pointerType: 'touch' as const, pointerId: 9 };
    const before = h.chart.getVisibleRange();

    firePointer(h.root, 'pointerdown', h.xOfBar(270, 300), 150, touch);
    h.env.flushFrames();
    expect(states).toHaveLength(0);
    vi.advanceTimersByTime(LONG_PRESS_MS - 10);
    h.env.flushFrames();
    expect(states).toHaveLength(0);
    vi.advanceTimersByTime(20);
    h.env.flushFrames();
    expect(states[0]?.index).toBe(270);

    firePointer(h.root, 'pointermove', h.xOfBar(240, 300), 170, touch);
    h.env.flushFrames();
    expect(states[1]?.index).toBe(240);
    // Scrubbing does not pan.
    expect(h.chart.getVisibleRange()).toEqual(before);

    firePointer(h.root, 'pointerup', h.xOfBar(240, 300), 170, touch);
    h.env.flushFrames();
    expect(states[states.length - 1]).toBeNull();

    // Moving before the delay pans instead and cancels the long press.
    firePointer(h.root, 'pointerdown', 300, 150, touch);
    firePointer(h.root, 'pointermove', 340, 150, touch);
    firePointer(h.root, 'pointermove', 380, 150, touch);
    vi.advanceTimersByTime(LONG_PRESS_MS * 2);
    h.env.flushFrames();
    expect(states[states.length - 1]).toBeNull();
    expect(h.chart.getVisibleRange()).not.toEqual(before);
    firePointer(h.root, 'pointerup', 380, 150, touch);
  });

  it('two fingers pinch-zoom about their midpoint and pan', () => {
    const h = setup();
    h.chart.setData(makeCandles(2000), META);
    h.env.flushFrames();
    const before = h.chart.getVisibleRange() as VisibleRange;
    const a = { pointerType: 'touch' as const, pointerId: 1 };
    const b = { pointerType: 'touch' as const, pointerId: 2 };
    firePointer(h.root, 'pointerdown', 300, 200, a);
    firePointer(h.root, 'pointerdown', 400, 200, b);
    // Spread the fingers symmetrically: zoom in 2x about x = 350.
    firePointer(h.root, 'pointermove', 250, 200, a);
    firePointer(h.root, 'pointermove', 450, 200, b);
    h.env.flushFrames();
    const zoomed = h.chart.getVisibleRange() as VisibleRange;
    expect(zoomed.bars).toBeLessThan(before.bars * 0.6);
    expect(zoomed.bars).toBeGreaterThan(before.bars * 0.4);

    // Move both fingers together: pan.
    firePointer(h.root, 'pointermove', 330, 200, a);
    firePointer(h.root, 'pointermove', 530, 200, b);
    h.env.flushFrames();
    expect((h.chart.getVisibleRange() as VisibleRange).to).toBeLessThan(zoomed.to);

    // Lifting one finger continues as a pan with the other; no stray tap or crosshair.
    firePointer(h.root, 'pointerup', 330, 200, a);
    const mid = h.chart.getVisibleRange() as VisibleRange;
    firePointer(h.root, 'pointermove', 570, 200, b);
    expect((h.chart.getVisibleRange() as VisibleRange).to).toBeLessThan(mid.to);
    firePointer(h.root, 'pointerup', 570, 200, b);
  });

  it('a double tap resets the view; a cancelled touch is forgotten', () => {
    const h = setup();
    h.chart.setData(makeCandles(1000), META);
    h.env.flushFrames();
    const initial = h.chart.getVisibleRange() as VisibleRange;
    h.chart.zoomBy(3);
    h.chart.panBy(-200);
    const touch = { pointerType: 'touch' as const, pointerId: 3 };

    firePointer(h.root, 'pointerdown', 300, 200, touch);
    firePointer(h.root, 'pointercancel', 300, 200, touch);
    firePointer(h.root, 'pointerdown', 300, 200, touch);
    firePointer(h.root, 'pointerup', 300, 200, touch);
    expect(h.chart.getVisibleRange()).not.toEqual(initial);
    firePointer(h.root, 'pointerdown', 304, 203, touch);
    firePointer(h.root, 'pointerup', 304, 203, touch);
    expect(h.chart.getVisibleRange()).toEqual(initial);

    // The browser's own dblclick for the same gesture is ignored.
    h.chart.zoomBy(3);
    const zoomed = h.chart.getVisibleRange();
    h.root.dispatchEvent(new MouseEvent('dblclick', { bubbles: true, clientX: 300, clientY: 200 }));
    expect(h.chart.getVisibleRange()).toEqual(zoomed);
  });
});

describe('chart engine: keyboard', () => {
  it('arrow keys move a crosshair bar by bar and announce it politely', () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    const h = setup();
    const candles = makeCandles(300);
    h.chart.setData(candles, META);
    h.env.flushFrames();
    const states: (CrosshairState | null)[] = [];
    h.chart.on('crosshair', (s) => states.push(s));
    const live = h.root.querySelector('[aria-live]') as HTMLElement;

    // The first press shows the crosshair on the newest visible bar.
    expect(fireKey(h.root, 'ArrowLeft').defaultPrevented).toBe(true);
    h.env.flushFrames();
    expect(states[0]?.index).toBe(299);
    expect(states[0]?.price).toBeCloseTo(candles[299].close, 6);

    fireKey(h.root, 'ArrowLeft');
    fireKey(h.root, 'ArrowLeft');
    h.env.flushFrames();
    expect(states[states.length - 1]?.index).toBe(297);
    fireKey(h.root, 'ArrowLeft', { shiftKey: true });
    h.env.flushFrames();
    expect(states[states.length - 1]?.index).toBe(287);
    fireKey(h.root, 'ArrowRight');
    h.env.flushFrames();
    expect(states[states.length - 1]?.index).toBe(288);
    expect(states[states.length - 1]?.price).toBeCloseTo(candles[288].close, 6);

    // Debounced: nothing yet, then one announcement for the final bar.
    expect(live.textContent).toBe('');
    vi.advanceTimersByTime(ANNOUNCE_DELAY_MS + 1);
    expect(live.textContent).toMatch(/^[A-Z][a-z]{2} \d{1,2}, \d{2}:\d{2}\. Open [\d.]+, high [\d.]+, low [\d.]+, close [\d.]+, volume 1\.29K$/);
    expect(live.textContent).toContain(`close ${candles[288].close.toFixed(2)}`);

    // Moving past the edge of the viewport scrolls it.
    const first = (h.chart.getVisibleRange() as VisibleRange).from;
    for (let i = 0; i < 12; i++) fireKey(h.root, 'ArrowLeft', { shiftKey: true });
    h.env.flushFrames();
    expect(states[states.length - 1]?.index).toBe(168);
    expect((h.chart.getVisibleRange() as VisibleRange).from).toBeLessThan(first);
    expect((h.chart.getVisibleRange() as VisibleRange).from).toBeLessThanOrEqual(candles[168].time);

    // Escape hides it; a second Escape is left for the page.
    expect(fireKey(h.root, 'Escape').defaultPrevented).toBe(true);
    h.env.flushFrames();
    expect(states[states.length - 1]).toBeNull();
    expect(fireKey(h.root, 'Escape').defaultPrevented).toBe(false);
  });

  it('Home and End jump to the oldest and newest bar', () => {
    const h = setup();
    const candles = makeCandles(600);
    const requests: number[] = [];
    h.chart.on('needHistory', (t) => requests.push(t));
    h.chart.setData(candles, META);
    h.env.flushFrames();
    const states: (CrosshairState | null)[] = [];
    h.chart.on('crosshair', (s) => states.push(s));

    expect(fireKey(h.root, 'Home').defaultPrevented).toBe(true);
    h.env.flushFrames();
    expect(states[states.length - 1]?.index).toBe(0);
    const atStart = h.chart.getVisibleRange() as VisibleRange;
    expect(atStart.from).toBe(candles[0].time);
    expect(atStart.atRealtime).toBe(false);
    expect(requests).toEqual([candles[0].time]);

    expect(fireKey(h.root, 'End').defaultPrevented).toBe(true);
    h.env.flushFrames();
    expect(states[states.length - 1]?.index).toBe(599);
    const atEnd = h.chart.getVisibleRange() as VisibleRange;
    expect(atEnd.to).toBe(candles[599].time);
    expect(atEnd.atRealtime).toBe(true);
  });

  it('Home brings the oldest bar on screen even fully zoomed in on a phone-sized chart', () => {
    const h = setup(300, 400);
    const candles = makeCandles(200);
    h.chart.setData(candles, META);
    h.env.flushFrames();
    for (let i = 0; i < 12; i++) h.chart.zoomBy(2);
    h.env.flushFrames();
    // Fewer than five 80 px slots fit, so the "keep five bars" scroll limit must give way.
    expect((h.chart.getVisibleRange() as VisibleRange).bars).toBeLessThan(5);
    const states: (CrosshairState | null)[] = [];
    h.chart.on('crosshair', (s) => states.push(s));

    fireKey(h.root, 'Home');
    h.env.flushFrames();
    expect(states[states.length - 1]?.index).toBe(0);
    expect((h.chart.getVisibleRange() as VisibleRange).from).toBe(candles[0].time);
    // The crosshair's vertical line is drawn, i.e. bar 0 is inside the plot.
    const coords = h.host.coords();
    expect(coords).not.toBeNull();
    expect(coords?.timeToX(candles[0].time)).toBeGreaterThanOrEqual(40);

    // End: the newest bar is wholly inside the plot too (80 px slots on a ~240 px plot).
    fireKey(h.root, 'End');
    h.env.flushFrames();
    expect(states[states.length - 1]?.index).toBe(199);
    const newestX = h.host.coords()?.timeToX(candles[199].time) ?? NaN;
    expect(newestX - 40).toBeGreaterThanOrEqual(0);
    expect(newestX + 40).toBeLessThanOrEqual(h.plotWidth());
    expect((h.chart.getVisibleRange() as VisibleRange).atRealtime).toBe(true);

    // A range preset over the first three bars shows exactly those.
    h.chart.setVisibleTimeRange(candles[0].time, candles[2].time);
    h.env.flushFrames();
    const range = h.chart.getVisibleRange() as VisibleRange;
    expect(range.from).toBe(candles[0].time);
    expect(range.to).toBe(candles[2].time);
  });

  it('+ and - zoom, 0 and R reset, and unrelated keys are left alone', () => {
    const h = setup();
    h.chart.setData(makeCandles(1000), META);
    h.env.flushFrames();
    const initial = h.chart.getVisibleRange() as VisibleRange;

    expect(fireKey(h.root, '+').defaultPrevented).toBe(true);
    const zoomedIn = h.chart.getVisibleRange() as VisibleRange;
    expect(zoomedIn.bars).toBeLessThan(initial.bars);
    expect(fireKey(h.root, '=').defaultPrevented).toBe(true);
    expect((h.chart.getVisibleRange() as VisibleRange).bars).toBeLessThan(zoomedIn.bars);
    expect(fireKey(h.root, '-').defaultPrevented).toBe(true);
    expect(fireKey(h.root, '-').defaultPrevented).toBe(true);
    expect(fireKey(h.root, '-').defaultPrevented).toBe(true);
    expect((h.chart.getVisibleRange() as VisibleRange).bars).toBeGreaterThan(initial.bars);

    expect(fireKey(h.root, '0').defaultPrevented).toBe(true);
    expect(h.chart.getVisibleRange()).toEqual(initial);
    h.chart.zoomBy(2);
    expect(fireKey(h.root, 'r').defaultPrevented).toBe(true);
    expect(h.chart.getVisibleRange()).toEqual(initial);
    h.chart.zoomBy(2);
    expect(fireKey(h.root, 'R', { shiftKey: true }).defaultPrevented).toBe(true);
    expect(h.chart.getVisibleRange()).toEqual(initial);

    // Not trapped: Tab, modified keys, letters, and vertical arrows without a drawing tool.
    for (const [key, init] of [
      ['Tab', {}],
      ['Tab', { shiftKey: true }],
      ['r', { ctrlKey: true }],
      ['r', { metaKey: true }],
      ['0', { ctrlKey: true }],
      ['+', { metaKey: true }],
      ['ArrowLeft', { altKey: true }],
      ['a', {}],
      ['F5', {}],
      ['ArrowUp', {}],
      ['ArrowDown', {}],
      ['Delete', {}],
      ['Backspace', {}],
      ['PageDown', {}],
    ] as [string, KeyboardEventInit][]) {
      expect(fireKey(h.root, key, init).defaultPrevented).toBe(false);
    }
    expect(h.chart.getVisibleRange()).toEqual(initial);
  });

  it('losing focus hides the keyboard crosshair; the mouse takes it over', () => {
    const h = setup();
    h.chart.setData(makeCandles(300), META);
    h.env.flushFrames();
    const states: (CrosshairState | null)[] = [];
    h.chart.on('crosshair', (s) => states.push(s));
    fireKey(h.root, 'ArrowLeft');
    h.env.flushFrames();
    // Pointer leaving does not hide a keyboard crosshair.
    firePointer(h.root, 'pointerleave', 900, 100);
    h.env.flushFrames();
    expect(states[states.length - 1]).not.toBeNull();
    h.root.dispatchEvent(new FocusEvent('blur'));
    h.env.flushFrames();
    expect(states[states.length - 1]).toBeNull();

    fireKey(h.root, 'ArrowLeft');
    firePointer(h.root, 'pointermove', h.xOfBar(250, 300), 100);
    h.env.flushFrames();
    expect(states[states.length - 1]?.index).toBe(250);
    // Arrow keys carry on from where the mouse was.
    fireKey(h.root, 'ArrowLeft');
    fireKey(h.root, 'ArrowLeft');
    h.env.flushFrames();
    expect(states[states.length - 1]?.index).toBe(248);
  });
});

describe('chart engine: drawing layer integration', () => {
  it('forwards the public drawing API to the layer', () => {
    const h = setup();
    const drawing = { id: 'd1', type: 'hline' as const, points: [{ time: 1, price: 2 }], color: '#4f8ff7', lineWidth: 2, lineStyle: 'solid' as const };
    h.chart.setDrawings([drawing]);
    h.chart.setDrawingTool('trendline');
    h.chart.setSelectedDrawing('d1');
    h.chart.setDrawingStyle({ color: '#e08a1e', lineWidth: 1, lineStyle: 'dashed' });
    expect(h.layer.getDrawings()).toEqual([drawing]);
    expect(h.layer.getTool()).toBe('trendline');
    expect(h.layer.getSelected()).toBe('d1');
    expect(h.layer.log).toContain('style');
  });

  it('relays layer callbacks as chart events', () => {
    const h = setup();
    const events: string[] = [];
    h.chart.on('drawingsChange', (list, change) => events.push(`change:${list.length}:${change.kind}:${change.id}`));
    h.chart.on('drawingSelect', (id) => events.push(`select:${id}`));
    h.chart.on('toolDone', () => events.push('toolDone'));
    const drawing = { id: 'd1', type: 'hline' as const, points: [{ time: 1, price: 2 }], color: '#4f8ff7', lineWidth: 2, lineStyle: 'solid' as const };
    h.host.onChange([drawing], { kind: 'add', id: 'd1' });
    h.host.onSelect('d1');
    h.host.onToolDone();
    h.host.onSelect(null);
    expect(events).toEqual(['change:1:add:d1', 'select:d1', 'toolDone', 'select:null']);
    expect(h.host.formatPrice?.(1234.5)).toBe('1,234.50');
  });

  it('forwards staying in drawing mode and locking all drawings to the layer', () => {
    const h = setup();
    h.chart.setKeepDrawingTool(true);
    h.chart.setDrawingsLocked(true);
    h.chart.setKeepDrawingTool(false);
    h.chart.setDrawingsLocked(false);
    expect(h.layer.log.filter((entry) => entry.startsWith('keep:') || entry.startsWith('lockAll:'))).toEqual([
      'keep:on',
      'lockAll:on',
      'keep:off',
      'lockAll:off',
    ]);
  });

  it('takes a measurement away when another symbol is charted, and keeps it for the same symbol', () => {
    const h = setup();
    const candles = makeCandles(300);
    h.chart.setData(candles, META);
    h.env.flushFrames();
    h.layer.measuring = true;
    // Another interval or a reload of the same symbol: the measured prices still belong to it.
    h.chart.setData(candles, { ...META, interval: '5m' });
    h.chart.setData(candles.slice(0, 200), META);
    expect(h.layer.measuring).toBe(true);
    expect(h.layer.log).not.toContain('clearMeasurement');
    // Its numbers are the old symbol's: they must not sit on the new symbol's chart.
    h.chart.setData([], { ...META, symbol: 'OTHER' });
    expect(h.layer.measuring).toBe(false);
    expect(h.layer.log.filter((entry) => entry === 'clearMeasurement')).toHaveLength(1);
  });

  it('offers Escape to the layer while a measurement is shown, with nothing selected and no tool armed', () => {
    const h = setup();
    h.chart.setData(makeCandles(300), META);
    h.env.flushFrames();
    fireKey(h.root, 'Escape');
    expect(h.layer.log).not.toContain('key:Escape');

    h.layer.measuring = true;
    h.layer.consumeKeys.add('Escape');
    expect(fireKey(h.root, 'Escape').defaultPrevented).toBe(true);
    expect(h.layer.log).toContain('key:Escape');
    // Arrows the layer has no use for still move the crosshair.
    fireKey(h.root, 'ArrowLeft');
    expect(h.layer.log).toContain('key:ArrowLeft');
  });

  it('zooms to the range the zoom tool reports and says that it did', () => {
    const h = setup();
    const candles = makeCandles(500);
    h.chart.setData(candles, META);
    h.env.flushFrames();
    const ranges: VisibleRange[] = [];
    let zoomed = 0;
    h.chart.on('visibleRange', (range) => ranges.push(range));
    h.chart.on('zoomArea', () => {
      zoomed += 1;
    });
    h.host.onZoomRange?.(candles[400].time, candles[449].time);
    h.env.flushFrames();
    expect(zoomed).toBe(1);
    const last = ranges[ranges.length - 1];
    expect(last.from).toBeLessThanOrEqual(candles[400].time);
    expect(last.to).toBeGreaterThanOrEqual(candles[449].time);
    expect(last.bars).toBeLessThan(60);
  });

  it('provides coordinate transforms for the price pane', () => {
    const h = setup(800, 500, { magnet: true });
    expect(h.host.coords()).toBeNull();
    const candles = makeCandles(300);
    h.chart.setData(candles, { ...META, minTick: 0.05 });
    h.chart.setIndicators([lineIndicator('rsi', 'pane', candles.map(() => 50))]);
    h.env.flushFrames();
    const coords = h.host.coords();
    if (!coords) throw new Error('expected coords');
    const layout = h.chart.getLayout() as ChartLayout;
    expect(coords.width).toBe(layout.plotWidth);
    expect(coords.height).toBe(layout.panes[0].height);
    expect(coords.minTick).toBe(0.05);
    // One nominal bar, so the layer can nudge drawings by exactly one bar.
    expect(coords.barStep).toBe(60_000);

    const bar = candles[250];
    expect(coords.timeToX(bar.time)).toBeCloseTo(h.xOfBar(250, 300));
    expect(coords.xToTime(h.xOfBar(250, 300))).toBeCloseTo(bar.time);
    // Halfway between two bars, and beyond the newest bar.
    expect(coords.timeToX(bar.time + 30_000)).toBeCloseTo(h.xOfBar(250, 300) + BAR / 2);
    expect(coords.timeToX(candles[299].time + 3 * 60_000)).toBeCloseTo(h.xOfBar(299, 300) + 3 * BAR);
    expect(coords.xToTime(h.xOfBar(299, 300) + 2 * BAR)).toBeCloseTo(candles[299].time + 2 * 60_000);
    expect(coords.yToPrice(coords.priceToY(bar.close))).toBeCloseTo(bar.close);
    expect(coords.priceToY(bar.high)).toBeLessThan(coords.priceToY(bar.low));
    expect(coords.priceToY(bar.high)).toBeGreaterThan(0);
    expect(coords.priceToY(bar.low)).toBeLessThan(coords.height);

    // Magnet: nearest of O/H/L/C on the bar under x, within the radius.
    const x = h.xOfBar(250, 300) + 2;
    expect(coords.snap(x, coords.priceToY(bar.high) - 3, 8)).toEqual({ time: bar.time, price: bar.high });
    expect(coords.snap(x, coords.priceToY(bar.low) + 2, 8)).toEqual({ time: bar.time, price: bar.low });
    expect(coords.snap(x, coords.priceToY(bar.high) - 30, 8)).toBeNull();
    expect(coords.snap(h.xOfBar(299, 300) + 5 * BAR, 100, 50)).toBeNull();
    h.chart.setMagnet(false);
    expect(coords.snap(x, coords.priceToY(bar.high), 8)).toBeNull();

    // Transforms track the view immediately, without waiting for a frame.
    h.chart.panBy(-10);
    expect(h.host.coords()?.timeToX(bar.time)).toBeCloseTo(h.xOfBar(250, 300) + 10 * BAR);
  });

  it('paints drawings inside the price pane clip, after the series', () => {
    const h = setup();
    h.chart.setData(makeCandles(300), META);
    h.env.flushFrames();
    const base = h.env.contextOf(h.base);
    base.reset();
    h.layer.log.length = 0;
    const originalRender = h.layer.render;
    let callsBeforeRender = -1;
    h.layer.render = (ctx) => {
      callsBeforeRender = base.calls.length;
      originalRender(ctx);
    };
    h.host.requestRender();
    h.env.flushFrames();
    expect(h.layer.log).toEqual(['render']);
    const before = base.calls.slice(0, callsBeforeRender).map((c) => c.name);
    expect(before).toContain('clip');
    expect(before).toContain('translate');
    expect(before.filter((n) => n === 'fill').length).toBeGreaterThan(0);
    expect(before.filter((n) => n === 'save').length).toBeGreaterThan(before.filter((n) => n === 'restore').length);
  });

  it('offers pointers in the price pane to the layer first', () => {
    const h = setup();
    const candles = makeCandles(600);
    h.chart.setData(candles, META);
    h.chart.setIndicators([lineIndicator('rsi', 'pane', candles.map(() => 50))]);
    h.env.flushFrames();
    const layout = h.chart.getLayout() as ChartLayout;
    const before = h.chart.getVisibleRange();

    // Not consumed: the layer saw the press, the chart pans, and the layer gets no more of it.
    h.layer.log.length = 0;
    firePointer(h.root, 'pointerdown', 300, 200, { buttons: 1, shiftKey: true });
    expect(h.layer.log).toEqual(['down']);
    expect(h.layer.lastPointer).toEqual({ x: 300, y: 200, pointerType: 'mouse', shiftKey: true });
    firePointer(h.root, 'pointermove', 400, 200, { buttons: 1 });
    firePointer(h.root, 'pointermove', 460, 200, { buttons: 1 });
    firePointer(h.root, 'pointerup', 460, 200);
    expect(h.layer.log).toEqual(['down']);
    expect(h.chart.getVisibleRange()).not.toEqual(before);
    h.chart.resetView();

    // Consumed: the layer owns the pointer until release and the chart does not pan.
    h.layer.consumePointer = true;
    h.layer.log.length = 0;
    firePointer(h.root, 'pointerdown', 300, 200, { buttons: 1 });
    firePointer(h.root, 'pointermove', 400, 220, { buttons: 1 });
    firePointer(h.root, 'pointermove', 900, 600, { buttons: 1 });
    firePointer(h.root, 'pointerup', 900, 600);
    expect(h.layer.log).toEqual(['down', 'move', 'move', 'up']);
    expect(h.layer.lastPointer).toEqual({ x: 900, y: 600, pointerType: 'mouse', shiftKey: false });
    expect(h.chart.getVisibleRange()).toEqual(before);
    // A double-click that the layer consumed does not reset the view.
    h.chart.zoomBy(2);
    const zoomed = h.chart.getVisibleRange();
    firePointer(h.root, 'pointerdown', 300, 200, { buttons: 1 });
    firePointer(h.root, 'pointerup', 300, 200);
    h.root.dispatchEvent(new MouseEvent('dblclick', { bubbles: true, clientX: 300, clientY: 200 }));
    expect(h.chart.getVisibleRange()).toEqual(zoomed);
    h.chart.resetView();

    // Presses in an indicator pane or on an axis are not the layer's business.
    h.layer.log.length = 0;
    firePointer(h.root, 'pointerdown', 300, layout.panes[1].top + 10, { buttons: 1 });
    firePointer(h.root, 'pointerup', 300, layout.panes[1].top + 10);
    firePointer(h.root, 'pointerdown', layout.plotWidth + 10, 100, { buttons: 1 });
    firePointer(h.root, 'pointerup', layout.plotWidth + 10, 100);
    expect(h.layer.log).toEqual([]);

    // Hover is forwarded in the price pane only, and the layer picks the cursor.
    h.layer.cursor = 'move';
    firePointer(h.root, 'pointermove', 200, 100);
    expect(h.layer.log).toEqual(['move']);
    expect(h.root.style.cursor).toBe('move');
    firePointer(h.root, 'pointermove', 200, layout.panes[1].top + 10);
    expect(h.layer.log).toEqual(['move']);
    expect(h.root.style.cursor).toBe('crosshair');

    // A cancelled pointer the layer owned is reported to it.
    h.layer.log.length = 0;
    firePointer(h.root, 'pointerdown', 300, 200, { buttons: 1 });
    firePointer(h.root, 'pointercancel', 300, 200);
    expect(h.layer.log).toEqual(['down', 'cancel']);
  });

  it('suppresses pan and zoom while the layer is busy and forwards everything to it', () => {
    const h = setup();
    const candles = makeCandles(600);
    h.chart.setData(candles, META);
    h.chart.setIndicators([lineIndicator('rsi', 'pane', candles.map(() => 50))]);
    h.env.flushFrames();
    const layout = h.chart.getLayout() as ChartLayout;
    const before = h.chart.getVisibleRange();
    h.layer.busy = true;
    h.layer.log.length = 0;

    // Hover outside the price pane still reaches the layer.
    firePointer(h.root, 'pointermove', 200, layout.panes[1].top + 10);
    expect(h.layer.log).toEqual(['move']);
    // The wheel is swallowed (the page must not scroll mid-drawing) but does not zoom.
    expect(fireWheel(h.root, 200, 100, { deltaY: -300 }).defaultPrevented).toBe(true);
    expect(h.chart.getVisibleRange()).toEqual(before);
    // A press the layer declines does not start a pan, even outside the price pane.
    h.layer.log.length = 0;
    firePointer(h.root, 'pointerdown', 300, layout.panes[1].top + 10, { buttons: 1 });
    firePointer(h.root, 'pointermove', 500, layout.panes[1].top + 10, { buttons: 1 });
    firePointer(h.root, 'pointerup', 500, layout.panes[1].top + 10);
    expect(h.layer.log[0]).toBe('down');
    expect(h.chart.getVisibleRange()).toEqual(before);
    // A second finger does not start a pinch.
    const a = { pointerType: 'touch' as const, pointerId: 1 };
    const b = { pointerType: 'touch' as const, pointerId: 2 };
    firePointer(h.root, 'pointerdown', 300, 200, a);
    firePointer(h.root, 'pointerdown', 400, 200, b);
    firePointer(h.root, 'pointermove', 200, 200, a);
    firePointer(h.root, 'pointermove', 500, 200, b);
    firePointer(h.root, 'pointerup', 200, 200, a);
    firePointer(h.root, 'pointerup', 500, 200, b);
    expect(h.chart.getVisibleRange()).toEqual(before);
  });

  it('Enter and Space click at the keyboard crosshair; arrows drive the price while a tool is armed', () => {
    const h = setup();
    const candles = makeCandles(300);
    h.chart.setData(candles, META);
    h.env.flushFrames();
    const states: (CrosshairState | null)[] = [];
    h.chart.on('crosshair', (s) => states.push(s));
    h.chart.setDrawingTool('trendline');
    h.layer.log.length = 0;

    // First Enter only shows the crosshair (and lets the preview follow it).
    expect(fireKey(h.root, 'Enter').defaultPrevented).toBe(true);
    expect(h.layer.log).toEqual(['move']);
    fireKey(h.root, 'ArrowLeft');
    fireKey(h.root, 'ArrowLeft');
    h.env.flushFrames();
    expect(states[states.length - 1]?.index).toBe(297);
    // The layer was asked about each arrow first (it declined), then saw the crosshair move.
    expect(h.layer.log.filter((l) => l !== 'render')).toEqual(['move', 'key:ArrowLeft', 'move', 'key:ArrowLeft', 'move']);

    // Up / Down move the crosshair price (Shift = 10x) only while a tool is armed.
    const priceBefore = states[states.length - 1]?.price as number;
    expect(fireKey(h.root, 'ArrowUp').defaultPrevented).toBe(true);
    h.env.flushFrames();
    const priceUp = states[states.length - 1]?.price as number;
    expect(priceUp).toBeGreaterThan(priceBefore);
    fireKey(h.root, 'ArrowDown', { shiftKey: true });
    h.env.flushFrames();
    const priceDown = states[states.length - 1]?.price as number;
    expect(priceBefore - priceDown).toBeCloseTo((priceUp - priceBefore) * 9, 6);
    // While a tool is armed, moving bars keeps the chosen price.
    fireKey(h.root, 'ArrowLeft');
    h.env.flushFrames();
    expect(states[states.length - 1]?.price).toBeCloseTo(priceDown, 6);

    // Enter: move + down + up at the crosshair, in price-pane coordinates.
    h.layer.log.length = 0;
    expect(fireKey(h.root, 'Enter').defaultPrevented).toBe(true);
    expect(h.layer.log).toEqual(['move', 'down', 'up']);
    const coords = h.host.coords();
    expect(h.layer.lastPointer?.pointerType).toBe('mouse');
    expect(h.layer.lastPointer?.x).toBeCloseTo(h.xOfBar(296, 300));
    expect(h.layer.lastPointer?.y).toBeCloseTo(coords?.priceToY(priceDown) ?? NaN, 6);
    h.layer.log.length = 0;
    expect(fireKey(h.root, ' ', { shiftKey: true }).defaultPrevented).toBe(true);
    expect(h.layer.log).toEqual(['move', 'down', 'up']);
    expect(h.layer.lastPointer?.shiftKey).toBe(true);
  });

  it('gives Escape, Delete and arrows to the layer first when a drawing is selected', () => {
    const h = setup();
    h.chart.setData(makeCandles(300), META);
    h.env.flushFrames();
    const states: (CrosshairState | null)[] = [];
    h.chart.on('crosshair', (s) => states.push(s));

    // Nothing selected, no tool: the layer is not consulted.
    fireKey(h.root, 'ArrowLeft');
    fireKey(h.root, 'Delete');
    expect(h.layer.log.filter((l) => l.startsWith('key:'))).toEqual([]);
    fireKey(h.root, 'Escape');
    h.env.flushFrames();
    const count = states.length;

    h.layer.setSelected('d1');
    h.layer.consumeKeys = new Set(['ArrowLeft', 'ArrowUp', 'Delete', 'Backspace', 'Escape']);
    h.layer.log.length = 0;
    for (const key of ['ArrowLeft', 'ArrowUp', 'Delete', 'Backspace', 'Escape']) {
      expect(fireKey(h.root, key).defaultPrevented).toBe(true);
    }
    h.env.flushFrames();
    expect(h.layer.log.filter((l) => l.startsWith('key:'))).toEqual([
      'key:ArrowLeft',
      'key:ArrowUp',
      'key:Delete',
      'key:Backspace',
      'key:Escape',
    ]);
    // Consumed keys do not move the chart's crosshair.
    expect(states).toHaveLength(count);

    // Keys the layer declines fall through to the chart; other keys never reach the layer.
    h.layer.consumeKeys = new Set();
    h.layer.log.length = 0;
    expect(fireKey(h.root, 'ArrowRight').defaultPrevented).toBe(true);
    fireKey(h.root, '+');
    fireKey(h.root, 'Home');
    h.env.flushFrames();
    expect(h.layer.log.filter((l) => l.startsWith('key:'))).toEqual(['key:ArrowRight']);
    expect(states.length).toBeGreaterThan(count);
  });
});

/** firePointer with an explicit event timestamp (for velocity-sensitive gestures). */
function firePointerAt(
  target: Element,
  type: string,
  x: number,
  y: number,
  time: number,
  init: { pointerType: 'touch'; pointerId: number },
): Event {
  const proto = Event.prototype;
  const descriptor = Object.getOwnPropertyDescriptor(proto, 'timeStamp');
  Object.defineProperty(proto, 'timeStamp', { configurable: true, get: () => time });
  try {
    return firePointer(target, type, x, y, init);
  } finally {
    if (descriptor) Object.defineProperty(proto, 'timeStamp', descriptor);
  }
}
