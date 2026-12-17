import { act, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { CHART_TYPES, CHART_TYPE_LABELS } from '../../chart';
import type { Drawing } from '../../chart/drawings/types';
import {
  resetAlertsStore,
  resetChartPrefsStore,
  resetChartStore,
  resetUiStore,
  selectDrawings,
  useAlertsStore,
  useChartPrefsStore,
  useChartStore,
  useUiStore,
} from '../../store';
import { dismissToast } from '../../ui';
import { ChartToolbar } from './ChartToolbar';
import { useReplayStore } from './replay';

const store = () => useChartStore.getState();
const toolbar = () => screen.getByRole('toolbar', { name: 'Chart controls' });

const LEVEL: Drawing = {
  id: 'level-1',
  type: 'hline',
  points: [{ time: Date.UTC(2026, 11, 1), price: 200 }],
  color: '#6aa9ff',
  lineWidth: 2,
  lineStyle: 'solid',
};

beforeEach(() => {
  dismissToast();
  resetUiStore();
  resetChartStore();
  resetAlertsStore();
  resetChartPrefsStore();
  localStorage.clear();
  store().setInterval('1D');
});

describe('ChartToolbar', () => {
  it('is a single labelled toolbar with the interval, chart type, indicators and undo / redo', () => {
    render(<ChartToolbar />);
    expect(toolbar()).toHaveAttribute('aria-orientation', 'horizontal');
    const intervals = within(toolbar()).getByRole('radiogroup', { name: 'Interval' });
    expect(within(intervals).getAllByRole('radio').map((radio) => radio.textContent)).toEqual(['1m', '5m', '15m', '1h', '4h', '1D', '1W']);
    expect(within(intervals).getByRole('radio', { name: '1 day' })).toBeChecked();
    expect(within(toolbar()).getByRole('button', { name: 'Chart type: Candles' })).toBeInTheDocument();
    expect(within(toolbar()).getByRole('button', { name: 'Indicators, 3 on the chart' })).toHaveTextContent('Indicators3');
    expect(within(toolbar()).getByRole('button', { name: 'Undo drawing change' })).toBeDisabled();
    expect(within(toolbar()).getByRole('button', { name: 'Redo drawing change' })).toBeDisabled();
  });

  it('changes the interval from the segmented control and clears the active range preset', async () => {
    const user = userEvent.setup();
    store().applyRangePreset('6M');
    render(<ChartToolbar />);

    await user.click(within(toolbar()).getByRole('radio', { name: '15 minutes' }));
    expect(store().interval).toBe('15m');
    expect(store().activeRangePreset).toBeNull();
    expect(within(toolbar()).getByRole('radio', { name: '15 minutes' })).toBeChecked();

    // Arrow keys inside the radio group pick the neighbouring interval.
    await user.keyboard('{ArrowRight}');
    expect(store().interval).toBe('1h');
  });

  it('uses an interval menu when compact', async () => {
    const user = userEvent.setup();
    render(<ChartToolbar compact />);
    expect(within(toolbar()).queryByRole('radiogroup', { name: 'Interval' })).not.toBeInTheDocument();

    await user.click(within(toolbar()).getByRole('button', { name: 'Interval: 1 day' }));
    const menu = screen.getByRole('menu', { name: 'Interval' });
    expect(within(menu).getByRole('menuitemradio', { name: '1 day' })).toBeChecked();
    await user.click(within(menu).getByRole('menuitemradio', { name: '4 hours' }));
    expect(store().interval).toBe('4h');
    expect(within(toolbar()).getByRole('button', { name: 'Interval: 4 hours' })).toHaveTextContent('4h');
  });

  it('changes the chart type and toggles volume from the chart type menu', async () => {
    const user = userEvent.setup();
    render(<ChartToolbar />);

    await user.click(within(toolbar()).getByRole('button', { name: 'Chart type: Candles' }));
    let menu = screen.getByRole('menu', { name: 'Chart type' });
    expect(within(menu).getAllByRole('menuitemradio').map((item) => item.textContent)).toEqual(CHART_TYPES.map((type) => CHART_TYPE_LABELS[type]));
    expect(within(menu).getByRole('menuitemradio', { name: 'Candles' })).toBeChecked();
    await user.click(within(menu).getByRole('menuitemradio', { name: 'Line' }));
    expect(store().chartType).toBe('line');
    expect(within(toolbar()).getByRole('button', { name: 'Chart type: Line' })).toBeInTheDocument();

    await user.click(within(toolbar()).getByRole('button', { name: 'Chart type: Line' }));
    menu = screen.getByRole('menu', { name: 'Chart type' });
    const volume = within(menu).getByRole('menuitemcheckbox', { name: 'Volume' });
    expect(volume).toBeChecked();
    await user.click(volume);
    expect(store().showVolume).toBe(false);
  });

  it('opens the indicators dialog and counts the indicators on the chart', async () => {
    const user = userEvent.setup();
    render(<ChartToolbar />);

    await user.click(within(toolbar()).getByRole('button', { name: 'Indicators, 3 on the chart' }));
    expect(useUiStore.getState().indicatorsOpen).toBe(true);

    act(() => {
      for (const instance of store().indicators) store().removeIndicator(instance.id);
    });
    const button = within(toolbar()).getByRole('button', { name: 'Indicators, 0 on the chart' });
    expect(button).toHaveTextContent(/^Indicators$/);
  });

  it('undoes and redoes drawing edits, enabling the buttons only when there is something to do', async () => {
    const user = userEvent.setup();
    render(<ChartToolbar />);
    const undo = within(toolbar()).getByRole('button', { name: 'Undo drawing change' });
    const redo = within(toolbar()).getByRole('button', { name: 'Redo drawing change' });

    act(() => {
      store().setDrawings('BTCUSDT', [LEVEL]);
    });
    expect(undo).toBeEnabled();
    expect(redo).toBeDisabled();

    await user.click(undo);
    expect(selectDrawings(store())).toEqual([]);
    expect(undo).toBeDisabled();
    expect(redo).toBeEnabled();

    await user.click(redo);
    expect(selectDrawings(store())).toEqual([LEVEL]);
  });

  it('moves between its controls with the arrow keys', async () => {
    const user = userEvent.setup();
    render(<ChartToolbar compact />);
    const interval = within(toolbar()).getByRole('button', { name: 'Interval: 1 day' });
    act(() => interval.focus());

    await user.keyboard('{ArrowRight}');
    expect(within(toolbar()).getByRole('button', { name: 'Chart type: Candles' })).toHaveFocus();
    await user.keyboard('{ArrowRight}');
    expect(within(toolbar()).getByRole('button', { name: 'Indicators, 3 on the chart' })).toHaveFocus();
    await user.keyboard('{ArrowRight}');
    expect(within(toolbar()).getByRole('button', { name: 'Price alerts' })).toHaveFocus();
    await user.keyboard('{Home}');
    expect(within(toolbar()).getByRole('button', { name: 'Compare symbols' })).toHaveFocus();
    // Undo and redo are disabled, so End lands on the last enabled control.
    await user.keyboard('{End}');
    expect(within(toolbar()).getByRole('button', { name: 'Bar replay' })).toHaveFocus();
  });

  it('opens the compare and alert dialogs and shows how many alerts are active', async () => {
    const user = userEvent.setup();
    render(<ChartToolbar />);
    await user.click(within(toolbar()).getByRole('button', { name: 'Compare symbols' }));
    expect(useUiStore.getState().compareOpen).toBe(true);

    act(() => {
      useAlertsStore.getState().addAlert({ symbol: 'BTCUSDT', condition: 'crossing', price: 100 });
    });
    await user.click(within(toolbar()).getByRole('button', { name: 'Alert, 1 active' }));
    expect(useUiStore.getState().alertsOpen).toBe(true);
    expect(useUiStore.getState().compareOpen).toBe(false);

    act(() => {
      useChartPrefsStore.getState().addCompareSymbol('ETHUSDT');
    });
    expect(within(toolbar()).getByRole('button', { name: 'Compare symbols, 1 added' })).toBeInTheDocument();
  });

  it('starts choosing a replay bar only once a chart has loaded', async () => {
    const user = userEvent.setup();
    render(<ChartToolbar />);
    const replay = within(toolbar()).getByRole('button', { name: 'Replay' });
    expect(replay).toHaveAttribute('aria-pressed', 'false');
    // No chart is mounted in this test, so the replay cannot start.
    await user.click(replay);
    expect(useReplayStore.getState().phase).toBe('off');
  });
});
