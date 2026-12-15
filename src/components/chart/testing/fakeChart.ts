/**
 * Test double for the canvas chart engine: records every call and lets a test emit engine events.
 * Never imported by application code.
 */
import type { ChartApi, ChartEvents, ChartLayout, ChartOptions, VisibleRange } from '../../../chart';

/** One recorded call on a {@link FakeChart}. */
export interface FakeChartCall {
  method: keyof ChartApi;
  args: unknown[];
}

/** A {@link ChartApi} that paints nothing, remembers what it was told and can emit events. */
export interface FakeChart extends ChartApi {
  readonly container: HTMLElement;
  readonly options: ChartOptions;
  /** The focusable surface the real engine also appends (role="application"). */
  readonly root: HTMLElement;
  readonly calls: FakeChartCall[];
  destroyed: boolean;
  /** Layout returned by `getLayout()`; replace it and emit 'layout' to simulate a resize. */
  layout: ChartLayout | null;
  range: VisibleRange | null;
  /** Argument lists of every recorded call to `method`, oldest first. */
  callsTo(method: keyof ChartApi): unknown[][];
  /** Arguments of the most recent call to `method`, or undefined. */
  lastCall(method: keyof ChartApi): unknown[] | undefined;
  clearCalls(): void;
  /** Calls every listener of `event`. */
  emit<K extends keyof ChartEvents>(event: K, ...args: Parameters<ChartEvents[K]>): void;
  listenerCount(event: keyof ChartEvents): number;
}

/** Geometry of an 860 x 480 chart with a single price pane. */
export const FAKE_LAYOUT: ChartLayout = {
  panes: [{ id: 'price', top: 0, height: 454 }],
  plotWidth: 800,
  priceAxisWidth: 60,
  timeAxisHeight: 26,
};

const created: FakeChart[] = [];

/** Every fake chart created since the last {@link resetFakeCharts}, oldest first. */
export function fakeCharts(): readonly FakeChart[] {
  return created;
}

/** The fake chart that is currently alive (the most recent one that was not destroyed). */
export function currentFakeChart(): FakeChart {
  for (let index = created.length - 1; index >= 0; index -= 1) {
    if (!created[index].destroyed) return created[index];
  }
  throw new Error('No fake chart is alive. Was <ChartArea> rendered?');
}

/** Forgets every fake chart. Call between tests. */
export function resetFakeCharts(): void {
  created.length = 0;
}

/** Drop-in replacement for `createChart` in component tests. */
export function createFakeChart(container: HTMLElement, options: ChartOptions): FakeChart {
  const listeners = new Map<keyof ChartEvents, Set<(...args: never[]) => void>>();
  const calls: FakeChartCall[] = [];
  const root = document.createElement('div');
  root.className = 'kestrel-chart';
  root.setAttribute('role', 'application');
  root.setAttribute('aria-label', options.ariaLabel ?? 'Price chart');
  root.tabIndex = 0;
  container.appendChild(root);

  const record =
    (method: keyof ChartApi) =>
    (...args: unknown[]): void => {
      calls.push({ method, args });
    };

  const chart: FakeChart = {
    container,
    options,
    root,
    calls,
    destroyed: false,
    layout: FAKE_LAYOUT,
    range: null,
    setData: record('setData'),
    prependData: record('prependData'),
    updateLast: record('updateLast'),
    historyLoaded: record('historyLoaded'),
    setIndicators: record('setIndicators'),
    setChartType: record('setChartType'),
    setShowVolume: record('setShowVolume'),
    setTheme: record('setTheme'),
    setPriceLines: record('setPriceLines'),
    setDrawings: record('setDrawings'),
    setDrawingTool: record('setDrawingTool'),
    setSelectedDrawing: record('setSelectedDrawing'),
    setDrawingStyle: record('setDrawingStyle'),
    setMagnet: record('setMagnet'),
    setKeepDrawingTool: record('setKeepDrawingTool'),
    setDrawingsLocked: record('setDrawingsLocked'),
    setCursorMode: record('setCursorMode'),
    setVisibleTimeRange: record('setVisibleTimeRange'),
    zoomBy: record('zoomBy'),
    panBy: record('panBy'),
    resetView: record('resetView'),
    scrollToRealtime: record('scrollToRealtime'),
    fitAll: record('fitAll'),
    resize: record('resize'),
    getVisibleRange: () => chart.range,
    getLayout: () => chart.layout,
    focus: () => {
      calls.push({ method: 'focus', args: [] });
      root.focus();
    },
    on(event, handler) {
      let set = listeners.get(event);
      if (!set) {
        set = new Set();
        listeners.set(event, set);
      }
      const entry = handler as (...args: never[]) => void;
      set.add(entry);
      return () => {
        set.delete(entry);
      };
    },
    destroy() {
      calls.push({ method: 'destroy', args: [] });
      chart.destroyed = true;
      listeners.clear();
      root.remove();
    },
    callsTo: (method) => calls.filter((call) => call.method === method).map((call) => call.args),
    lastCall: (method) => {
      for (let index = calls.length - 1; index >= 0; index -= 1) {
        if (calls[index].method === method) return calls[index].args;
      }
      return undefined;
    },
    clearCalls: () => {
      calls.length = 0;
    },
    emit(event, ...args) {
      const set = listeners.get(event);
      if (!set) return;
      for (const handler of Array.from(set)) (handler as (...values: unknown[]) => void)(...args);
    },
    listenerCount: (event) => listeners.get(event)?.size ?? 0,
  };
  created.push(chart);
  return chart;
}
