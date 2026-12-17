import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { resetChartStore, resetUiStore, resetWatchlistStore, useChartStore, useUiStore, useWatchlistStore } from '../../store';
import { QUOTE_TICK_MS, resetQuoteService } from '../../store/quotes';
import { fakeMarket } from '../../store/testing/fakeData';
import type { SymbolStats } from '../../types';
import { DetailsPanel } from './DetailsPanel';

const statsMock = vi.hoisted(() => ({ getStats: vi.fn() }));

// Quotes and instruments come from the store's fake market.
vi.mock('../../data', async () => {
  const { fakeDataModule } = await import('../../store/testing/fakeData');
  return {
    ...fakeDataModule,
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

/** Thursday 10 December 2026, 17:50 UTC. */
const NOW = Date.UTC(2026, 11, 10, 17, 50, 0);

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
  vi.setSystemTime(NOW);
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

describe('DetailsPanel for a spot pair', () => {
  beforeEach(() => {
    fakeMarket.setQuote('BTCUSDT', { price: 231.4, bid: 231.39, ask: 231.41, dayVolume: 41_280_000 });
  });

  it('shows identity, price, change and the data-source badge', async () => {
    renderPanel();
    expect(screen.getByRole('region', { name: 'Symbol details' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { level: 2, name: 'BTCUSDT' })).toBeInTheDocument();
    expect(screen.getByText('Bitcoin / TetherUS')).toBeInTheDocument();
    expect(screen.getByText('BINANCE')).toBeInTheDocument();

    const price = screen.getByText('231.40', { selector: '.k-details__price' });
    expect(price).toHaveClass('num');
    expect(screen.getByText('+31.40')).toBeInTheDocument();
    expect(screen.getByText('(+15.70%)')).toBeInTheDocument();
    expect(screen.getByText('vs previous close')).toBeInTheDocument();
    expect(screen.getByText('Binance Spot · 3 s refresh')).toBeInTheDocument();
    // The markets never close, so no open or closed state is shown.
    expect(screen.queryByText(/market (open|closed)/i)).not.toBeInTheDocument();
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
    expect(statsMock.getStats).toHaveBeenCalledExactlyOnceWith('BTCUSDT');
    expect(screen.queryByText('Loading statistics')).not.toBeInTheDocument();
    expect(screen.getByRole('img', { name: '52-week range 150.00 to 260.00, current 231.40' })).toBeInTheDocument();
    expect(term('Average volume')).toHaveTextContent('53.05M 30 sessions');
    expect(term('Market cap')).toHaveTextContent('3.43T USDT');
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
    expect(about.getByText('Spot pair')).toBeInTheDocument();
    expect(about.getByText('USDT')).toBeInTheDocument();
    expect(about.getByText('0.01')).toBeInTheDocument();
    expect(about.getByText('Trading hours')).toBeInTheDocument();
    expect(about.getByText('Every day, around the clock')).toBeInTheDocument();
  });

  it('follows quote ticks and refreshes the statistics every minute', async () => {
    renderPanel();
    await settleStats();
    fakeMarket.setQuote('BTCUSDT', { price: 232, bid: 231.99, ask: 232.01 });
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
    expect(statsMock.getStats).toHaveBeenCalledTimes(2);
    expect(term('Average volume')).toHaveTextContent('60.00M');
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

describe('DetailsPanel for other instruments', () => {
  it('formats a cheap pair with five decimals', async () => {
    statsMock.getStats.mockImplementation((symbol: string) => stats(symbol, { marketCap: null, week52High: 1.12, week52Low: 1.02 }));
    fakeMarket.setQuote('DOGEUSDT', { price: 1.08512, bid: 1.08508, ask: 1.08516 });
    chart('DOGEUSDT');
    renderPanel();
    await settleStats();

    expect(screen.getByRole('heading', { level: 2, name: 'DOGEUSDT' })).toBeInTheDocument();
    expect(screen.getByText('1.08512', { selector: '.k-details__price' })).toBeInTheDocument();
    expect(screen.getByText('+0.00012')).toBeInTheDocument();
    expect(screen.getByRole('img', { name: '52-week range 1.02000 to 1.12000, current 1.08512' })).toBeInTheDocument();
    expect(within(screen.getByRole('region', { name: 'About this instrument' })).getByText('0.00001')).toBeInTheDocument();

    const why = within(term('Market cap')).getByRole('button', { name: /^Not applicable|^Not provided|^Not available/ });
    fireEvent.click(why);
    expect(screen.getByRole('dialog', { name: 'Why there is no value' })).toBeInTheDocument();

    expect(screen.getByRole('button', { name: 'Paper buy DOGEUSDT, last price 1.08512' })).toBeEnabled();
  });

  it('starts over with skeletons when the charted symbol changes', async () => {
    renderPanel();
    await settleStats();
    expect(term('Market cap')).toHaveTextContent('3.43T USD');
    chart('ETHUSDT');
    expect(screen.getByRole('heading', { level: 2, name: 'ETHUSDT' })).toBeInTheDocument();
    expect(screen.getByText('400.00', { selector: '.k-details__price' })).toBeInTheDocument();
    expect(screen.getByText('Loading statistics')).toBeInTheDocument();
    await settleStats();
    expect(statsMock.getStats).toHaveBeenLastCalledWith('ETHUSDT');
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
    expect(favourites().symbols).toContain('BTCUSDT');
    const remove = screen.getByRole('button', { name: 'Remove from Favourites' });
    expect(remove).toHaveAttribute('aria-pressed', 'true');

    fireEvent.click(remove);
    expect(favourites().symbols).not.toContain('BTCUSDT');
    const add = screen.getByRole('button', { name: 'Add to Favourites' });
    expect(add).toHaveAttribute('aria-pressed', 'false');

    fireEvent.click(add);
    expect(favourites().symbols).toContain('BTCUSDT');
    expect(screen.getByRole('button', { name: 'Remove from Favourites' })).toHaveAttribute('aria-pressed', 'true');
  });

  it('names the star after the active list', async () => {
    const crypto = useWatchlistStore.getState().lists.find((entry) => entry.name === 'Crypto');
    act(() => useWatchlistStore.getState().setActiveList(crypto?.id ?? ''));
    chart('BTC-PERP');
    renderPanel();
    expect(screen.getByRole('button', { name: 'Add to Crypto' })).toHaveAttribute('aria-pressed', 'false');
  });

  it('prefills the paper order ticket from Buy and Sell and reports the trade', async () => {
    fakeMarket.setQuote('BTCUSDT', { price: 231.4, bid: 231.39, ask: 231.41 });
    const { onTrade } = renderPanel();
    expect(screen.getByText(/Opens the paper order ticket/)).toBeInTheDocument();

    const buy = screen.getByRole('button', { name: 'Paper buy BTCUSDT, last price 231.40' });
    expect(buy).toHaveTextContent('Buy231.40');
    fireEvent.click(buy);
    expect(useUiStore.getState().orderTicketPrefill).toEqual({ symbol: 'BTCUSDT', side: 'buy' });
    expect(onTrade).toHaveBeenCalledTimes(1);

    const sell = screen.getByRole('button', { name: 'Paper sell BTCUSDT, last price 231.40' });
    expect(sell).toHaveTextContent('Sell231.40');
    fireEvent.click(sell);
    expect(useUiStore.getState().orderTicketPrefill).toEqual({ symbol: 'BTCUSDT', side: 'sell' });
    expect(onTrade).toHaveBeenCalledTimes(2);
  });
});
