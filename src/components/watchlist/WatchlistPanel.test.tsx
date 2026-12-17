import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MAX_WATCHLISTS, resetChartStore, resetUiStore, resetWatchlistStore, useChartStore, useWatchlistStore } from '../../store';
import { QUOTE_TICK_MS, resetQuoteService } from '../../store/quotes';
import { fakeMarket } from '../../store/testing/fakeData';
import { Toaster, dismissToast } from '../../ui';
import { RESORT_INTERVAL_MS } from './useSortedSymbols';
import { resetWatchlistView, useWatchlistViewStore } from './viewStore';
import { WatchlistPanel } from './WatchlistPanel';

vi.mock('../../data', async () => {
  const { fakeDataModule } = await import('../../store/testing/fakeData');
  return { ...fakeDataModule, getSparkline: () => [1, 3, 2, 4] };
});

// The real picker is built by another team; the add flow only relies on its documented props.
vi.mock('../common/SymbolPicker', async () => {
  const { FAKE_SYMBOLS } = await import('../../store/testing/fakeData');
  type PickerProps = import('../common/SymbolPicker').SymbolPickerProps;
  return {
    SymbolPicker: ({ onSelect, renderAction, label }: PickerProps) => (
      <div role="search" aria-label={label}>
        {FAKE_SYMBOLS.filter((info) => ['AAPL', 'GLD', 'TLT'].includes(info.symbol)).map((info) => (
          <div key={info.symbol}>
            <button type="button" onClick={() => onSelect(info)}>
              Pick {info.symbol}
            </button>
            {renderAction?.(info)}
          </div>
        ))}
      </div>
    ),
  };
});

const lists = () => useWatchlistStore.getState().lists;
const activeList = () => {
  const state = useWatchlistStore.getState();
  return state.lists.find((entry) => entry.id === state.activeListId) ?? state.lists[0];
};
const rowOf = (symbol: string): HTMLElement => {
  const row = screen.getAllByRole('row').find((element) => element.dataset.symbol === symbol);
  if (!row) throw new Error(`no row for ${symbol}`);
  return row;
};
const rowSymbols = (): string[] =>
  screen
    .getAllByRole('row')
    .map((row) => row.dataset.symbol)
    .filter((symbol): symbol is string => symbol !== undefined);
const liveRegion = (): HTMLElement => {
  const region = screen.getAllByRole('status').find((element) => element.parentElement?.classList.contains('k-wl'));
  if (!region) throw new Error('no live region');
  return region;
};

function renderPanel(onSymbolChosen = vi.fn()) {
  const view = render(
    <>
      <WatchlistPanel onSymbolChosen={onSymbolChosen} />
      <Toaster />
    </>,
  );
  return { ...view, onSymbolChosen };
}

async function openSwitcher(user: ReturnType<typeof userEvent.setup>): Promise<void> {
  await user.click(screen.getByRole('button', { name: /^Watchlist: / }));
}

beforeEach(() => {
  fakeMarket.reset();
  resetQuoteService();
  resetWatchlistStore();
  resetChartStore();
  resetUiStore();
  resetWatchlistView();
});

afterEach(() => {
  cleanup();
  act(() => dismissToast());
  resetQuoteService();
  vi.useRealTimers();
});

describe('WatchlistPanel rows', () => {
  it('renders the active list with prices, changes and the data-source note', () => {
    fakeMarket.setQuote('AAPL', { price: 202 });
    fakeMarket.setQuote('MSFT', { price: 396, marketOpen: false });
    renderPanel();

    expect(screen.getByRole('region', { name: 'Watchlist' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Watchlist: Favourites, 10 symbols' })).toBeInTheDocument();
    expect(screen.getAllByRole('columnheader').map((header) => header.textContent)).toEqual(['Symbol', 'Last', 'Chg%', 'Actions']);
    expect(rowSymbols()).toEqual(activeList().symbols);

    const apple = within(rowOf('AAPL'));
    expect(apple.getByRole('rowheader')).toHaveTextContent('AAPL');
    expect(apple.getByRole('rowheader')).toHaveTextContent('Stock');
    expect(apple.getByTitle('Apple Inc.')).toHaveTextContent('Apple Inc.');
    expect(apple.getByText('202.00')).toHaveClass('num');
    expect(apple.getByText('+1.00%')).toBeInTheDocument();
    expect(apple.getByText('▲')).toBeInTheDocument();
    expect(apple.queryByText('closed')).not.toBeInTheDocument();

    const microsoft = within(rowOf('MSFT'));
    expect(microsoft.getByText('−1.00%')).toBeInTheDocument();
    expect(microsoft.getByText('closed')).toBeInTheDocument();
    expect(microsoft.getByRole('rowheader')).toHaveTextContent('market closed');

    // Each instrument is formatted with its own price precision.
    expect(within(rowOf('EURUSD')).getByText('1.08500')).toBeInTheDocument();
    expect(within(rowOf('BTCUSDT')).getByText('65,000.00')).toBeInTheDocument();

    expect(screen.getByText('Yahoo Finance · 15 s refresh')).toBeInTheDocument();
    expect(screen.getByText('10 of 100 symbols')).toBeInTheDocument();
  });

  it('marks the charted symbol and keeps a single tab stop', () => {
    renderPanel();
    expect(rowOf('AAPL')).toHaveAttribute('aria-current', 'true');
    expect(rowOf('MSFT')).not.toHaveAttribute('aria-current');
    const tabbable = screen.getAllByRole('row').filter((row) => row.tabIndex === 0);
    expect(tabbable).toEqual([rowOf('AAPL')]);
  });

  it('skips symbols that no longer exist', () => {
    const list = activeList();
    useWatchlistStore.setState({ lists: [{ ...list, symbols: ['AAPL', 'GONE', 'MSFT'] }, ...lists().slice(1)] });
    renderPanel();
    expect(rowSymbols()).toEqual(['AAPL', 'MSFT']);
    expect(screen.getByText('2 of 100 symbols')).toBeInTheDocument();
  });

  it('updates a row when its quote ticks', () => {
    vi.useFakeTimers();
    renderPanel();
    const msftPrice = within(rowOf('MSFT')).getByText('400.00');
    fakeMarket.setQuote('AAPL', { price: 205 });
    act(() => {
      vi.advanceTimersByTime(QUOTE_TICK_MS);
    });
    expect(within(rowOf('AAPL')).getByText('205.00')).toBeInTheDocument();
    expect(within(rowOf('AAPL')).getByText('+2.50%')).toBeInTheDocument();
    expect(within(rowOf('MSFT')).getByText('400.00')).toBe(msftPrice);
  });
});

describe('WatchlistPanel choosing a symbol', () => {
  it('charts the clicked row and reports it', async () => {
    const user = userEvent.setup();
    const { onSymbolChosen } = renderPanel();
    await user.click(within(rowOf('NVDA')).getByText('NVDA'));
    expect(useChartStore.getState().symbol).toBe('NVDA');
    expect(onSymbolChosen).toHaveBeenCalledExactlyOnceWith('NVDA');
    expect(rowOf('NVDA')).toHaveAttribute('aria-current', 'true');
    expect(rowOf('AAPL')).not.toHaveAttribute('aria-current');
  });

  it('charts the focused row with Enter', async () => {
    const user = userEvent.setup();
    const { onSymbolChosen } = renderPanel();
    act(() => rowOf('SPY').focus());
    await user.keyboard('{Enter}');
    expect(useChartStore.getState().symbol).toBe('SPY');
    expect(onSymbolChosen).toHaveBeenCalledExactlyOnceWith('SPY');
  });

  it('does not chart when the row menu button is pressed', async () => {
    const user = userEvent.setup();
    const { onSymbolChosen } = renderPanel();
    await user.click(screen.getByRole('button', { name: 'Actions for MSFT' }));
    expect(screen.getByRole('menu', { name: 'Actions for MSFT' })).toBeInTheDocument();
    expect(onSymbolChosen).not.toHaveBeenCalled();
    expect(useChartStore.getState().symbol).toBe('AAPL');
  });
});

describe('WatchlistPanel keyboard', () => {
  it('moves focus with the arrow keys, Home and End', async () => {
    const user = userEvent.setup();
    renderPanel();
    const order = activeList().symbols;
    await user.tab();
    await user.tab();
    await user.tab();
    await user.tab();
    expect(rowOf('AAPL')).toHaveFocus();

    await user.keyboard('{ArrowDown}');
    expect(rowOf(order[1])).toHaveFocus();
    expect(rowOf(order[1]).tabIndex).toBe(0);
    expect(rowOf('AAPL').tabIndex).toBe(-1);

    await user.keyboard('{End}');
    expect(rowOf(order[order.length - 1])).toHaveFocus();
    await user.keyboard('{ArrowDown}');
    expect(rowOf(order[order.length - 1])).toHaveFocus();
    await user.keyboard('{Home}');
    expect(rowOf(order[0])).toHaveFocus();
    await user.keyboard('{ArrowUp}');
    expect(rowOf(order[0])).toHaveFocus();

    // ArrowRight reaches the row's menu button, ArrowLeft returns to the row.
    await user.keyboard('{ArrowRight}');
    expect(screen.getByRole('button', { name: `Actions for ${order[0]}` })).toHaveFocus();
    await user.keyboard('{ArrowLeft}');
    expect(rowOf(order[0])).toHaveFocus();
  });

  it('removes the focused row with Delete, moves focus on and restores it with Undo', async () => {
    const user = userEvent.setup();
    renderPanel();
    const before = activeList().symbols.slice();
    act(() => rowOf('MSFT').focus());
    await user.keyboard('{Delete}');

    expect(activeList().symbols).toEqual(before.filter((symbol) => symbol !== 'MSFT'));
    expect(rowSymbols()).not.toContain('MSFT');
    expect(rowOf(before[2])).toHaveFocus();

    const toast = screen.getByText('MSFT removed from Favourites');
    expect(toast).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Undo' }));
    expect(activeList().symbols).toEqual(before);
    expect(rowSymbols()).toEqual(before);
  });

  it('reorders with Alt+Arrow in custom order and announces the new position', async () => {
    const user = userEvent.setup();
    renderPanel();
    const before = activeList().symbols.slice();
    act(() => rowOf('AAPL').focus());

    await user.keyboard('{Alt>}{ArrowDown}{/Alt}');
    expect(activeList().symbols.slice(0, 3)).toEqual([before[1], 'AAPL', before[2]]);
    expect(liveRegion()).toHaveTextContent('AAPL moved to position 2 of 10');
    expect(rowOf('AAPL')).toHaveFocus();
    expect(rowOf('AAPL')).toHaveAttribute('aria-rowindex', '3');

    await user.keyboard('{Alt>}{ArrowUp}{/Alt}');
    expect(activeList().symbols).toEqual(before);
    expect(liveRegion()).toHaveTextContent('AAPL moved to position 1 of 10');

    await user.keyboard('{Alt>}{ArrowUp}{/Alt}');
    expect(activeList().symbols).toEqual(before);
    expect(liveRegion()).toHaveTextContent('AAPL is already at the top of the list');
  });
});

describe('WatchlistPanel sorting', () => {
  it('sorts the view without touching the saved order and blocks reordering meanwhile', async () => {
    const user = userEvent.setup();
    renderPanel();
    const saved = activeList().symbols.slice();

    await user.click(screen.getByRole('button', { name: 'Sort: Custom order' }));
    await user.click(screen.getByRole('menuitemradio', { name: 'Symbol A–Z' }));
    expect(rowSymbols()).toEqual(saved.slice().sort());
    expect(activeList().symbols).toEqual(saved);
    expect(screen.getByRole('columnheader', { name: /Symbol/ })).toHaveAttribute('aria-sort', 'ascending');

    act(() => rowOf('MSFT').focus());
    await user.keyboard('{Alt>}{ArrowDown}{/Alt}');
    expect(activeList().symbols).toEqual(saved);
    expect(liveRegion()).toHaveTextContent(/custom order/i);

    await user.click(screen.getByRole('button', { name: 'Sort: Symbol A–Z' }));
    await user.click(screen.getByRole('menuitemradio', { name: 'Custom order' }));
    expect(rowSymbols()).toEqual(saved);
  });

  it('orders by day change, highest first', async () => {
    const user = userEvent.setup();
    fakeMarket.setQuote('NVDA', { price: 126 });
    fakeMarket.setQuote('AAPL', { price: 190 });
    renderPanel();
    await user.click(screen.getByRole('button', { name: 'Sort: Custom order' }));
    await user.click(screen.getByRole('menuitemradio', { name: 'Change % high–low' }));
    const shown = rowSymbols();
    expect(shown[0]).toBe('NVDA');
    expect(shown[shown.length - 1]).toBe('AAPL');
    expect(screen.getByRole('columnheader', { name: /Chg%/ })).toHaveAttribute('aria-sort', 'descending');
  });
});

describe('WatchlistPanel timed re-sort', () => {
  it('re-orders a change-sorted list on a timer and keeps focus on the same row', () => {
    vi.useFakeTimers();
    fakeMarket.setQuote('NVDA', { price: 126 });
    act(() => useWatchlistViewStore.getState().setSortMode('changeDesc'));
    renderPanel();
    expect(rowSymbols()[0]).toBe('NVDA');
    act(() => rowOf('NVDA').focus());

    // The price falls; the order follows on the next timed re-sort, not on the tick itself.
    fakeMarket.setQuote('NVDA', { price: 100 });
    act(() => {
      vi.advanceTimersByTime(QUOTE_TICK_MS);
    });
    expect(within(rowOf('NVDA')).getByText('100.00')).toBeInTheDocument();
    expect(rowSymbols()[0]).toBe('NVDA');

    act(() => {
      vi.advanceTimersByTime(RESORT_INTERVAL_MS);
    });
    const shown = rowSymbols();
    expect(shown[shown.length - 1]).toBe('NVDA');
    expect(rowOf('NVDA')).toHaveFocus();
    expect(rowOf('NVDA').tabIndex).toBe(0);
  });

  it('remembers the sort while the panel is unmounted', async () => {
    const user = userEvent.setup();
    const first = renderPanel();
    await user.click(screen.getByRole('button', { name: 'Sort: Custom order' }));
    await user.click(screen.getByRole('menuitemradio', { name: 'Symbol A–Z' }));
    first.unmount();
    renderPanel();
    expect(screen.getByRole('button', { name: 'Sort: Symbol A–Z' })).toBeInTheDocument();
    expect(rowSymbols()).toEqual(activeList().symbols.slice().sort());
  });
});

describe('WatchlistPanel row menu', () => {
  it('opens the same menu from a context-menu request on a row', () => {
    renderPanel();
    fireEvent.contextMenu(within(rowOf('SPY')).getByText('SPY'), { clientX: 40, clientY: 60 });
    const menu = within(screen.getByRole('menu', { name: 'Actions for SPY' }));
    expect(menu.getByRole('menuitem', { name: 'Open chart' })).toBeInTheDocument();
    fireEvent.click(menu.getByRole('menuitem', { name: 'Remove from list' }));
    expect(activeList().symbols).not.toContain('SPY');
  });

  it('moves, copies and removes a symbol', async () => {
    const user = userEvent.setup();
    renderPanel();
    const before = activeList().symbols.slice();
    const crypto = lists().find((entry) => entry.name === 'Crypto');
    expect(crypto?.symbols).not.toContain('NVDA');

    await user.click(screen.getByRole('button', { name: 'Actions for NVDA' }));
    await user.click(screen.getByRole('menuitem', { name: 'Move to top' }));
    expect(activeList().symbols[0]).toBe('NVDA');
    expect(liveRegion()).toHaveTextContent('NVDA moved to position 1 of 10');
    expect(screen.getByRole('button', { name: 'Actions for NVDA' })).toHaveFocus();

    await user.click(screen.getByRole('button', { name: 'Actions for NVDA' }));
    expect(screen.getByRole('menuitem', { name: 'Move up' })).toHaveAttribute('aria-disabled', 'true');
    expect(screen.getByRole('menuitem', { name: 'US Tech (already added)' })).toHaveAttribute('aria-disabled', 'true');
    await user.click(screen.getByRole('menuitem', { name: 'Crypto' }));
    expect(lists().find((entry) => entry.name === 'Crypto')?.symbols).toContain('NVDA');
    expect(screen.getByText('NVDA added to Crypto')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Actions for NVDA' }));
    await user.click(screen.getByRole('menuitem', { name: 'Remove from list' }));
    expect(activeList().symbols).toEqual(before.filter((symbol) => symbol !== 'NVDA'));
    expect(screen.getByText('NVDA removed from Favourites')).toBeInTheDocument();
  });

  it('opens the chart from the menu', async () => {
    const user = userEvent.setup();
    const { onSymbolChosen } = renderPanel();
    await user.click(screen.getByRole('button', { name: 'Actions for QQQ' }));
    await user.click(screen.getByRole('menuitem', { name: 'Open chart' }));
    expect(useChartStore.getState().symbol).toBe('QQQ');
    expect(onSymbolChosen).toHaveBeenCalledExactlyOnceWith('QQQ');
  });
});

describe('WatchlistPanel lists', () => {
  it('switches between lists', async () => {
    const user = userEvent.setup();
    renderPanel();
    await openSwitcher(user);
    expect(screen.getByRole('menuitemradio', { name: 'Favourites' })).toHaveAttribute('aria-checked', 'true');
    await user.click(screen.getByRole('menuitemradio', { name: 'Crypto' }));
    expect(activeList().name).toBe('Crypto');
    expect(rowSymbols()).toEqual(activeList().symbols);
    expect(screen.getByRole('grid', { name: 'Crypto symbols' })).toBeInTheDocument();
  });

  it('creates a list, showing the validation errors of the store inline', async () => {
    const user = userEvent.setup();
    renderPanel();
    await openSwitcher(user);
    await user.click(screen.getByRole('menuitem', { name: 'New list…' }));
    const dialog = within(screen.getByRole('dialog', { name: 'New watchlist' }));
    const field = dialog.getByRole('textbox', { name: 'List name' });
    expect(field).toHaveFocus();

    await user.click(dialog.getByRole('button', { name: 'Create list' }));
    expect(field).toHaveAccessibleDescription('Watchlist name is required.');
    expect(field).toBeInvalid();

    await user.type(field, 'favourites');
    expect(field).not.toBeInvalid();
    await user.keyboard('{Enter}');
    expect(field).toHaveAccessibleDescription('A watchlist named "favourites" already exists.');

    await user.clear(field);
    await user.type(field, 'A name that is far longer than thirty-two characters');
    await user.keyboard('{Enter}');
    expect(field).toHaveAccessibleDescription('Watchlist name can be at most 32 characters.');
    expect(lists()).toHaveLength(4);

    await user.clear(field);
    await user.type(field, 'Swing ideas');
    await user.keyboard('{Enter}');
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(lists()).toHaveLength(5);
    expect(activeList().name).toBe('Swing ideas');
    expect(screen.getByText('This list is empty')).toBeInTheDocument();
  });

  it('explains when the list limit is reached', async () => {
    const user = userEvent.setup();
    const store = useWatchlistStore.getState();
    for (let index = lists().length; index < MAX_WATCHLISTS; index += 1) store.createList(`List ${index}`);
    expect(lists()).toHaveLength(MAX_WATCHLISTS);
    renderPanel();
    await openSwitcher(user);
    await user.click(screen.getByRole('menuitem', { name: 'New list…' }));
    const dialog = within(screen.getByRole('dialog', { name: 'New watchlist' }));
    const field = dialog.getByRole('textbox', { name: 'List name' });
    await user.type(field, 'One too many');
    await user.keyboard('{Enter}');
    expect(field).toHaveAccessibleDescription(`You can keep up to ${MAX_WATCHLISTS} watchlists. Delete one to add another.`);
    expect(dialog.getByText(/You can keep up to/)).toBeVisible();
    expect(lists()).toHaveLength(MAX_WATCHLISTS);
  });

  it('renames the active list', async () => {
    const user = userEvent.setup();
    renderPanel();
    await openSwitcher(user);
    await user.click(screen.getByRole('menuitem', { name: 'Rename…' }));
    const dialog = within(screen.getByRole('dialog', { name: 'Rename watchlist' }));
    const field = dialog.getByRole('textbox', { name: 'List name' });
    expect(field).toHaveValue('Favourites');

    await user.clear(field);
    await user.type(field, 'crypto');
    await user.click(dialog.getByRole('button', { name: 'Rename' }));
    expect(field).toHaveAccessibleDescription('A watchlist named "crypto" already exists.');

    await user.clear(field);
    await user.type(field, 'Core holdings{Enter}');
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(activeList().name).toBe('Core holdings');
    expect(screen.getByRole('button', { name: /^Watchlist: Core holdings/ })).toBeInTheDocument();
  });

  it('duplicates the active list', async () => {
    const user = userEvent.setup();
    renderPanel();
    const original = activeList();
    await openSwitcher(user);
    await user.click(screen.getByRole('menuitem', { name: 'Duplicate' }));
    expect(lists()).toHaveLength(5);
    expect(activeList().name).toBe('Favourites copy');
    expect(activeList().symbols).toEqual(original.symbols);
    expect(screen.getByText('Duplicated as “Favourites copy”')).toBeInTheDocument();
  });

  it('deletes a list after confirmation', async () => {
    const user = userEvent.setup();
    renderPanel();
    await openSwitcher(user);
    await user.click(screen.getByRole('menuitem', { name: 'Delete list…' }));
    const dialog = within(screen.getByRole('dialog', { name: 'Delete “Favourites”?' }));
    expect(dialog.getByText(/its 10 symbols are removed/)).toBeInTheDocument();

    await user.click(dialog.getByRole('button', { name: 'Cancel' }));
    expect(lists()).toHaveLength(4);

    await openSwitcher(user);
    await user.click(screen.getByRole('menuitem', { name: 'Delete list…' }));
    await user.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Delete list' }));
    expect(lists().map((entry) => entry.name)).toEqual(['US Tech', 'Crypto', 'FX & Macro']);
    expect(activeList().name).toBe('US Tech');
    expect(screen.getByText('“Favourites” deleted')).toBeInTheDocument();
  });

  it('does not offer deleting the last list and says why', async () => {
    const user = userEvent.setup();
    useWatchlistStore.setState({ lists: [activeList()] });
    renderPanel();
    await openSwitcher(user);
    const item = screen.getByRole('menuitem', { name: 'Delete list…' });
    expect(item).toHaveAttribute('aria-disabled', 'true');
    expect(item).toHaveAccessibleDescription('This is your only watchlist, so it cannot be deleted.');
    await user.click(item);
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(lists()).toHaveLength(1);
  });
});

describe('WatchlistPanel adding symbols', () => {
  it('adds through the picker, keeps it open and confirms each change', async () => {
    const user = userEvent.setup();
    renderPanel();
    await user.click(screen.getByRole('button', { name: 'Add symbol' }));
    const popover = within(screen.getByRole('dialog', { name: 'Add to Favourites' }));
    expect(popover.getByRole('search', { name: 'Search symbols to add to Favourites' })).toBeInTheDocument();
    const status = popover.getByRole('status');
    expect(status).toHaveAttribute('aria-live', 'polite');

    // Choosing a result adds it.
    await user.click(popover.getByRole('button', { name: 'Pick TLT' }));
    expect(activeList().symbols).toContain('TLT');
    expect(status).toHaveTextContent('TLT added to Favourites');
    expect(rowSymbols()).toContain('TLT');

    // The per-row toggle reflects and changes membership.
    const tlt = popover.getByRole('button', { name: 'Add TLT to Favourites' });
    expect(tlt).toHaveAttribute('aria-pressed', 'true');
    expect(tlt).toHaveTextContent('Added');
    const gld = popover.getByRole('button', { name: 'Add GLD to Favourites' });
    expect(gld).toHaveAttribute('aria-pressed', 'false');
    expect(gld).toHaveTextContent('Add');
    await user.click(gld);
    expect(activeList().symbols).toContain('GLD');
    expect(gld).toHaveAttribute('aria-pressed', 'true');
    expect(status).toHaveTextContent('GLD added to Favourites');

    await user.click(tlt);
    expect(activeList().symbols).not.toContain('TLT');
    expect(status).toHaveTextContent('TLT removed from Favourites');

    // Choosing something already listed changes nothing.
    await user.click(popover.getByRole('button', { name: 'Pick AAPL' }));
    expect(status).toHaveTextContent('AAPL is already in Favourites');
    expect(activeList().symbols.filter((symbol) => symbol === 'AAPL')).toHaveLength(1);

    // Still open after several additions; Done closes it.
    await user.click(popover.getByRole('button', { name: 'Done' }));
    expect(screen.queryByRole('dialog', { name: 'Add to Favourites' })).not.toBeInTheDocument();
  });

  it('shows an empty state whose action opens the picker', async () => {
    const user = userEvent.setup();
    useWatchlistStore.getState().createList('Fresh');
    renderPanel();
    expect(screen.getByText('This list is empty')).toBeInTheDocument();
    expect(screen.queryByRole('grid')).not.toBeInTheDocument();
    expect(screen.getByText('0 of 100 symbols')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Add symbols' }));
    const popover = within(screen.getByRole('dialog', { name: 'Add to Fresh' }));
    await user.click(popover.getByRole('button', { name: 'Pick GLD' }));
    expect(activeList().symbols).toEqual(['GLD']);
    expect(screen.queryByText('This list is empty')).not.toBeInTheDocument();
    expect(rowSymbols()).toEqual(['GLD']);
  });

  it('returns to the empty state and keeps focus in the panel when the last row is removed', async () => {
    const user = userEvent.setup();
    const created = useWatchlistStore.getState().createList('Solo');
    if (!created.ok) throw new Error(created.error);
    useWatchlistStore.getState().addSymbol(created.id, 'GLD');
    renderPanel();
    act(() => rowOf('GLD').focus());
    await user.keyboard('{Delete}');
    expect(screen.getByText('This list is empty')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Add symbol' })).toHaveFocus();
  });
});
