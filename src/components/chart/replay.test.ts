import { FALLBACK_CHART_THEME } from '../../chart';
import { resetChartStore } from '../../store';
import type { Candle } from '../../types';
import { dismissToast } from '../../ui';
import { registerActiveChart } from './activeChart';
import { abandonReplay, exitReplay, isReplaying, setReplayPlaying, startReplayAt, startReplaySelection, stepReplay, toggleReplay, useReplayStore } from './replay';
import { createFakeChart } from './testing/fakeChart';
import type { FakeChart } from './testing/fakeChart';
import { createChartViewStore } from './viewStore';
import type { ChartViewStore } from './viewStore';

vi.mock('../../data', async () => (await import('../../store/testing/fakeData')).fakeDataModule);

const DAY = 86_400_000;
const CANDLES: Candle[] = Array.from({ length: 10 }, (_, i) => ({ time: i * DAY, open: 10 + i, high: 11 + i, low: 9 + i, close: 10.5 + i, volume: 100 }));

let view: ChartViewStore;
let chart: FakeChart;
let unregister: () => void;

beforeEach(() => {
  dismissToast();
  resetChartStore();
  abandonReplay();
  chart = createFakeChart(document.createElement('div'), { theme: FALLBACK_CHART_THEME });
  view = createChartViewStore();
  view.setState({ chart, status: 'ready', candles: CANDLES, series: { symbol: 'BTCUSDT', interval: '1D' } });
  unregister = registerActiveChart(view, () => null);
});

afterEach(() => {
  abandonReplay();
  unregister();
});

describe('bar replay', () => {
  it('selects, starts at a bar, steps forward and restores the full series on exit', () => {
    toggleReplay();
    expect(useReplayStore.getState().phase).toBe('select');
    expect(isReplaying()).toBe(false);

    startReplayAt(4);
    expect(useReplayStore.getState()).toMatchObject({ phase: 'active', index: 4, total: 10, barTime: 4 * DAY });
    expect(isReplaying()).toBe(true);
    expect(view.getState().candles).toHaveLength(5);
    expect((chart.lastCall('setData')?.[0] as Candle[]).length).toBe(5);

    expect(stepReplay()).toBe(true);
    expect(view.getState().candles).toHaveLength(6);
    expect(chart.lastCall('updateLast')?.[0]).toBe(CANDLES[5]);

    exitReplay();
    expect(useReplayStore.getState().phase).toBe('off');
    expect(view.getState().candles).toBe(CANDLES);
    expect((chart.lastCall('setData')?.[0] as Candle[]).length).toBe(10);
  });

  it('keeps at least one bar on each side of the start and stops at the end', () => {
    startReplayAt(0);
    expect(useReplayStore.getState().index).toBe(1);
    startReplaySelection();
    startReplayAt(99);
    expect(useReplayStore.getState().index).toBe(8);

    setReplayPlaying(true);
    expect(stepReplay()).toBe(true);
    expect(stepReplay()).toBe(false);
    expect(useReplayStore.getState().playing).toBe(false);
    expect(view.getState().candles).toHaveLength(10);
  });

  it('does not start without loaded bars', () => {
    view.setState({ status: 'loading' });
    startReplaySelection();
    expect(useReplayStore.getState().phase).toBe('off');
  });

  it('abandons without touching the chart when the series is replaced', () => {
    startReplayAt(5);
    chart.clearCalls();
    abandonReplay();
    expect(useReplayStore.getState().phase).toBe('off');
    expect(chart.callsTo('setData')).toEqual([]);
  });
});
