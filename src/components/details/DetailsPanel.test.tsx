import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { resetChartStore, resetUiStore, resetWatchlistStore, useChartStore, useUiStore, useWatchlistStore } from '../../store';
import { QUOTE_TICK_MS, resetQuoteService } from '../../store/quotes';
import { fakeMarket } from '../../store/testing/fakeData';
import type { SymbolStats } from '../../types';
import { DetailsPanel } from './DetailsPanel';

const statsMock = vi.hoisted(() => ({ getStats: vi.fn() }));

// Quotes and instruments come from the store's fake market; the session clock is the real one.
vi.mock('../../data', async () => {
  const actual = await vi.importActual<typeof import('../../data')>('../../data');
  const { fakeDataModule } = await import('../../store/testing/fakeData');
  return {
    ...fakeDataModule,
    isMarketOpen: actual.isMarketOpen,
    nextSessionChange: actual.nextSessionChange,
    // Like the real loader, the answer arrives a little later, never during render.
    fetchStats: (symbol: string) =>
      new Promise<SymbolStats>((resolve, reject) => {
        setTimeout(() => {
          try {
            resolve(statsMock.getStats(symbol) as SymbolStats);
          } catch (error) {
            reject(error);
          }
        }, 5);
      }),
  };
});

/** Thursday, 3h 10m before the US close (16:00 New York, 21:00 UTC in winter). */
const THURSDAY_OPEN = Date.UTC(2026, 11, 10, 17, 50, 0);
/** Thursday, 14h 20m before the US open (09:30 New York, 14:30 UTC in winter). */
const THURSDAY_NIGHT = Date.UTC(2026, 11, 10, 0, 10, 0);
/** Saturday noon: fx reopens Sunday 22:00 UTC, 1d 10h later. */
const SATURDAY = Date.UTC(2026, 11, 12, 12, 0, 0);

function stats(symbol: string, overrides: Partial<SymbolStats> = {}): SymbolStats {
  return {
    symbol,
    week52High: 260,
    week52Low: 150,
    avgVolume: 53_050_000,
    marketCap: 3_430_000_000_000,
    perf: { w1: 1.54, m1: -5.36, m3: -0.05, ytd: 123.456, y1: null },
    volatility30d: 22.44,
    ...overrides,
  };
}

function chart(symbol: string): void {
  act(() => {
    useChartStore.getState().setSymbol(symbol);
  });
}

/** Lets the pending statistics request answer. */
async function settleStats(): Promise<void> {
  await act(async () => {
    await vi.advanceTimersByTimeAsync(10);
  });
}

function renderPanel(onTrade = vi.fn()) {
  const view = render(<DetailsPanel onTrade={onTrade} />);
  return { ...view, onTrade };
}

const term = (label: string): HTMLElement => {
  const dt = screen.getAllByRole('term').find((element) => element.textContent === label);
  const dd = dt?.nextElementSibling;
  if (!(dd instanceof HTMLElement)) throw new Error(`no value for ${label}`);
  return dd;
};

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(THURSDAY_OPEN);
  fakeMarket.reset();
  resetQuoteService();
  resetWatchlistStore();
  resetChartStore();
  resetUiStore();
  statsMock.getStats.mockReset();
  statsMock.getStats.mockImplementation((symbol: string) => stats(symbol));
});

afterEach(() => {
  cleanup();
  resetQuoteService();
  vi.useRealTimers();
});

describe('DetailsPanel for a stock', () => {
  beforeEach(() => {
    fakeMarket.setQuote('AAPL', { price: 231.4, bid: 231.39, ask: 231.41, dayVolume: 41_280_000 });
  });

  it('shows identity, price, change, session status and the data-source badge', async () => {
    renderPanel();
    expect(screen.getByRole('region', { name: 'Symbol details' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { level: 2, name: 'AAPL' })).toBeInTheDocument();
    expect(screen.getByText('Apple Inc.')).toBeInTheDocument();
    expect(screen.getByText('Stock')).toBeInTheDocument();
    expect(screen.getByText('NASDAQ')).toBeInTheDocument();

    const price = screen.getByText('231.40', { selector: '.k-details__price' });
    expect(price).toHaveClass('num');
    expect(screen.getByText('+31.40')).toBeInTheDocument();
    expect(screen.getByText('(+15.70%)')).toBeInTheDocument();
    expect(screen.getByText('vs previous close')).toBeInTheDocument();
    expect(screen.getByText('Market open')).toBeInTheDocument();
    expect(screen.getByText('closes in 3h 10m')).toBeInTheDocument();
    expect(screen.getByText('Yahoo Finance · 15 s refresh')).toBeInTheDocument();
  });

  it('shows no bid, ask or spread: the data source has no order book', async () => {
    renderPanel();
    const terms = screen.getAllByRole('term').map((element) => element.textContent);
    expect(terms).not.toContain('Bid');
    expect(terms).not.toContain('Ask');
    expect(terms).not.toContain('Spread');
  });

  it('loads the slow statistics after rendering and shows skeletons meanwhile', async () => {
    renderPanel();
    // The quote-based figures are there at once.
    expect(screen.getByRole('img', { name: 'Day range 200.00 to 231.40, current 231.40' })).toBeInTheDocument();
    expect(term('Open')).toHaveTextContent('200.00');
    expect(term('Previous close')).toHaveTextContent('200.00');
    expect(term('Day volume')).toHaveTextContent('41.28M');
    // The slow ones are not: they are still being loaded.
    expect(statsMock.getStats).not.toHaveBeenCalled();
    expect(screen.getByText('Loading statistics')).toBeInTheDocument();
    expect(term('Average volume').querySelector('.k-skeleton')).not.toBeNull();
    expect(screen.queryByRole('img', { name: /52-week range/ })).not.toBeInTheDocument();

    await settleStats();
    expect(statsMock.getStats).toHaveBeenCalledExactlyOnceWith('AAPL');
    expect(screen.queryByText('Loading statistics')).not.toBeInTheDocument();
    expect(screen.getByRole('img', { name: '52-week range 150.00 to 260.00, current 231.40' })).toBeInTheDocument();
    expect(term('Average volume')).toHaveTextContent('53.05M 30 sessions');
    expect(term('Market cap')).toHaveTextContent('3.43T USD');
    expect(term('30-day volatility')).toHaveTextContent('22.4% annualised');
  });

  it('shows performance with direction as text and an em dash for missing windows', async () => {
    renderPanel();
    await settleStats();
    const performance = within(screen.getByRole('region', { name: 'Performance' }));
    const value = (label: string): HTMLElement => {
      const dd = performance.getByText(label).closest('dt')?.nextElementSibling;
      if (!(dd instanceof HTMLElement)) throw new Error(`no value for ${label}`);
      return dd;
    };
    expect(value('1 week')).toHaveTextContent('▲+1.54%');
    expect(value('1 month')).toHaveTextContent('▼−5.36%');
    expect(value('3 months')).toHaveTextContent('▼−0.05%');
    expect(value('Year to date')).toHaveTextContent('▲+123.5%');
    expect(value('1 year')).toHaveTextContent('—Not available');
  });

  it('describes the instrument', async () => {
    renderPanel();
    const about = within(screen.getByRole('region', { name: 'About this instrument' }));
    expect(about.getByText('Technology')).toBeInTheDocument();
    expect(about.getByText('USD')).toBeInTheDocument();
    expect(about.getByText('0.01')).toBeInTheDocument();
    expect(about.getByText('Regular hours')).toBeInTheDocument();
    expect(about.getByText('Mon–Fri 09:30–16:00 New York time')).toBeInTheDocument();
    expect(about.getByText(/your time \(UTC/)).toBeInTheDocument();
  });

  it('follows quote ticks and refreshes the countdown and statistics every minute', async () => {
    renderPanel();
    await settleStats();
    fakeMarket.setQuote('AAPL', { price: 232, bid: 231.99, ask: 232.01 });
    act(() => {
      vi.advanceTimersByTime(QUOTE_TICK_MS);
    });
    expect(screen.getByText('232.00', { selector: '.k-details__price' })).toBeInTheDocument();
    expect(screen.getByRole('img', { name: 'Day range 200.00 to 232.00, current 232.00' })).toBeInTheDocument();
    expect(statsMock.getStats).toHaveBeenCalledTimes(1);

    statsMock.getStats.mockImplementation((symbol: string) => stats(symbol, { avgVolume: 60_000_000 }));
    await act(async () => {
      await vi.advanceTimersByTimeAsync(60_000);
    });
    expect(screen.getByText('closes in 3h 8m')).toBeInTheDocument();
    expect(statsMock.getStats).toHaveBeenCalledTimes(2);
    expect(term('Average volume')).toHaveTextContent('60.00M');
  });

  it('says when the market is closed and when it opens', async () => {
    vi.setSystemTime(THURSDAY_NIGHT);
    fakeMarket.setQuote('AAPL', { marketOpen: false });
    renderPanel();
    expect(screen.getByText('Market closed')).toBeInTheDocument();
    expect(screen.getByText('opens in 14h 20m')).toBeInTheDocument();
  });

  it('offers a retry when the statistics cannot be loaded', async () => {
    statsMock.getStats.mockImplementation(() => {
      throw new Error('boom');
    });
    renderPanel();
    await settleStats();
    expect(screen.getByRole('alert')).toHaveTextContent('Some statistics could not be loaded from the data source.');
    expect(term('Average volume')).toHaveTextContent('—');
    // Quote-based figures are unaffected.
    expect(term('Open')).toHaveTextContent('200.00');

    statsMock.getStats.mockImplementation((symbol: string) => stats(symbol));
    fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
    await settleStats();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    expect(term('Average volume')).toHaveTextContent('53.05M');
  });
});

describe('DetailsPanel for other asset classes', () => {
  it('formats a currency pair with five decimals and explains the missing market cap', async () => {
    vi.setSystemTime(SATURDAY);
    statsMock.getStats.mockImplementation((symbol: string) => stats(symbol, { marketCap: null, week52High: 1.12, week52Low: 1.02 }));
    fakeMarket.setQuote('EURUSD', { price: 1.08512, bid: 1.08508, ask: 1.08516, marketOpen: false });
    chart('EURUSD');
    renderPanel();
    await settleStats();

    expect(screen.getByRole('heading', { level: 2, name: 'EURUSD' })).toBeInTheDocument();
    expect(screen.getByText('Forex')).toBeInTheDocument();
    expect(screen.getByText('1.08512', { selector: '.k-details__price' })).toBeInTheDocument();
    expect(screen.getByText('+0.00012')).toBeInTheDocument();
    expect(screen.getByRole('img', { name: '52-week range 1.02000 to 1.12000, current 1.08512' })).toBeInTheDocument();
    expect(within(screen.getByRole('region', { name: 'About this instrument' })).getByText('0.00001')).toBeInTheDocument();
    expect(screen.getByText('Sun 17:00 – Fri 17:00 New York time')).toBeInTheDocument();

    expect(screen.getByText('Market closed')).toBeInTheDocument();
    expect(screen.getByText('opens in 1d 10h')).toBeInTheDocument();

    const why = within(term('Market cap')).getByRole('button', { name: 'Not applicable. Market capitalisation does not apply to currency pairs.' });
    fireEvent.click(why);
    expect(screen.getByRole('dialog', { name: 'Why there is no value' })).toHaveTextContent('Market capitalisation does not apply to currency pairs.');

    // A currency pair can be paper-traded.
    expect(screen.getByRole('button', { name: 'Paper buy EURUSD, last price 1.08512' })).toBeEnabled();
  });

  it('shows an index as view-only: trade buttons disabled with a visible reason', async () => {
    statsMock.getStats.mockImplementation((symbol: string) => stats(symbol, { marketCap: null }));
    chart('SPX');
    const { onTrade } = renderPanel();
    await settleStats();

    expect(screen.getByText('Index')).toBeInTheDocument();
    expect(screen.getByText('5,500.00', { selector: '.k-details__price' })).toBeInTheDocument();
    const buy = screen.getByRole('button', { name: /^Paper buy SPX/ });
    const sell = screen.getByRole('button', { name: /^Paper sell SPX/ });
    expect(buy).toBeDisabled();
    expect(sell).toBeDisabled();
    expect(screen.getByText('Indices are view-only: they can be charted but not paper-traded.')).toBeVisible();
    expect(buy).toHaveAccessibleDescription('Indices are view-only: they can be charted but not paper-traded.');

    fireEvent.click(buy);
    expect(onTrade).not.toHaveBeenCalled();
    expect(useUiStore.getState().orderTicketPrefill).toBeNull();
    expect(within(term('Market cap')).getByRole('button', { name: /does not apply to an index/ })).toBeInTheDocument();
  });

  it('says that crypto trades around the clock', async () => {
    vi.setSystemTime(SATURDAY);
    chart('BTCUSDT');
    renderPanel();
    expect(screen.getByText('65,000.00', { selector: '.k-details__price' })).toBeInTheDocument();
    expect(screen.getByText('Market open')).toBeInTheDocument();
    expect(screen.getByText('Trades around the clock')).toBeInTheDocument();
    expect(screen.getByText('Every day, around the clock')).toBeInTheDocument();
  });

  it('starts over with skeletons when the charted symbol changes', async () => {
    renderPanel();
    await settleStats();
    expect(term('Market cap')).toHaveTextContent('3.43T USD');
    chart('MSFT');
    expect(screen.getByRole('heading', { level: 2, name: 'MSFT' })).toBeInTheDocument();
    expect(screen.getByText('400.00', { selector: '.k-details__price' })).toBeInTheDocument();
    expect(screen.getByText('Loading statistics')).toBeInTheDocument();
    await settleStats();
    expect(statsMock.getStats).toHaveBeenLastCalledWith('MSFT');
    expect(screen.queryByText('Loading statistics')).not.toBeInTheDocument();
  });

  it('handles an unknown symbol with an empty state', async () => {
    act(() => useChartStore.setState({ symbol: 'ZZZZ' }));
    renderPanel();
    expect(screen.getByText('No details for this symbol')).toBeInTheDocument();
    expect(screen.getByText('“ZZZZ” is not in the symbol list.')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Search symbols' }));
    expect(useUiStore.getState().symbolSearchOpen).toBe(true);
  });
});

describe('DetailsPanel actions', () => {
  const favourites = () => useWatchlistStore.getState().lists[0];

  it('toggles membership of the active watchlist with the star', async () => {
    renderPanel();
    expect(favourites().symbols).toContain('AAPL');
    const remove = screen.getByRole('button', { name: 'Remove from Favourites' });
    expect(remove).toHaveAttribute('aria-pressed', 'true');

    fireEvent.click(remove);
    expect(favourites().symbols).not.toContain('AAPL');
    const add = screen.getByRole('button', { name: 'Add to Favourites' });
    expect(add).toHaveAttribute('aria-pressed', 'false');

    fireEvent.click(add);
    expect(favourites().symbols).toContain('AAPL');
    expect(screen.getByRole('button', { name: 'Remove from Favourites' })).toHaveAttribute('aria-pressed', 'true');
  });

  it('names the star after the active list', async () => {
    const crypto = useWatchlistStore.getState().lists.find((entry) => entry.name === 'Crypto');
    act(() => useWatchlistStore.getState().setActiveList(crypto?.id ?? ''));
    renderPanel();
    expect(screen.getByRole('button', { name: 'Add to Crypto' })).toHaveAttribute('aria-pressed', 'false');
  });

  it('prefills the paper order ticket from Buy and Sell and reports the trade', async () => {
    fakeMarket.setQuote('AAPL', { price: 231.4, bid: 231.39, ask: 231.41 });
    const { onTrade } = renderPanel();
    expect(screen.getByText(/Opens the paper order ticket/)).toBeInTheDocument();

    const buy = screen.getByRole('button', { name: 'Paper buy AAPL, last price 231.40' });
    expect(buy).toHaveTextContent('Buy231.40');
    fireEvent.click(buy);
    expect(useUiStore.getState().orderTicketPrefill).toEqual({ symbol: 'AAPL', side: 'buy' });
    expect(onTrade).toHaveBeenCalledTimes(1);

    const sell = screen.getByRole('button', { name: 'Paper sell AAPL, last price 231.40' });
    expect(sell).toHaveTextContent('Sell231.40');
    fireEvent.click(sell);
    expect(useUiStore.getState().orderTicketPrefill).toEqual({ symbol: 'AAPL', side: 'sell' });
    expect(onTrade).toHaveBeenCalledTimes(2);
  });
});
