import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { listSymbols } from '../../data';
import { installFakeSources, loadFakeQuotes } from '../../data/testing';
import type { FakeSources } from '../../data/testing';
import type { SymbolInfo } from '../../types';
import { MAX_ROWS, SymbolPicker } from './SymbolPicker';
import type { SymbolPickerProps } from './SymbolPicker';
import { resetQuoteService } from '../../store/quotes';
import { resetApp } from './testing/resetApp';

const TOTAL = listSymbols().length;
/** The list shows at most MAX_ROWS symbols; the universe holds far more. */
const SHOWN = Math.min(TOTAL, MAX_ROWS);

function setup(props: Partial<SymbolPickerProps> = {}) {
  const onSelect = vi.fn<(symbol: SymbolInfo) => void>();
  const user = userEvent.setup();
  render(<SymbolPicker onSelect={onSelect} autoFocus {...props} />);
  const input = screen.getByRole('combobox', { name: props.label ?? 'Search symbols' });
  return { onSelect, user, input };
}

const options = (): HTMLElement[] => screen.queryAllByRole('option');
const tickers = (): string[] => options().map((option) => option.querySelector('.k-symbol-picker__ticker')?.textContent ?? '');
const activeTicker = (input: HTMLElement): string | undefined => {
  const id = input.getAttribute('aria-activedescendant');
  return id ? document.getElementById(id)?.querySelector('.k-symbol-picker__ticker')?.textContent ?? undefined : undefined;
};

let source: FakeSources;

beforeEach(async () => {
  resetApp();
  resetQuoteService();
  source = installFakeSources();
  await loadFakeQuotes();
});

afterEach(() => {
  source.uninstall();
});

describe('SymbolPicker', () => {
  it('lists the universe, capped, as a combobox over a listbox, with the first row active', () => {
    const { input } = setup();
    expect(input).toHaveFocus();
    const listbox = screen.getByRole('listbox', { name: 'Symbols' });
    expect(input).toHaveAttribute('aria-controls', listbox.id);
    expect(input).toHaveAttribute('aria-expanded', 'true');
    // Every US-listed stock and ETF is in the universe: far more than a list should render.
    expect(TOTAL).toBeGreaterThan(10_000);
    expect(options()).toHaveLength(SHOWN);
    expect(activeTicker(input)).toBe('AAPL');
    expect(options()[0]).toHaveAttribute('aria-selected', 'true');
    expect(options()[1]).toHaveAttribute('aria-selected', 'false');
  });

  it('shows ticker, name, kind, exchange and the source logo, and names the data sources', () => {
    setup();
    const first = options()[0];
    expect(first).toHaveTextContent('AAPL');
    expect(first).toHaveTextContent('Apple Inc.');
    expect(first).toHaveTextContent('Stock');
    expect(first.querySelector('.k-symbol-picker__exchange')).toHaveTextContent('NASDAQ');
    expect(within(first).getByRole('img', { name: 'Yahoo Finance' })).toBeInTheDocument();
    // The round icon is decoration: its letter is not part of the option's name.
    expect(first.querySelector('.k-symbol-picker__avatar')).toHaveAttribute('aria-hidden', 'true');
    // Every asset class is listed, so every data source is named.
    expect(screen.getByText('Yahoo Finance (15 s refresh), Yahoo Finance (delayed), Binance Spot (3 s refresh), Binance (3 s refresh)')).toBeInTheDocument();
    expect(screen.getByRole('status')).toHaveTextContent(`Showing ${MAX_ROWS} of ${TOTAL.toLocaleString('en-US')} symbols, type to narrow`);
  });

  it('filters by ticker and by name, ranks the exact ticker first and highlights the match', async () => {
    const { user, input } = setup();
    await user.type(input, 'v');
    expect(tickers()[0]).toBe('V');
    expect(options()[0].querySelector('mark')).toHaveTextContent('V');

    await user.clear(input);
    await user.type(input, 'micro');
    // The hand-picked names first, then every other listing named "Micro…" (Micron, Microchip, …).
    expect(tickers().slice(0, 2)).toEqual(['MSFT', 'AMD']);
    expect(tickers()).toContain('MU');
    expect(options()[0].querySelector('.k-symbol-picker__name mark')).toHaveTextContent('Micro');
    expect(screen.getByRole('status')).toHaveTextContent(`${options().length} symbols`);
  });

  it('ignores separators in the query', async () => {
    const { user, input } = setup();
    await user.type(input, 'eur/usd');
    // The currency pair first; Binance's euro token against USDT starts the same way.
    expect(tickers()).toEqual(['EURUSD', 'EURUSDT']);
  });

  it('narrows the list with the asset-class chips, by pointer and by keyboard', async () => {
    const { user } = setup();
    const group = screen.getByRole('radiogroup', { name: 'Asset class' });
    const chips = within(group).getAllByRole('radio');
    expect(chips.map((chip) => chip.textContent)).toEqual(['All', 'Stocks', 'ETFs', 'Forex', 'Crypto', 'Perps', 'Indices']);
    expect(chips[0]).toBeChecked();

    await user.click(within(group).getByRole('radio', { name: 'Crypto' }));
    expect(within(group).getByRole('radio', { name: 'Crypto' })).toBeChecked();
    // Eight coins from Yahoo Finance, then every spot pair Binance trades against USDT (over 400, capped).
    expect(options()).toHaveLength(MAX_ROWS);
    options().forEach((option) => expect(option).toHaveTextContent(/crypto/i));
    expect(options()[8]).toHaveTextContent('Spot crypto');
    expect(tickers().slice(0, 9)).toEqual(['BTCUSD', 'ETHUSD', 'SOLUSD', 'XRPUSD', 'ADAUSD', 'DOGEUSD', 'LINKUSD', 'LTCUSD', expect.stringMatching(/USDT$/)]);
    expect(screen.getByText('Yahoo Finance (15 s refresh), Binance Spot (3 s refresh)')).toBeInTheDocument();

    // Roving focus: one Tab stop, arrows move and select.
    expect(within(group).getByRole('radio', { name: 'Crypto' })).toHaveFocus();
    await user.keyboard('{ArrowRight}');
    expect(within(group).getByRole('radio', { name: 'Perps' })).toBeChecked();
    // Every USDT perpetual Binance lists (over 400, capped); the most traded come first.
    expect(options()).toHaveLength(MAX_ROWS);
    options().forEach((option) => expect(option).toHaveTextContent('Perp'));
    expect(tickers()[0]).toBe('BTC-PERP');
    expect(options()[0].querySelector('.k-symbol-picker__exchange')).toHaveTextContent('BINANCE');
    // Perpetuals come from Binance, and the footer says so.
    expect(screen.getByText('Binance · 3 s refresh')).toBeInTheDocument();
    expect(screen.queryByText(/Yahoo Finance/)).not.toBeInTheDocument();
    await user.keyboard('{ArrowRight}');
    expect(within(group).getByRole('radio', { name: 'Indices' })).toBeChecked();
    expect(within(group).getByRole('radio', { name: 'Indices' })).toHaveFocus();
    expect(options()).toHaveLength(6);
    await user.keyboard('{ArrowRight}');
    expect(within(group).getByRole('radio', { name: 'All' })).toBeChecked();
    await user.keyboard('{End}{ArrowLeft}');
    expect(within(group).getByRole('radio', { name: 'Perps' })).toBeChecked();
    expect(within(group).getAllByRole('radio').filter((chip) => chip.tabIndex === 0)).toHaveLength(1);
  });

  it('moves the active row with the arrow keys, Home / End and PageUp / PageDown', async () => {
    const { user, input } = setup();
    const all = tickers();
    await user.keyboard('{ArrowDown}');
    expect(activeTicker(input)).toBe(all[1]);
    await user.keyboard('{ArrowDown}{ArrowUp}{ArrowUp}');
    expect(activeTicker(input)).toBe(all[0]);
    await user.keyboard('{ArrowUp}');
    expect(activeTicker(input)).toBe(all[SHOWN - 1]);
    await user.keyboard('{ArrowDown}');
    expect(activeTicker(input)).toBe(all[0]);
    await user.keyboard('{PageDown}');
    expect(activeTicker(input)).toBe(all[8]);
    await user.keyboard('{PageDown}{PageUp}{PageUp}{PageUp}');
    expect(activeTicker(input)).toBe(all[0]);
    await user.keyboard('{End}');
    expect(activeTicker(input)).toBe(all[SHOWN - 1]);
    await user.keyboard('{PageDown}');
    expect(activeTicker(input)).toBe(all[SHOWN - 1]);
    await user.keyboard('{Home}');
    expect(activeTicker(input)).toBe(all[0]);
    // Focus never leaves the text field.
    expect(input).toHaveFocus();
  });

  it('selects the active row with Enter and any row with a click', async () => {
    const { user, input, onSelect } = setup();
    await user.type(input, 'tesla');
    await user.keyboard('{Enter}');
    expect(onSelect).toHaveBeenCalledTimes(1);
    expect(onSelect.mock.calls[0][0]).toMatchObject({ symbol: 'TSLA', name: 'Tesla, Inc.' });

    await user.clear(input);
    await user.keyboard('{ArrowDown}{ArrowDown}{Enter}');
    expect(onSelect.mock.calls[1][0].symbol).toBe(tickers()[2]);

    await user.click(options()[4]);
    expect(onSelect.mock.calls[2][0].symbol).toBe(tickers()[4]);
  });

  it('resets the active row to the best match when the query changes', async () => {
    const { user, input } = setup();
    await user.keyboard('{ArrowDown}{ArrowDown}{ArrowDown}');
    await user.type(input, 'bitcoin');
    expect(activeTicker(input)).toBe('BTCUSD');
  });

  it('explains an empty result and offers to clear the filter or the search', async () => {
    const { user, input, onSelect } = setup();
    await user.type(input, 'zzzz');
    expect(options()).toHaveLength(0);
    expect(input).toHaveAttribute('aria-expanded', 'false');
    expect(input).not.toHaveAttribute('aria-activedescendant');
    expect(screen.getByText('No symbols match “zzzz”')).toBeInTheDocument();
    expect(screen.getByRole('status')).toHaveTextContent('No matching symbols');
    await user.keyboard('{Enter}');
    expect(onSelect).not.toHaveBeenCalled();

    await user.click(screen.getByRole('button', { name: 'Clear search' }));
    expect(options()).toHaveLength(SHOWN);

    await user.click(screen.getByRole('radio', { name: 'Forex' }));
    await user.type(input, 'apple');
    expect(options()).toHaveLength(0);
    expect(screen.getByText(/Only forex are being searched/)).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Clear filter' }));
    expect(screen.getByRole('radio', { name: 'All' })).toBeChecked();
    expect(tickers()[0]).toBe('AAPL');
  });

  it('lists recent tickers first while the query is empty', async () => {
    const { user, input } = setup({ recent: ['MSFT', 'btcusd', 'NOPE', 'MSFT'] });
    const recent = screen.getByRole('group', { name: 'Recent' });
    expect(within(recent).getAllByRole('option').map((option) => option.querySelector('.k-symbol-picker__ticker')?.textContent)).toEqual(['MSFT', 'BTCUSD']);
    expect(screen.getByRole('group', { name: 'All symbols' })).toBeInTheDocument();
    // No duplicates: recent symbols are not repeated in the full list (which is capped as usual).
    expect(options()).toHaveLength(2 + SHOWN);
    expect(new Set(tickers()).size).toBe(tickers().length);
    expect(activeTicker(input)).toBe('MSFT');

    await user.type(input, 'a');
    expect(screen.queryByRole('group', { name: 'Recent' })).not.toBeInTheDocument();
  });

  it('renders the action slot per row without letting it take Enter or the row click', async () => {
    const onAction = vi.fn<(symbol: string) => void>();
    const { user, input, onSelect } = setup({
      renderAction: (symbol) => (
        <button type="button" onClick={() => onAction(symbol.symbol)}>
          Add {symbol.symbol}
        </button>
      ),
    });
    expect(screen.getAllByRole('button', { name: /^Add / })).toHaveLength(SHOWN);

    // Enter in the search field selects the row, not the action.
    await user.keyboard('{Enter}');
    expect(onSelect).toHaveBeenCalledTimes(1);
    expect(onAction).not.toHaveBeenCalled();

    // The action is a real control: pointer…
    await user.click(screen.getByRole('button', { name: 'Add MSFT' }));
    expect(onAction).toHaveBeenLastCalledWith('MSFT');
    expect(onSelect).toHaveBeenCalledTimes(1);

    // …and keyboard: Tab from the field passes the chips (one stop) and reaches the first action.
    input.focus();
    await user.tab();
    expect(screen.getByRole('radio', { name: 'All' })).toHaveFocus();
    await user.tab();
    expect(screen.getByRole('button', { name: 'Add AAPL' })).toHaveFocus();
    await user.keyboard('{Enter}');
    expect(onAction).toHaveBeenLastCalledWith('AAPL');
    expect(onSelect).toHaveBeenCalledTimes(1);
  });

  it('finds shares on exchanges outside the US under their own heading, and keeps the one chosen', async () => {
    const { user, input, onSelect } = setup();
    await user.type(input, 'asml');
    const abroad = await screen.findByRole('group', { name: 'Other exchanges · delayed' });
    const rows = within(abroad).getAllByRole('option');
    // Amsterdam is listed, with its venue; the US listing (already in the list), Frankfurt (not an
    // exchange the app lists) and the US over-the-counter line are not.
    expect(rows.map((row) => row.querySelector('.k-symbol-picker__ticker')?.textContent)).toEqual(['ASML.AS']);
    expect(rows[0]).toHaveTextContent('ASML Holding N.V.');
    expect(rows[0].querySelector('.k-symbol-picker__exchange')).toHaveTextContent('AMSTERDAM');
    expect(tickers()[0]).toBe('ASML');
    expect(screen.getByRole('status')).toHaveTextContent(`${options().length} symbols`);
    expect(screen.getByText(/Yahoo Finance \(delayed\)/)).toBeInTheDocument();

    await user.click(rows[0]);
    expect(onSelect).toHaveBeenLastCalledWith(expect.objectContaining({ symbol: 'ASML.AS', exchange: 'AMSTERDAM', session: 'ams', tradable: false }));
    // Kept in this browser, so saved lists still know it after a reload.
    await vi.waitFor(() => expect(localStorage.getItem('kestrel:instruments')).toContain('ASML.AS'));
  });

  it('keeps listings found abroad under their heading while the next search is on its way', async () => {
    const { user, input } = setup();
    await user.type(input, 'shel');
    await screen.findByRole('group', { name: 'Other exchanges · delayed' });
    // The next keystroke asks Yahoo Finance again, after a pause: meanwhile the heading stays,
    // with the listing found before (it still matches), and the main list never takes it.
    await user.type(input, 'l');
    const abroad = screen.getByRole('group', { name: 'Other exchanges · delayed' });
    expect(within(abroad).getAllByRole('option').map((row) => row.querySelector('.k-symbol-picker__ticker')?.textContent)).toEqual(['SHEL.L']);
    expect(screen.getByRole('status')).toHaveTextContent('searching other exchanges');
    const own = options().filter((option) => !abroad.contains(option));
    expect(own.map((option) => option.querySelector('.k-symbol-picker__ticker')?.textContent)).not.toContain('SHEL.L');
    // A listing found before that no longer matches is not listed at all.
    await user.type(input, 'x');
    expect(screen.queryByRole('group', { name: 'Other exchanges · delayed' })).not.toBeInTheDocument();
  });

  it('does not search abroad for asset classes that only exist here', async () => {
    const { user, input } = setup();
    await user.click(screen.getByRole('radio', { name: 'Forex' }));
    await user.type(input, 'sap');
    await new Promise((resolve) => setTimeout(resolve, 400));
    expect(screen.queryByRole('group', { name: 'Other exchanges · delayed' })).not.toBeInTheDocument();
    expect(source.requests.some((path) => path.startsWith('/v1/finance/search'))).toBe(false);
  });

  it('starts with the given query and caps the list height when asked', () => {
    const { input } = setup({ initialQuery: 'N', maxListHeight: 240, label: 'Add symbol', placeholder: 'Find a symbol' });
    expect(input).toHaveValue('N');
    expect(input).toHaveAttribute('placeholder', 'Find a symbol');
    expect(tickers()[0]).toBe('NVDA');
    expect(screen.getByRole('listbox')).toHaveStyle({ maxBlockSize: '240px' });
    expect(screen.getByRole('search', { name: 'Add symbol' })).toBeInTheDocument();
  });
});
