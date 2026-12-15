import { StrictMode } from 'react';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { ChartIndicator, ChartSeriesMeta, CrosshairState, PriceLine } from '../../chart';
import type { Drawing } from '../../chart/drawings/types';
import { DRAWING_TOOL_META } from '../../chart/drawings/types';
import { NOW_OPEN, fakeCandles, installFakeSources, loadFakeQuotes } from '../../data/testing';
import type { FakeSources } from '../../data/testing';
import { resetChartStore, resetToolsStore, resetTradingStore, resetUiStore, selectDrawings, useChartStore, useToolsStore, useTradingStore } from '../../store';
import type { Candle, Interval } from '../../types';
import { Toaster, dismissToast } from '../../ui';
import { ChartArea } from './ChartArea';
import { ChartToolbar } from './ChartToolbar';
import { HISTORY_PAGE_SIZE } from './lib/range';
import { FAKE_LAYOUT, currentFakeChart, fakeCharts, resetFakeCharts } from './testing/fakeChart';
import type { FakeChart } from './testing/fakeChart';

type FetchCandles = (typeof import('../../data'))['fetchCandles'];

/**
 * Lets a test replace `fetchCandles` and see how it was called; everything else is the real data
 * layer, connected to the fake Yahoo source instead of the network.
 */
const data = vi.hoisted(() => ({
  fetch: null as FetchCandles | null,
  calls: [] as { symbol: string; interval: string; before?: number; count?: number }[],
}));

vi.mock('../../data', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../data')>();
  const fetchCandles: FetchCandles = (symbol, interval, req) => {
    data.calls.push({ symbol, interval, before: req?.before, count: req?.count });
    return (data.fetch ?? actual.fetchCandles)(symbol, interval, req);
  };
  return { ...actual, fetchCandles };
});

vi.mock('../../chart', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../chart')>();
  const { createFakeChart } = await import('./testing/fakeChart');
  return { ...actual, createChart: createFakeChart };
});

interface Deferred<T> {
  promise: Promise<T>;
  resolve: (value: T) => void;
  reject: (reason: unknown) => void;
}

function deferred<T>(): Deferred<T> {
  let resolve!: (value: T) => void;
  let reject!: (reason: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

let source: FakeSources;

/** The bars the fake source serves for a request, as `fetchCandles` resolves with them. */
function bars(symbol: string, interval: Interval, count: number, before?: number): Candle[] {
  return fakeCandles(symbol, interval, count, before);
}

/** Lets pending promise reactions (a fetch answered by the fake source) and the effects they trigger run. */
async function flush(): Promise<void> {
  await act(async () => {
    for (let turn = 0; turn < 100; turn += 1) await Promise.resolve();
  });
}

function renderChart(): void {
  render(
    <>
      <ChartToolbar />
      <ChartArea />
      <Toaster />
    </>,
  );
}

/** Non-empty `setData` calls (the clearing call with no bars is left out). */
function dataLoads(chart: FakeChart): [Candle[], ChartSeriesMeta][] {
  return (chart.callsTo('setData') as [Candle[], ChartSeriesMeta][]).filter(([candles]) => candles.length > 0);
}

async function renderLoaded(): Promise<FakeChart> {
  renderChart();
  await flush();
  const chart = currentFakeChart();
  expect(dataLoads(chart)).toHaveLength(1);
  return chart;
}

function emit(action: () => void): void {
  act(action);
}

const store = () => useChartStore.getState();

function trendline(id: string, base: Candle[]): Drawing {
  const a = base[base.length - 40];
  const b = base[base.length - 5];
  return {
    id,
    type: 'trendline',
    points: [
      { time: a.time, price: a.low },
      { time: b.time, price: b.high },
    ],
    color: store().drawingStyle.color,
    lineWidth: 2,
    lineStyle: 'solid',
  };
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(NOW_OPEN);
  source = installFakeSources();
  data.fetch = null;
  data.calls.length = 0;
  dismissToast();
  resetUiStore();
  resetToolsStore();
  resetChartStore();
  resetTradingStore();
  localStorage.clear();
  resetFakeCharts();
  store().setInterval('1D');
});

afterEach(() => {
  source.uninstall();
  vi.useRealTimers();
  document.documentElement.removeAttribute('data-theme');
});

describe('ChartArea: engine lifecycle', () => {
  it('creates one engine with the stored options, names it and destroys it on unmount', async () => {
    store().setChartType('line');
    const { unmount } = render(<ChartArea />);
    await flush();

    expect(fakeCharts()).toHaveLength(1);
    const chart = currentFakeChart();
    expect(chart.options).toMatchObject({ chartType: 'line', showVolume: true, magnet: false });
    expect(chart.container).toHaveClass('k-chart-stage__canvas');
    expect(screen.getByRole('application')).toHaveAttribute('aria-label', 'AAPL price chart, 1 day bars, data refreshed every 15 seconds');
    expect(screen.getByRole('region', { name: 'Chart' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { level: 2, name: 'AAPL chart, 1 day bars' })).toBeInTheDocument();
    expect(chart.listenerCount('needHistory')).toBe(1);

    unmount();
    expect(chart.destroyed).toBe(true);
    expect(chart.lastCall('destroy')).toBeDefined();
  });

  it('survives StrictMode: the first engine is destroyed and the second gets the data once', async () => {
    render(
      <StrictMode>
        <ChartArea />
      </StrictMode>,
    );
    await flush();

    const all = fakeCharts();
    expect(all).toHaveLength(2);
    expect(all[0].destroyed).toBe(true);
    expect(all[1].destroyed).toBe(false);
    expect(dataLoads(all[0])).toHaveLength(0);
    expect(dataLoads(all[1])).toHaveLength(1);
    expect(screen.getAllByRole('application')).toHaveLength(1);
  });

  it('pushes chart type, volume and theme changes to the engine', async () => {
    const chart = await renderLoaded();
    chart.clearCalls();

    emit(() => store().setChartType('area'));
    expect(chart.lastCall('setChartType')).toEqual(['area']);
    emit(() => store().toggleVolume());
    expect(chart.lastCall('setShowVolume')).toEqual([false]);

    document.documentElement.setAttribute('data-theme', 'light');
    await waitFor(() => expect(chart.callsTo('setTheme')).toHaveLength(1));
  });
});

describe('ChartArea: data', () => {
  it('loads the charted series and hands it to the engine with its meta', async () => {
    const chart = await renderLoaded();

    const [candles, meta] = dataLoads(chart)[0];
    expect(meta).toEqual({ symbol: 'AAPL', interval: '1D', pricePrecision: 2, minTick: 0.01 });
    expect(candles.length).toBeGreaterThan(100);
    expect(candles).toEqual(bars('AAPL', '1D', candles.length));
    expect(data.calls).toEqual([{ symbol: 'AAPL', interval: '1D', before: undefined, count: 600 }]);

    // The legend shows the newest bar and the data-source label is next to it.
    const legend = screen.getByRole('group', { name: 'Chart legend' });
    const last = candles[candles.length - 1];
    expect(within(legend).getByText('AAPL')).toBeInTheDocument();
    expect(within(legend).getByText(last.close.toFixed(2))).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Yahoo Finance · 15 s refresh' })).toBeInTheDocument();
    expect(screen.queryByRole('status', { name: /loading/i })).not.toBeInTheDocument();
  });

  it('shows a loading state until the bars arrive', async () => {
    const pending = deferred<Candle[]>();
    data.fetch = () => pending.promise;
    renderChart();
    await flush();

    expect(screen.getByText('Loading AAPL 1 day bars…')).toBeInTheDocument();
    expect(screen.queryByRole('group', { name: 'Zoom and view' })).not.toBeInTheDocument();
    expect(dataLoads(currentFakeChart())).toHaveLength(0);

    pending.resolve(bars('AAPL', '1D', 600));
    await flush();
    expect(screen.queryByText('Loading AAPL 1 day bars…')).not.toBeInTheDocument();
    expect(dataLoads(currentFakeChart())).toHaveLength(1);
    expect(screen.getByRole('group', { name: 'Zoom and view' })).toBeInTheDocument();
  });

  it('shows the error with a Retry button that loads again', async () => {
    const user = userEvent.setup();
    data.fetch = () => Promise.reject(new Error('socket hang up'));
    renderChart();
    await flush();

    expect(screen.getByText('AAPL could not be loaded')).toBeInTheDocument();
    // The technical message is replaced by a plain one that names the source.
    expect(screen.getByText('Yahoo Finance could not be reached. Check your connection, then try again.')).toBeInTheDocument();
    expect(screen.queryByText('socket hang up')).not.toBeInTheDocument();
    expect(dataLoads(currentFakeChart())).toHaveLength(0);

    data.fetch = null;
    await user.click(screen.getByRole('button', { name: 'Retry' }));
    await flush();
    expect(screen.queryByText('AAPL could not be loaded')).not.toBeInTheDocument();
    expect(dataLoads(currentFakeChart())).toHaveLength(1);
    expect(data.calls).toHaveLength(2);
  });

  it('explains an empty series and offers a way out', async () => {
    const user = userEvent.setup();
    store().setInterval('1m');
    data.fetch = (_symbol, interval) => Promise.resolve(interval === '1m' ? [] : bars('AAPL', interval, 600));
    renderChart();
    await flush();

    expect(screen.getByText('No 1 minute bars for AAPL')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Reload' })).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Show 1 day bars' }));
    await flush();
    expect(store().interval).toBe('1D');
    expect(screen.queryByText('No 1 minute bars for AAPL')).not.toBeInTheDocument();
    expect(dataLoads(currentFakeChart())).toHaveLength(1);
  });

  it('clears the chart at once on a symbol change and ignores the slower, older response', async () => {
    const slow = deferred<Candle[]>();
    data.fetch = (symbol, interval) => (symbol === 'AAPL' ? slow.promise : Promise.resolve(bars(symbol, interval, 600)));
    renderChart();
    await flush();
    const chart = currentFakeChart();

    emit(() => store().setSymbol('MSFT'));
    await flush();
    expect(dataLoads(chart).map(([, meta]) => meta.symbol)).toEqual(['MSFT']);

    slow.resolve(bars('AAPL', '1D', 600));
    await flush();
    expect(dataLoads(chart).map(([, meta]) => meta.symbol)).toEqual(['MSFT']);
    expect(screen.getByRole('application')).toHaveAttribute('aria-label', 'MSFT price chart, 1 day bars, data refreshed every 15 seconds');
    expect(within(screen.getByRole('group', { name: 'Chart legend' })).getByText('MSFT')).toBeInTheDocument();
  });

  it('empties the engine before the bars of a new symbol arrive', async () => {
    const chart = await renderLoaded();
    const pending = deferred<Candle[]>();
    data.fetch = () => pending.promise;
    chart.clearCalls();

    emit(() => store().setSymbol('NVDA'));
    await flush();
    expect(chart.callsTo('setData')).toEqual([[[], expect.objectContaining({ symbol: 'NVDA' })]]);
    expect(screen.getByText('Loading NVDA 1 day bars…')).toBeInTheDocument();

    pending.resolve(bars('NVDA', '1D', 600));
    await flush();
    expect(dataLoads(chart)).toHaveLength(1);
  });

  it('keeps the old bars, dimmed, while another interval of the same symbol loads', async () => {
    const chart = await renderLoaded();
    const pending = deferred<Candle[]>();
    data.fetch = () => pending.promise;
    chart.clearCalls();

    emit(() => store().setInterval('1h'));
    await flush();
    expect(chart.callsTo('setData')).toHaveLength(0);
    expect(document.querySelector('.k-chart-stage')).toHaveAttribute('data-dimmed');

    pending.resolve(bars('AAPL', '1h', 600));
    await flush();
    expect(dataLoads(chart).map(([, meta]) => meta.interval)).toEqual(['1h']);
    expect(document.querySelector('.k-chart-stage')).not.toHaveAttribute('data-dimmed');
  });

  it('prepends older bars when the engine asks for history and reports when it is exhausted', async () => {
    const chart = await renderLoaded();
    const loaded = dataLoads(chart)[0][0];
    const oldest = loaded[0].time;
    chart.clearCalls();

    emit(() => chart.emit('needHistory', oldest));
    expect(screen.getByText('Loading earlier bars')).toBeInTheDocument();
    await flush();

    expect(data.calls[1]).toEqual({ symbol: 'AAPL', interval: '1D', before: oldest, count: HISTORY_PAGE_SIZE });
    const [page] = chart.callsTo('prependData')[0] as [Candle[]];
    expect(page).toHaveLength(HISTORY_PAGE_SIZE);
    expect(page[page.length - 1].time).toBeLessThan(oldest);
    expect(chart.callsTo('historyLoaded')).toEqual([[false]]);
    expect(screen.queryByText('Loading earlier bars')).not.toBeInTheDocument();

    // A short page means there is nothing older: the engine is told to stop asking.
    data.fetch = (symbol, interval, req) => Promise.resolve(bars(symbol, interval, 7, req?.before));
    emit(() => chart.emit('needHistory', page[0].time));
    await flush();
    expect(chart.callsTo('prependData')).toHaveLength(2);
    expect(chart.lastCall('historyLoaded')).toEqual([true]);

    emit(() => chart.emit('needHistory', 0));
    await flush();
    expect(data.calls).toHaveLength(3);
  });

  it('runs one history request at a time and drops a page that arrives after the symbol changed', async () => {
    const chart = await renderLoaded();
    const oldest = dataLoads(chart)[0][0][0].time;
    const page = deferred<Candle[]>();
    data.fetch = (symbol, interval, req) => (req?.before !== undefined ? page.promise : Promise.resolve(bars(symbol, interval, 600)));

    emit(() => chart.emit('needHistory', oldest));
    emit(() => chart.emit('needHistory', oldest));
    expect(data.calls.filter((call) => call.before !== undefined)).toHaveLength(1);

    emit(() => store().setSymbol('MSFT'));
    await flush();
    page.resolve(bars('AAPL', '1D', 600, oldest));
    await flush();
    expect(chart.callsTo('prependData')).toHaveLength(0);
    expect(dataLoads(chart)[dataLoads(chart).length - 1][1].symbol).toBe('MSFT');
  });

  it('tells the user when earlier bars fail to load and lets the engine ask again', async () => {
    const chart = await renderLoaded();
    data.fetch = () => Promise.reject(new Error('socket hang up'));
    chart.clearCalls();

    emit(() => chart.emit('needHistory', 0));
    await flush();
    expect(chart.callsTo('historyLoaded')).toEqual([[false]]);
    expect(await screen.findByText('Earlier bars could not be loaded')).toBeInTheDocument();
  });
});

describe('ChartArea: range presets', () => {
  it('switches interval, loads enough bars and shows the preset window', async () => {
    const user = userEvent.setup();
    const chart = await renderLoaded();
    chart.clearCalls();

    await user.click(screen.getByRole('button', { name: '1 month' }));
    expect(store().interval).toBe('1h');
    await flush();

    const [candles, meta] = dataLoads(chart)[0];
    expect(meta.interval).toBe('1h');
    const [from, to] = chart.lastCall('setVisibleTimeRange') as [number, number];
    expect(Math.round((to - from) / 86_400_000)).toBe(30);
    expect(to).toBeLessThanOrEqual(NOW_OPEN);
    expect(candles[0].time).toBeLessThanOrEqual(from);
    expect(store().rangeRequest).toBeNull();
    expect(screen.getByRole('button', { name: '1 month' })).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByRole('button', { name: '1 day' })).toHaveAttribute('aria-pressed', 'false');
  });

  it('applies a preset of the current interval without reloading, and "All" fits every bar', async () => {
    const user = userEvent.setup();
    const chart = await renderLoaded();
    chart.clearCalls();

    await user.click(screen.getByRole('button', { name: '6 months' }));
    await flush();
    expect(dataLoads(chart)).toHaveLength(0);
    expect(chart.callsTo('setVisibleTimeRange')).toHaveLength(1);

    await user.click(screen.getByRole('button', { name: 'All available history' }));
    await flush();
    expect(store().interval).toBe('1W');
    expect(chart.callsTo('fitAll')).toHaveLength(1);
    expect(store().rangeRequest).toBeNull();
  });

  it('fetches the older bars first when "All" is asked for on a partly loaded series', async () => {
    const user = userEvent.setup();
    store().setInterval('1W');
    const chart = await renderLoaded();
    const loaded = dataLoads(chart)[0][0];
    expect(loaded).toHaveLength(600);
    chart.clearCalls();

    await user.click(screen.getByRole('button', { name: 'All available history' }));
    await flush();
    await waitFor(() => expect(chart.callsTo('fitAll')).toHaveLength(1));

    expect(dataLoads(chart)).toHaveLength(0);
    const prepended = (chart.callsTo('prependData') as [Candle[]][]).flatMap(([page]) => page);
    expect(prepended.length).toBeGreaterThan(0);
    expect(prepended[prepended.length - 1].time).toBeLessThan(loaded[0].time);
    expect(chart.lastCall('historyLoaded')).toEqual([true]);
    const order = chart.calls.map((call) => call.method).filter((method) => method === 'prependData' || method === 'fitAll');
    expect(order[order.length - 1]).toBe('fitAll');
    expect(store().rangeRequest).toBeNull();
  });

  it('forgets the active preset once the user moves the view by hand, not on its own viewport event', async () => {
    const user = userEvent.setup();
    const chart = await renderLoaded();
    await user.click(screen.getByRole('button', { name: '6 months' }));
    await flush();
    expect(store().activeRangePreset).toBe('6M');

    emit(() => chart.emit('visibleRange', { from: 1, to: 2, bars: 120, atRealtime: true }));
    expect(store().activeRangePreset).toBe('6M');

    fireEvent.wheel(screen.getByRole('application'), { deltaY: 120 });
    emit(() => chart.emit('visibleRange', { from: 1, to: 2, bars: 90, atRealtime: true }));
    expect(store().activeRangePreset).toBeNull();
    expect(screen.getByRole('button', { name: '6 months' })).toHaveAttribute('aria-pressed', 'false');
  });
});

describe('ChartArea: indicators', () => {
  const sent = (chart: FakeChart): ChartIndicator[] => (chart.lastCall('setIndicators') as [ChartIndicator[]])[0];

  it('computes the stored indicators over the loaded bars and lists them in the legends', async () => {
    const chart = await renderLoaded();
    const candles = dataLoads(chart)[0][0];

    const indicators = sent(chart);
    expect(indicators.map((indicator) => indicator.shortName)).toEqual(['EMA', 'EMA', 'RSI']);
    expect(indicators.map((indicator) => indicator.placement)).toEqual(['overlay', 'overlay', 'pane']);
    for (const indicator of indicators) {
      expect(indicator.result.plots[0].values).toHaveLength(candles.length);
    }

    const rows = within(screen.getByRole('list', { name: 'Indicators on the price pane' })).getAllByRole('listitem');
    expect(rows.map((row) => row.querySelector('.k-legend-row__label')?.textContent)).toEqual(['EMA 20', 'EMA 50']);

    // The RSI pane gets its own legend once the engine reports where the pane is.
    const rsi = indicators[2].instance.id;
    emit(() =>
      chart.emit('layout', {
        ...FAKE_LAYOUT,
        panes: [
          { id: 'price', top: 0, height: 320 },
          { id: rsi, top: 321, height: 133 },
        ],
      }),
    );
    expect(within(screen.getByRole('group', { name: 'RSI pane legend' })).getByText('RSI 14')).toBeInTheDocument();
  });

  it('adds an indicator from the dialog, edits it in settings, hides it and removes it', async () => {
    const user = userEvent.setup();
    const chart = await renderLoaded();

    await user.click(screen.getByRole('button', { name: 'Indicators, 3 on the chart' }));
    const dialog = screen.getByRole('dialog', { name: 'Indicators' });
    await user.type(within(dialog).getByRole('textbox', { name: 'Search indicators' }), 'bollinger');
    expect(within(dialog).queryByRole('button', { name: 'Add Relative Strength Index' })).not.toBeInTheDocument();
    await user.click(within(dialog).getByRole('button', { name: 'Add Bollinger Bands' }));

    expect(store().indicators.map((instance) => instance.type)).toEqual(['ema', 'ema', 'rsi', 'bb']);
    expect(within(dialog).getByText('BB 20 2 added to the chart.')).toHaveAttribute('role', 'status');
    expect(sent(chart).map((indicator) => indicator.shortName)).toEqual(['EMA', 'EMA', 'RSI', 'BB']);
    expect(sent(chart)[3].result.plots).toHaveLength(3);

    await user.click(within(dialog).getByRole('tab', { name: /On this chart/ }));
    expect(within(dialog).getAllByRole('listitem')).toHaveLength(4);
    await user.click(within(dialog).getByRole('button', { name: 'Done' }));
    expect(screen.queryByRole('dialog', { name: 'Indicators' })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Indicators, 4 on the chart' })).toBeInTheDocument();

    // Settings, generated from the definition.
    const legend = screen.getByRole('group', { name: 'Chart legend' });
    await user.click(within(legend).getByRole('button', { name: 'BB 20 2 settings' }));
    const settings = screen.getByRole('dialog', { name: 'BB 20 2 settings' });
    const period = within(settings).getByRole('spinbutton', { name: /Period/ });
    await user.clear(period);
    await user.type(period, '34');
    await user.tab();
    expect(store().indicators[3].params.period).toBe(34);
    expect(sent(chart)[3].instance.params.period).toBe(34);
    expect(screen.getByRole('dialog', { name: 'BB 34 2 settings' })).toBeInTheDocument();

    await user.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Reset to defaults' }));
    expect(store().indicators[3].params.period).toBe(20);
    await user.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Done' }));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();

    // Hide: no longer sent to the engine, still listed (marked hidden) so it can be shown again.
    await user.click(within(legend).getByRole('button', { name: 'Hide BB 20 2' }));
    expect(sent(chart).map((indicator) => indicator.shortName)).toEqual(['EMA', 'EMA', 'RSI']);
    expect(within(legend).getByText('hidden')).toBeInTheDocument();
    await user.click(within(legend).getByRole('button', { name: 'Show BB 20 2' }));
    expect(sent(chart)).toHaveLength(4);

    // Remove, with an undo.
    await user.click(within(legend).getByRole('button', { name: 'Remove BB 20 2' }));
    expect(store().indicators.map((instance) => instance.type)).toEqual(['ema', 'ema', 'rsi']);
    expect(sent(chart)).toHaveLength(3);
    await user.click(await screen.findByRole('button', { name: 'Undo' }));
    expect(store().indicators.map((instance) => instance.type)).toEqual(['ema', 'ema', 'rsi', 'bb']);
  });

  it('recomputes indicators when a new price or a history page changes the bars', async () => {
    const chart = await renderLoaded();
    const before = sent(chart)[0].result.plots[0].values.length;

    emit(() => chart.emit('needHistory', 0));
    await flush();
    expect(sent(chart)[0].result.plots[0].values.length).toBe(before + HISTORY_PAGE_SIZE);
  });

  it('shows the values under the crosshair in the legends and goes back to the newest bar', async () => {
    const chart = await renderLoaded();
    const candles = dataLoads(chart)[0][0];
    const legend = screen.getByRole('group', { name: 'Chart legend' });
    const ema20 = sent(chart)[0];
    const latest = ema20.result.plots[0].values[candles.length - 1] as number;
    expect(within(legend).getByText(latest.toFixed(2))).toBeInTheDocument();

    const state: CrosshairState = {
      index: 10,
      candle: { time: candles[10].time, open: 111.11, high: 133.33, low: 99.99, close: 122.22, volume: 4_560_000 },
      prevClose: 120,
      price: 118,
      indicatorValues: [{ id: ema20.instance.id, values: [77.77] }],
    };
    emit(() => chart.emit('crosshair', state));
    for (const text of ['111.11', '133.33', '99.99', '122.22', '77.77']) {
      expect(within(legend).getByText(text)).toBeInTheDocument();
    }
    expect(within(legend).queryByText(latest.toFixed(2))).not.toBeInTheDocument();
    // Direction is spelled out by the change component, not by colour alone.
    expect(legend.querySelector('.k-change')).toHaveAttribute('data-direction', 'up');

    emit(() => chart.emit('crosshair', null));
    expect(within(legend).getByText(latest.toFixed(2))).toBeInTheDocument();
    expect(within(legend).queryByText('111.11')).not.toBeInTheDocument();
  });
});

describe('ChartArea: drawings', () => {
  const rail = () => screen.getByRole('toolbar', { name: 'Drawing tools' });

  it('picks a cursor style from the flyout and sends it to the engine', async () => {
    const user = userEvent.setup();
    const chart = await renderLoaded();
    expect(chart.lastCall('setCursorMode')).toEqual(['cross']);

    await user.click(within(rail()).getByRole('button', { name: 'Cursor styles' }));
    const flyout = screen.getByRole('dialog', { name: 'Cursor style' });
    await user.click(within(flyout).getByRole('button', { name: 'Dot' }));
    expect(useToolsStore.getState().cursorMode).toBe('dot');
    expect(chart.lastCall('setCursorMode')).toEqual(['dot']);
    expect(within(rail()).getByRole('button', { name: 'Cursor: Dot' })).toBeInTheDocument();
    expect(screen.queryByRole('dialog', { name: 'Cursor style' })).not.toBeInTheDocument();

    // Starring a style puts it on the favourites bar.
    await user.click(within(rail()).getByRole('button', { name: 'Cursor styles' }));
    await user.click(screen.getByRole('button', { name: 'Add Eraser to favourites' }));
    const bar = screen.getByRole('toolbar', { name: 'Favourite tools' });
    expect(within(bar).getByRole('button', { name: 'Eraser' })).toBeInTheDocument();
  });

  it('arms tools from the favourites bar and hides it from the rail', async () => {
    const user = userEvent.setup();
    const chart = await renderLoaded();
    const bar = () => screen.getByRole('toolbar', { name: 'Favourite tools' });

    await user.click(within(bar()).getByRole('button', { name: 'Horizontal ray' }));
    expect(store().activeTool).toBe('hray');
    expect(chart.lastCall('setDrawingTool')).toEqual(['hray']);
    await user.click(within(bar()).getByRole('button', { name: 'Cross' }));
    expect(store().activeTool).toBe('cursor');

    await user.click(within(rail()).getByRole('button', { name: 'Favourites toolbar' }));
    expect(screen.queryByRole('toolbar', { name: 'Favourite tools' })).not.toBeInTheDocument();
    await user.click(within(rail()).getByRole('button', { name: 'Favourites toolbar' }));
    expect(bar()).toBeInTheDocument();
  });

  it('arms a tool from the rail, in the store and in the engine, and returns to the cursor when it is done', async () => {
    const user = userEvent.setup();
    const chart = await renderLoaded();
    expect(chart.lastCall('setDrawingTool')).toEqual(['cursor']);
    expect(within(rail()).getByRole('button', { name: 'Cursor: Cross' })).toHaveAttribute('aria-pressed', 'true');

    await user.click(within(rail()).getByRole('button', { name: 'Trend line' }));
    expect(store().activeTool).toBe('trendline');
    expect(chart.lastCall('setDrawingTool')).toEqual(['trendline']);
    expect(within(rail()).getByRole('button', { name: 'Trend line' })).toHaveAttribute('aria-pressed', 'true');
    expect(within(rail()).getByRole('button', { name: 'Cursor: Cross' })).toHaveAttribute('aria-pressed', 'false');
    expect(screen.getByText('Pick two points to connect.')).toBeInTheDocument();

    emit(() => chart.emit('toolDone'));
    expect(store().activeTool).toBe('cursor');
    expect(chart.lastCall('setDrawingTool')).toEqual(['cursor']);
    expect(screen.queryByText('Pick two points to connect.')).not.toBeInTheDocument();
  });

  it('is one Tab stop with arrow-key navigation, and a keyboard-armed tool moves focus to the chart', async () => {
    const user = userEvent.setup();
    const chart = await renderLoaded();
    const buttons = within(rail()).getAllByRole('button');
    expect(buttons.filter((button) => button.tabIndex === 0)).toHaveLength(1);

    act(() => buttons[0].focus());
    // Cursor, its styles chevron, the lines group and its chevron, the Fibonacci group.
    await user.keyboard('{ArrowDown}{ArrowDown}{ArrowDown}{ArrowDown}');
    expect(within(rail()).getByRole('button', { name: 'Fib retracement' })).toHaveFocus();
    await user.keyboard('{End}');
    expect(buttons[buttons.length - 1]).toHaveFocus();
    await user.keyboard('{Home}{ArrowRight}{ArrowRight}');
    expect(within(rail()).getByRole('button', { name: 'Trend line' })).toHaveFocus();

    await user.keyboard('{Enter}');
    expect(store().activeTool).toBe('trendline');
    expect(chart.callsTo('focus')).toHaveLength(1);
    expect(screen.getByRole('application')).toHaveFocus();
  });

  it('stores what the engine draws, sends it back, and lists it for deletion', async () => {
    const user = userEvent.setup();
    const chart = await renderLoaded();
    const drawing = trendline('d1', dataLoads(chart)[0][0]);

    emit(() => chart.emit('drawingsChange', [drawing], { kind: 'add', id: 'd1' }));
    expect(selectDrawings(store())).toEqual([drawing]);
    expect(chart.lastCall('setDrawings')).toEqual([[drawing]]);

    emit(() => chart.emit('drawingSelect', 'd1'));
    expect(store().selectedDrawingId).toBe('d1');
    expect(chart.lastCall('setSelectedDrawing')).toEqual(['d1']);
    expect(screen.getByRole('toolbar', { name: 'Selected drawing: Trend line' })).toBeInTheDocument();

    await user.click(within(rail()).getByRole('button', { name: 'Drawings list' }));
    const list = await screen.findByRole('dialog', { name: 'Drawings on AAPL' });
    expect(within(list).getAllByRole('listitem')).toHaveLength(1);
    await user.click(within(list).getByRole('button', { name: /^Delete / }));
    expect(selectDrawings(store())).toEqual([]);
    expect(chart.lastCall('setDrawings')).toEqual([[]]);
    expect(within(list).getByText('No drawings yet')).toBeInTheDocument();
  });

  it('undoes and redoes drawing edits from the rail and from the toolbar', async () => {
    const user = userEvent.setup();
    const chart = await renderLoaded();
    const drawing = trendline('d1', dataLoads(chart)[0][0]);
    const toolbar = screen.getByRole('toolbar', { name: 'Chart controls' });
    expect(within(toolbar).getByRole('button', { name: 'Undo drawing change' })).toBeDisabled();
    expect(within(rail()).getByRole('button', { name: 'Undo drawing change' })).toHaveAttribute('aria-disabled', 'true');

    emit(() => chart.emit('drawingsChange', [drawing], { kind: 'add', id: 'd1' }));
    expect(within(toolbar).getByRole('button', { name: 'Undo drawing change' })).toBeEnabled();

    await user.click(within(rail()).getByRole('button', { name: 'Undo drawing change' }));
    expect(selectDrawings(store())).toEqual([]);
    expect(chart.lastCall('setDrawings')).toEqual([[]]);
    expect(within(toolbar).getByRole('button', { name: 'Redo drawing change' })).toBeEnabled();

    await user.click(within(toolbar).getByRole('button', { name: 'Redo drawing change' }));
    expect(selectDrawings(store())).toEqual([drawing]);
    expect(chart.lastCall('setDrawings')).toEqual([[drawing]]);
  });

  it('restyles and locks the selected drawing from the inspector, and deletes it', async () => {
    const user = userEvent.setup();
    const chart = await renderLoaded();
    const drawing = trendline('d1', dataLoads(chart)[0][0]);
    emit(() => chart.emit('drawingsChange', [drawing], { kind: 'add', id: 'd1' }));
    emit(() => chart.emit('drawingSelect', 'd1'));
    const inspector = screen.getByRole('toolbar', { name: 'Selected drawing: Trend line' });

    await user.click(within(inspector).getByRole('button', { name: 'Line style: Solid' }));
    await user.click(screen.getByRole('menuitemradio', { name: 'Dashed' }));
    expect(selectDrawings(store())[0]).toMatchObject({ lineStyle: 'dashed', lineWidth: 2, color: drawing.color });
    await user.click(within(inspector).getByRole('button', { name: 'Line width: 2 px' }));
    await user.click(screen.getByRole('menuitemradio', { name: '4px' }));
    expect(selectDrawings(store())[0]).toMatchObject({ lineStyle: 'dashed', lineWidth: 4 });

    await user.click(within(inspector).getByRole('button', { name: 'Lock position' }));
    expect(selectDrawings(store())[0].locked).toBe(true);

    await user.click(within(inspector).getByRole('button', { name: 'Delete trend line' }));
    expect(selectDrawings(store())).toEqual([]);
    expect(screen.queryByRole('toolbar', { name: /Selected drawing/ })).not.toBeInTheDocument();
  });

  it('keeps a hidden drawing, or one shown on other intervals only, away from the engine without losing it', async () => {
    const user = userEvent.setup();
    const chart = await renderLoaded();
    const first = trendline('d1', dataLoads(chart)[0][0]);
    const second = trendline('d2', dataLoads(chart)[0][0]);
    const third = trendline('d3', dataLoads(chart)[0][0]);
    emit(() => chart.emit('drawingsChange', [first, second, third], { kind: 'add', id: 'd3' }));

    act(() => store().updateDrawing('AAPL', 'd2', { hidden: true }));
    const hidden = selectDrawings(store())[1];
    expect(chart.lastCall('setDrawings')).toEqual([[first, third]]);

    // The engine only knows the two it was given; the hidden one keeps its place in the store.
    emit(() => chart.emit('drawingsChange', [first], { kind: 'remove', id: 'd3' }));
    expect(selectDrawings(store())).toEqual([first, hidden]);

    // Limited to another interval: left out here too.
    act(() => store().updateDrawing('AAPL', 'd1', { intervals: store().interval === '5m' ? ['1D'] : ['5m'] }));
    expect(chart.lastCall('setDrawings')).toEqual([[]]);

    // The drawings list still has both, and shows the hidden one again.
    await user.click(within(rail()).getByRole('button', { name: 'Drawings list' }));
    const list = await screen.findByRole('dialog', { name: 'Drawings on AAPL' });
    expect(within(list).getAllByRole('listitem')).toHaveLength(2);
    await user.click(within(list).getAllByRole('button', { name: /^Hide / })[1]);
    expect(selectDrawings(store())[1]).not.toHaveProperty('hidden');
    expect(chart.lastCall('setDrawings')).toEqual([[selectDrawings(store())[1]]]);
  });

  it('hides drawings without losing them and makes the tools unavailable meanwhile', async () => {
    const user = userEvent.setup();
    const chart = await renderLoaded();
    const drawing = trendline('d1', dataLoads(chart)[0][0]);
    emit(() => chart.emit('drawingsChange', [drawing], { kind: 'add', id: 'd1' }));

    await user.click(within(rail()).getByRole('button', { name: 'Hide drawings' }));
    expect(chart.lastCall('setDrawings')).toEqual([[]]);
    expect(selectDrawings(store())).toEqual([drawing]);
    expect(screen.getByText('1 drawing is hidden.')).toBeInTheDocument();

    // The engine's (empty) list must never be written back while hidden.
    emit(() => chart.emit('drawingsChange', [], { kind: 'remove', id: 'd1' }));
    expect(selectDrawings(store())).toEqual([drawing]);

    const tool = within(rail()).getByRole('button', { name: /^Trend line/ });
    expect(tool).toHaveAttribute('aria-disabled', 'true');
    await user.click(tool);
    expect(store().activeTool).toBe('cursor');

    await user.click(within(rail()).getByRole('button', { name: 'Hide drawings' }));
    expect(chart.lastCall('setDrawings')).toEqual([[drawing]]);
  });

  it('removes all drawings after a confirmation, with an undo', async () => {
    const user = userEvent.setup();
    const chart = await renderLoaded();
    const candles = dataLoads(chart)[0][0];
    emit(() => chart.emit('drawingsChange', [trendline('d1', candles)], { kind: 'add', id: 'd1' }));
    emit(() => chart.emit('drawingsChange', [trendline('d1', candles), trendline('d2', candles)], { kind: 'add', id: 'd2' }));

    await user.click(within(rail()).getByRole('button', { name: 'Remove all drawings on AAPL' }));
    const confirm = screen.getByRole('dialog', { name: 'Remove all drawings on AAPL?' });
    await user.click(within(confirm).getByRole('button', { name: 'Remove all' }));
    expect(selectDrawings(store())).toEqual([]);

    await user.click(await screen.findByRole('button', { name: 'Undo' }));
    expect(selectDrawings(store())).toHaveLength(2);
  });

  it('lists every tool of a group under the headings of its menu, and arms the one picked', async () => {
    const user = userEvent.setup();
    const chart = await renderLoaded();
    await user.click(within(rail()).getByRole('button', { name: 'More lines, channels and pitchforks' }));
    const menu = screen.getByRole('dialog', { name: 'Lines, channels and pitchforks' });
    for (const heading of ['Lines', 'Channels', 'Pitchforks']) expect(within(menu).getByText(heading)).toBeInTheDocument();
    await user.click(within(menu).getByRole('button', { name: 'Cross line' }));
    expect(store().activeTool).toBe('crossLine');
    expect(chart.lastCall('setDrawingTool')).toEqual(['crossLine']);
    // The group's rail button now stands for the tool that was picked.
    expect(within(rail()).getByRole('button', { name: 'Cross line' })).toHaveAttribute('aria-pressed', 'true');

    await user.click(within(rail()).getByRole('button', { name: 'More text and notes' }));
    const notes = screen.getByRole('dialog', { name: 'Text and notes' });
    expect(within(notes).getByText('Content')).toBeInTheDocument();
    for (const tool of ['Pin', 'Table', 'Image', 'Post', 'Idea']) expect(within(notes).getByRole('button', { name: tool })).toBeInTheDocument();
  });

  it('shows the keyboard shortcut of a tool in its menu', async () => {
    const user = userEvent.setup();
    await renderLoaded();
    await user.click(within(rail()).getByRole('button', { name: 'More fibonacci and gann' }));
    const menu = screen.getByRole('dialog', { name: 'Fibonacci and Gann' });
    const fib = within(menu).getByRole('button', { name: 'Fib retracement' });
    expect(fib).toHaveAttribute('aria-keyshortcuts', 'Alt+F');
    expect(fib).toHaveTextContent(/Fib retracement(⌥F|Alt\+F)$/);
    // A tool without a shortcut shows none.
    expect(within(menu).getByRole('button', { name: 'Fib channel' })).toHaveTextContent(/^Fib channel$/);
  });

  it('measures and zooms from the rail, also while drawings are hidden', async () => {
    const user = userEvent.setup();
    const chart = await renderLoaded();
    const measure = () => within(rail()).getByRole('button', { name: /^Measure/ });
    const zoom = () => within(rail()).getByRole('button', { name: 'Zoom in on a range of bars' });

    await user.click(measure());
    expect(store().activeTool).toBe('measure');
    expect(chart.lastCall('setDrawingTool')).toEqual(['measure']);
    expect(measure()).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByText(DRAWING_TOOL_META.measure.hint)).toBeInTheDocument();
    emit(() => chart.emit('toolDone'));
    expect(store().activeTool).toBe('cursor');

    // Hiding drawings takes the drawing tools away, not these two: they draw nothing that stays.
    await user.click(within(rail()).getByRole('button', { name: 'Hide drawings' }));
    expect(measure()).not.toHaveAttribute('aria-disabled', 'true');
    await user.click(zoom());
    expect(store().activeTool).toBe('zoomArea');
    expect(chart.lastCall('setDrawingTool')).toEqual(['zoomArea']);
    await user.click(within(rail()).getByRole('button', { name: /^Trend line/ }));
    expect(store().activeTool).toBe('zoomArea');
  });

  it('forgets the active range preset when the zoom tool changes the view', async () => {
    const user = userEvent.setup();
    const chart = await renderLoaded();
    await user.click(screen.getByRole('button', { name: '6 months' }));
    await flush();
    expect(store().activeRangePreset).toBe('6M');
    emit(() => chart.emit('zoomArea'));
    expect(store().activeRangePreset).toBeNull();
  });

  it('stays in drawing mode and locks all drawings from the rail, and remembers both', async () => {
    const user = userEvent.setup();
    const chart = await renderLoaded();
    expect(chart.lastCall('setKeepDrawingTool')).toEqual([false]);
    expect(chart.lastCall('setDrawingsLocked')).toEqual([false]);
    const stay = () => within(rail()).getByRole('button', { name: /^Stay in drawing mode/ });
    const lock = () => within(rail()).getByRole('button', { name: 'Lock all drawings' });

    await user.click(stay());
    expect(useToolsStore.getState().keepDrawing).toBe(true);
    expect(chart.lastCall('setKeepDrawingTool')).toEqual([true]);
    expect(stay()).toHaveAttribute('aria-pressed', 'true');

    await user.click(lock());
    expect(useToolsStore.getState().lockAllDrawings).toBe(true);
    expect(chart.lastCall('setDrawingsLocked')).toEqual([true]);
    expect(lock()).toHaveAttribute('aria-pressed', 'true');

    await user.click(lock());
    await user.click(stay());
    expect(chart.lastCall('setKeepDrawingTool')).toEqual([false]);
    expect(chart.lastCall('setDrawingsLocked')).toEqual([false]);
  });

  it('arms the cross line with Alt+C', async () => {
    await renderLoaded();
    fireEvent.keyDown(document.body, { key: 'c', code: 'KeyC', altKey: true });
    expect(store().activeTool).toBe('crossLine');
  });

  it('arms tools with Alt shortcuts, cancels with Escape and undoes with Mod+Z', async () => {
    const chart = await renderLoaded();

    fireEvent.keyDown(document.body, { key: 'h', code: 'KeyH', altKey: true });
    expect(store().activeTool).toBe('hline');
    expect(chart.lastCall('setDrawingTool')).toEqual(['hline']);
    expect(screen.getByRole('application')).toHaveFocus();

    fireEvent.keyDown(document.body, { key: 'Escape', code: 'Escape' });
    expect(store().activeTool).toBe('cursor');

    emit(() => chart.emit('drawingsChange', [trendline('d1', dataLoads(chart)[0][0])], { kind: 'add', id: 'd1' }));
    fireEvent.keyDown(document.body, { key: 'z', code: 'KeyZ', ctrlKey: true });
    expect(selectDrawings(store())).toEqual([]);
    fireEvent.keyDown(document.body, { key: 'z', code: 'KeyZ', ctrlKey: true, shiftKey: true });
    expect(selectDrawings(store())).toHaveLength(1);
  });
});

describe('ChartArea: trading overlay and view controls', () => {
  const lines = (chart: FakeChart): PriceLine[] => (chart.lastCall('setPriceLines') as [PriceLine[]])[0];

  it('draws the open position and working orders of the charted symbol as price lines', async () => {
    await loadFakeQuotes(['AAPL', 'MSFT']);
    const chart = await renderLoaded();
    expect(lines(chart)).toEqual([]);
    const last = dataLoads(chart)[0][0].slice(-1)[0].close;
    const limit = Math.round(last * 0.9 * 100) / 100;

    let outcome = { ok: false } as { ok: boolean };
    emit(() => {
      outcome = useTradingStore.getState().placeOrder({ symbol: 'AAPL', side: 'buy', type: 'limit', qty: 5, limitPrice: limit });
    });
    expect(outcome.ok).toBe(true);
    expect(lines(chart)).toEqual([
      { id: expect.stringMatching(/^order:/), price: limit, color: expect.any(String), label: 'Buy limit 5', lineStyle: 'dashed' },
    ]);

    emit(() => {
      outcome = useTradingStore.getState().placeOrder({ symbol: 'AAPL', side: 'buy', type: 'market', qty: 10 });
    });
    expect(outcome.ok).toBe(true);
    const position = useTradingStore.getState().positions.AAPL;
    expect(lines(chart)[0]).toEqual({
      id: 'position:AAPL',
      price: position.avgPrice,
      color: expect.any(String),
      label: `Long 10 @ ${position.avgPrice.toFixed(2)}`,
      lineStyle: 'solid',
    });
    expect(lines(chart)).toHaveLength(2);

    // Lines belong to the charted symbol only.
    emit(() => store().setSymbol('MSFT'));
    await flush();
    expect(lines(chart)).toEqual([]);
  });

  it('keeps the zoom controls off a short indicator pane by lifting them to the price pane', async () => {
    const chart = await renderLoaded();
    const bottomOf = () => (screen.getByRole('group', { name: 'Zoom and view' }).parentElement as HTMLElement).style.bottom;
    expect(bottomOf()).toBe(`${FAKE_LAYOUT.timeAxisHeight + 8}px`);

    // A tall indicator pane has room for the controls: they stay at the bottom of the plot.
    emit(() =>
      chart.emit('layout', {
        ...FAKE_LAYOUT,
        panes: [
          { id: 'price', top: 0, height: 320 },
          { id: 'rsi', top: 321, height: 133 },
        ],
      }),
    );
    expect(bottomOf()).toBe(`${FAKE_LAYOUT.timeAxisHeight + 8}px`);

    // A short one would be covered, so the controls move up by the height below the price pane.
    emit(() =>
      chart.emit('layout', {
        ...FAKE_LAYOUT,
        panes: [
          { id: 'price', top: 0, height: 360 },
          { id: 'rsi', top: 361, height: 93 },
        ],
      }),
    );
    expect(bottomOf()).toBe(`${FAKE_LAYOUT.timeAxisHeight + 94 + 8}px`);
  });

  it('zooms, resets and fits from the on-chart controls and offers "Latest" when scrolled back', async () => {
    const user = userEvent.setup();
    const chart = await renderLoaded();
    const controls = screen.getByRole('group', { name: 'Zoom and view' });

    await user.click(within(controls).getByRole('button', { name: 'Zoom in' }));
    expect((chart.lastCall('zoomBy') as [number])[0]).toBeGreaterThan(1);
    await user.click(within(controls).getByRole('button', { name: 'Zoom out' }));
    expect((chart.lastCall('zoomBy') as [number])[0]).toBeLessThan(1);
    await user.click(within(controls).getByRole('button', { name: 'Reset view' }));
    expect(chart.callsTo('resetView')).toHaveLength(1);
    await user.click(within(controls).getByRole('button', { name: 'Fit all loaded bars' }));
    expect(chart.callsTo('fitAll')).toHaveLength(1);

    expect(screen.queryByRole('button', { name: 'Latest' })).not.toBeInTheDocument();
    emit(() => chart.emit('visibleRange', { from: 1, to: 2, bars: 100, atRealtime: false }));
    await user.click(screen.getByRole('button', { name: 'Latest' }));
    expect(chart.callsTo('scrollToRealtime')).toHaveLength(1);
    emit(() => chart.emit('visibleRange', { from: 1, to: 2, bars: 100, atRealtime: true }));
    expect(screen.queryByRole('button', { name: 'Latest' })).not.toBeInTheDocument();
  });

  it('says whether the market is open and names the data source', async () => {
    const user = userEvent.setup();
    await renderLoaded();
    const footer = screen.getByRole('contentinfo');
    expect(within(footer).getByText('Open')).toBeInTheDocument();
    expect(within(footer).getByText(/closes in/)).toBeInTheDocument();

    await user.click(within(footer).getByRole('button', { name: 'Yahoo Finance · 15 s refresh' }));
    expect(await screen.findByRole('dialog', { name: 'About the data' })).toBeInTheDocument();
  });
});

describe('ChartArea: following the data source', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(NOW_OPEN);
    // Polling runs on the (fake) timers here, as it does in the app.
    source.uninstall();
    source = installFakeSources({ polling: true });
  });

  /** Advances the clock and lets the polls that become due answer. */
  async function advance(ms: number): Promise<void> {
    await act(async () => {
      await vi.advanceTimersByTimeAsync(ms);
    });
  }

  it('updates the forming bar when a newer price is polled, in the engine and in the legend', async () => {
    renderChart();
    await flush();
    const chart = currentFakeChart();
    const loaded = dataLoads(chart)[0][0];
    const last = loaded[loaded.length - 1];

    await advance(20_000);
    const updates = (chart.callsTo('updateLast') as [Candle][]).map(([candle]) => candle);
    expect(updates.length).toBeGreaterThan(0);
    expect(updates.every((candle) => candle.time === last.time)).toBe(true);
    const newest = updates[updates.length - 1];
    expect(newest).not.toEqual(last);
    expect(within(screen.getByRole('group', { name: 'Chart legend' })).getByText(newest.close.toFixed(2))).toBeInTheDocument();
    // Indicators follow the tick: the engine gets values for the changed bar.
    const indicators = (chart.lastCall('setIndicators') as [ChartIndicator[]])[0];
    expect(indicators[0].result.plots[0].values).toHaveLength(loaded.length);
    expect(dataLoads(chart)).toHaveLength(1);
  });

  it('appends the next bar when a new interval starts, without reloading', async () => {
    store().setInterval('1m');
    renderChart();
    await flush();
    const chart = currentFakeChart();
    const loaded = dataLoads(chart)[0][0];
    const last = loaded[loaded.length - 1];

    await advance(61_000);
    const updates = (chart.callsTo('updateLast') as [Candle][]).map(([candle]) => candle);
    const times = Array.from(new Set(updates.map((candle) => candle.time)));
    expect(times).toEqual([last.time, last.time + 60_000]);
    // The bar that finished was sent once more with its final values before the new one.
    const finalOfLast = updates.filter((candle) => candle.time === last.time).pop();
    expect(finalOfLast).toEqual(fakeCandles('AAPL', '1m', 2)[0]);
    expect(dataLoads(chart)).toHaveLength(1);
    const indicators = (chart.lastCall('setIndicators') as [ChartIndicator[]])[0];
    expect(indicators[0].result.plots[0].values).toHaveLength(loaded.length + 1);
  });

  it('loads the bars again when a listing abroad turns out to have other decimals than it was drawn with', async () => {
    const { adoptSymbol, searchWorldwide } = await import('../../data');
    await searchWorldwide('toyota');
    // The check of its decimals fails, and the chart is opened within the minute before the next one.
    source.failWith('network', 'yahoo');
    await adoptSymbol('7203.T');
    source.failWith(null);
    store().setSymbol('7203.T');
    renderChart();
    await flush();
    const chart = currentFakeChart();
    expect(dataLoads(chart)).toHaveLength(1);
    expect(dataLoads(chart)[0][1]).toMatchObject({ symbol: '7203.T', pricePrecision: 2 });

    // Picked again: Yahoo Finance now says one decimal. The data layer lets the bars go, and the chart follows.
    await act(async () => {
      await adoptSymbol('7203.T');
    });
    await advance(4_000);
    const loads = dataLoads(chart);
    expect(loads).toHaveLength(2);
    expect(loads[1][1]).toMatchObject({ symbol: '7203.T', pricePrecision: 1, minTick: 0.1 });
    expect(loads[1][0]).toHaveLength(loads[0][0].length);
    for (const candle of loads[1][0]) expect(Math.round(candle.close * 10) / 10).toBe(candle.close);
    expect(screen.queryByRole('button', { name: /retry/i })).not.toBeInTheDocument();
  });

  it('ignores new prices while another series is loading', async () => {
    renderChart();
    await flush();
    const chart = currentFakeChart();
    data.fetch = () => new Promise<Candle[]>(() => undefined);
    emit(() => store().setInterval('1h'));
    chart.clearCalls();

    await advance(20_000);
    expect(chart.callsTo('updateLast')).toHaveLength(0);
  });
});
