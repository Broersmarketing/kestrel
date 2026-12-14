import { act, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { CANDLE_PRESETS, resetChartPrefsStore, resetUiStore, useChartPrefsStore, useUiStore } from '../../store';
import { toHex6 } from './CandleColorField';
import { ChartSettingsDialog } from './ChartSettingsDialog';

vi.mock('../../data', async () => (await import('../../store/testing/fakeData')).fakeDataModule);

const prefs = () => useChartPrefsStore.getState();

beforeEach(() => {
  localStorage.clear();
  resetUiStore();
  resetChartPrefsStore();
  act(() => useUiStore.getState().openDialog('chartSettings'));
});

describe('Chart settings: candle colours', () => {
  it('sets one colour from the hex field and keeps the rest as they were on screen', async () => {
    const user = userEvent.setup();
    render(<ChartSettingsDialog />);
    const dialog = screen.getByRole('dialog', { name: 'Chart settings' });
    const grid = within(dialog).getByRole('group', { name: 'Candle colours' });
    expect(within(grid).getAllByRole('button').map((button) => button.getAttribute('aria-label')?.split(':')[0])).toEqual([
      'Rising body colour',
      'Falling body colour',
      'Rising border colour',
      'Falling border colour',
      'Rising wick colour',
      'Falling wick colour',
    ]);

    await user.click(within(grid).getByRole('button', { name: /^Falling wick colour/ }));
    const hex = screen.getByRole('textbox', { name: 'Falling wick: hex value' });
    await user.clear(hex);
    await user.type(hex, '#123456');
    expect(prefs().candleColors?.downWick).toBe('#123456');
    // The other colours start from what the chart showed (the theme's up / down colours).
    expect(prefs().candleColors?.upBody).toBe(prefs().candleColors?.upWick);
  });

  it('applies a preset, a transparent body and goes back to the theme colours', async () => {
    const user = userEvent.setup();
    render(<ChartSettingsDialog />);
    const presets = screen.getByRole('group', { name: 'Candle colour presets' });
    expect(within(presets).getByRole('button', { name: 'Theme colours' })).toHaveAttribute('aria-pressed', 'true');

    await user.click(within(presets).getByRole('button', { name: CANDLE_PRESETS[1].label }));
    expect(prefs().candleColors).toEqual(CANDLE_PRESETS[1].colors);
    expect(within(presets).getByRole('button', { name: 'Theme colours' })).toHaveAttribute('aria-pressed', 'false');

    await user.click(screen.getByRole('button', { name: /^Rising body colour/ }));
    await user.click(screen.getByRole('button', { name: 'No fill' }));
    expect(prefs().candleColors?.upBody).toBe('transparent');
    expect(screen.getByRole('button', { name: 'Rising body colour: no fill' })).toBeInTheDocument();

    await user.click(within(presets).getByRole('button', { name: 'Theme colours' }));
    expect(prefs().candleColors).toBeNull();
  });
});

describe('toHex6', () => {
  it('normalises hex and opaque rgb colours for the native picker and rejects the rest', () => {
    expect(toHex6('#ABC')).toBe('#aabbcc');
    expect(toHex6('12aB34')).toBe('#12ab34');
    expect(toHex6('transparent')).toBeNull();
    expect(toHex6('rgb(76, 195, 138)')).toBe('#4cc38a');
    expect(toHex6('rgba(1, 2, 3, 1)')).toBe('#010203');
    expect(toHex6('rgba(1, 2, 3, 0.5)')).toBeNull();
    expect(toHex6('rgb(300, 2, 3)')).toBeNull();
  });
});
