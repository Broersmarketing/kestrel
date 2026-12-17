import { act, fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useChartStore, useUiStore } from '../../store';
import { resetApp } from '../common/testing/resetApp';
import { GlobalHotkeys } from '../layout/GlobalHotkeys';
import { SymbolSearchDialog } from './SymbolSearchDialog';
import { openSymbolSearch } from './openSymbolSearch';

function setup() {
  const user = userEvent.setup();
  render(
    <>
      <button type="button">Somewhere</button>
      <input aria-label="Notes" />
      <GlobalHotkeys />
      <SymbolSearchDialog />
    </>,
  );
  return { user };
}

const dialog = () => screen.queryByRole('dialog', { name: 'Search symbols' });

beforeEach(() => {
  resetApp();
});

describe('SymbolSearchDialog', () => {
  it('is closed until asked for', () => {
    setup();
    expect(dialog()).not.toBeInTheDocument();
  });

  it('opens with "/" and focuses the search field', async () => {
    const { user } = setup();
    await user.keyboard('/');
    expect(dialog()).toBeInTheDocument();
    const input = screen.getByRole('combobox', { name: 'Search symbols' });
    expect(input).toHaveFocus();
    expect(input).toHaveValue('');
  });

  it('opens with Mod+K, even from a text field', async () => {
    setup();
    screen.getByRole('textbox', { name: 'Notes' }).focus();
    fireEvent.keyDown(document.activeElement ?? document.body, { key: 'k', code: 'KeyK', ctrlKey: true });
    expect(dialog()).toBeInTheDocument();
  });

  it('opens pre-filled when a letter or digit is typed while nothing editable has focus', async () => {
    const { user } = setup();
    screen.getByRole('button', { name: 'Somewhere' }).focus();
    await user.keyboard('s');
    const input = screen.getByRole('combobox', { name: 'Search symbols' });
    expect(input).toHaveValue('S');
    expect(input).toHaveFocus();
    // Typing simply continues in the field.
    await user.keyboard('ol');
    expect(input).toHaveValue('Sol');
    expect(screen.getAllByRole('option')[0]).toHaveTextContent('SOLUSDT');
  });

  it('does not hijack typing in a text field or modified keys', async () => {
    const { user } = setup();
    const notes = screen.getByRole('textbox', { name: 'Notes' });
    await user.click(notes);
    await user.keyboard('abc/');
    expect(notes).toHaveValue('abc/');
    expect(dialog()).not.toBeInTheDocument();

    screen.getByRole('button', { name: 'Somewhere' }).focus();
    fireEvent.keyDown(document.activeElement ?? document.body, { key: 't', code: 'KeyT', altKey: true });
    expect(dialog()).not.toBeInTheDocument();
  });

  it('charts the chosen symbol, closes, and remembers it as recent', async () => {
    const { user } = setup();
    expect(useChartStore.getState().symbol).toBe('BTCUSDT');
    await user.keyboard('/');
    await user.keyboard('ethusdt{Enter}');
    expect(useChartStore.getState().symbol).toBe('ETHUSDT');
    expect(dialog()).not.toBeInTheDocument();
    expect(useUiStore.getState().symbolSearchOpen).toBe(false);

    // Next time the recent symbols lead the list.
    await user.keyboard('/');
    const recent = screen.getByRole('group', { name: 'Recent' });
    expect(recent).toHaveTextContent('ETHUSDT');
    expect(recent).toHaveTextContent('BTCUSDT');
  });

  it('closes on Escape without changing the symbol and forgets the typed seed', async () => {
    const { user } = setup();
    screen.getByRole('button', { name: 'Somewhere' }).focus();
    await user.keyboard('t');
    expect(screen.getByRole('combobox')).toHaveValue('T');
    await user.keyboard('{Escape}');
    expect(dialog()).not.toBeInTheDocument();
    expect(useChartStore.getState().symbol).toBe('BTCUSDT');

    // Opened another way, the search starts empty.
    act(() => useUiStore.getState().openDialog('symbolSearch'));
    expect(screen.getByRole('combobox')).toHaveValue('');
  });

  it('can be opened programmatically with a seed', () => {
    setup();
    act(() => openSymbolSearch('SOLUSDT'));
    expect(screen.getByRole('combobox')).toHaveValue('SOLUSDT');
    expect(screen.getAllByRole('option')[0]).toHaveTextContent('Solana');
  });
});
