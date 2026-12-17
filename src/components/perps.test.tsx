/**
 * Crypto perpetuals in the UI, against the REAL data layer (only the network is replaced by the
 * fake sources): every place that shows a perpetual's price names Binance and how fresh the price
 * is, apart from the spot market's. "Real-time" appears only while Binance's stream is delivering.
 */
import { act, render, screen, within } from '@testing-library/react';
import { fetchCandles, runTasksNow } from '../data';
import { fakeCandles, installFakeSources, installFakeStream, loadFakeQuotes } from '../data/testing';
import type { FakeSources, FakeStream } from '../data/testing';
import { useChartStore, useWatchlistStore } from '../store';
import { resetQuoteService } from '../store/quotes';
import { chartAriaLabel } from './chart/lib/labels';
import { DataBadge } from './common/DataBadge';
import { resetApp } from './common/testing/resetApp';
import { DetailsPanel } from './details/DetailsPanel';
import { formatDocumentTitle } from './layout/DocumentTitle';
import { StatusBar } from './layout/StatusBar';
import { WatchlistPanel } from './watchlist/WatchlistPanel';

let source: FakeSources;

/** Runs the data layer's polling once and lets the answers reach the components. */
async function poll(): Promise<void> {
  await act(async () => {
    runTasksNow();
    for (let i = 0; i < 30; i += 1) await Promise.resolve();
  });
}

function chart(symbol: string): void {
  act(() => {
    useChartStore.getState().setSymbol(symbol);
  });
}

beforeEach(async () => {
  resetApp();
  resetQuoteService();
  source = installFakeSources();
  await loadFakeQuotes();
});

afterEach(() => {
  source.uninstall();
});

describe('symbol details of a perpetual', () => {
  it('names Binance next to the price and shows mark price, index price, premium and funding', async () => {
    chart('BTC-PERP');
    render(<DetailsPanel />);
    const panel = screen.getByRole('region', { name: 'Symbol details' });
    expect(within(panel).getByRole('heading', { name: 'BTC-PERP' })).toBeInTheDocument();
    expect(panel).toHaveTextContent('Bitcoin USDT Perpetual');
    expect(panel).toHaveTextContent('Perpetual');
    expect(within(panel).getByText('Binance · 3 s refresh')).toBeInTheDocument();
    expect(within(panel).queryByText(/Binance Spot/)).not.toBeInTheDocument();
    expect(panel).toHaveTextContent('USDT');
    expect(panel).toHaveTextContent('Every day, around the clock');

    const section = within(panel).getByRole('region', { name: /Perpetual contract/ });
    expect(section).toHaveAttribute('aria-busy', 'true');
    await poll();
    expect(section).not.toHaveAttribute('aria-busy');
    const figure = (label: string): string => within(section).getByText(label).closest('.k-details__stat')?.querySelector('dd')?.textContent ?? '';
    expect(figure('Mark price')).toMatch(/^\d{2},\d{3}\.\d{3}$/);
    expect(figure('Index price')).toMatch(/^\d{2},\d{3}\.\d{3} spot$/);
    // The fake index sits 0.05 % above the price at the moment it is asked; the quote is a moment older.
    expect(figure('Premium to index')).toMatch(/^−0\.0[3-6]\d%$/);
    expect(figure('Funding rate')).toBe('+0.0100%');
    expect(figure('Next funding')).toMatch(/^\d{2}:\d{2} in \d+h( \d+m)?$|^\d{2}:\d{2} in \d+m$/);

    // Volume of a perpetual is counted in coins, and it has no market capitalisation.
    expect(within(panel).getByText('Day volume').closest('.k-details__stat')).toHaveTextContent('coins');
    expect(await within(panel).findByRole('button', { name: /Market capitalisation does not apply to a futures contract/ })).toBeInTheDocument();
  });

  it('has no perpetual section for a spot symbol, and asks Binance nothing about it', async () => {
    chart('BTCUSDT');
    render(<DetailsPanel />);
    const asked = source.requests.length;
    await poll();
    expect(screen.queryByRole('region', { name: /Perpetual contract/ })).not.toBeInTheDocument();
    expect(screen.getByText('Binance Spot · 3 s refresh')).toBeInTheDocument();
    expect(source.requests.slice(asked).filter((path) => path.startsWith('/fapi/') || path.startsWith('/futures/'))).toEqual([]);
    expect(screen.queryByRole('region', { name: /Market activity/ })).not.toBeInTheDocument();
  });

  it('shows market activity and a week of funding payments from Binance', async () => {
    chart('BTC-PERP');
    render(<DetailsPanel />);
    const panel = screen.getByRole('region', { name: 'Symbol details' });
    const activity = within(panel).getByRole('region', { name: /Market activity/ });
    expect(activity).toHaveAttribute('aria-busy', 'true');
    await poll();
    expect(activity).not.toHaveAttribute('aria-busy');

    const figures = (label: string): string[] =>
      within(activity)
        .getAllByText(label)
        .map((node) => node.closest('.k-details__stat')?.querySelector('dd')?.textContent ?? '');
    expect(figures('24h trades')).toEqual(['123.5K']);
    expect(figures('24h turnover')[0]).toMatch(/^[\d.]+[KMB] USDT$/);
    // Open interest in USDT (at the mark price) and in coins.
    expect(figures('Open interest')).toEqual([expect.stringMatching(/^[\d.]+[KM] USDT$/), '1.00K BTC']);
    expect(figures('OI change, 24h')).toEqual(['+25.00%']);
    expect(figures('Taker buy ÷ sell')).toEqual(['1.250 24h']);
    expect(activity).toHaveTextContent('Accounts long / short1.50 ratio');
    expect(activity).toHaveTextContent('60.0% long40.0% short');
    expect(activity).toHaveTextContent('Top traders long / short0.67 ratio');

    const perpSection = within(panel).getByRole('region', { name: /Perpetual contract/ });
    expect(within(perpSection).getByRole('img', { name: /^Funding over the last 7 days: \d+ payments, from −0\.0050% to \+0\.0100%/ })).toBeInTheDocument();
    expect(within(perpSection).getByText('Annualised').closest('.k-details__stat')).toHaveTextContent(/\+\d+\.\d{2}%/);
    expect(within(perpSection).getByText('7-day average').closest('.k-details__stat')).toHaveTextContent('every 8 h');
  });

  it('keeps showing placeholders, not invented figures, while Binance cannot be reached', async () => {
    source.failWith('network', 'binance');
    chart('ETH-PERP');
    render(<DetailsPanel />);
    await poll();
    const section = screen.getByRole('region', { name: /Perpetual contract/ });
    expect(section).toHaveAttribute('aria-busy', 'true');
    expect(section.querySelector('dd')?.textContent?.trim()).toBe('');
  });
});

describe('data-source labels', () => {
  it('follow the charted symbol in the badge', () => {
    render(<DataBadge />);
    expect(screen.getByRole('button')).toHaveTextContent('Binance Spot · 3 s refresh');
    chart('SOL-PERP');
    expect(screen.getByRole('button')).toHaveTextContent('Binance · 3 s refresh');
    chart('DOGEUSDT');
    expect(screen.getByRole('button')).toHaveTextContent('Binance Spot · 3 s refresh');
  });

  it('shorten to how fresh the price is on a narrow top bar', () => {
    render(<DataBadge short />);
    expect(screen.getByRole('button')).toHaveTextContent('3 s refresh prices: about this data');
    chart('SOL-PERP');
    expect(screen.getByRole('button')).toHaveTextContent('3 s refresh prices: about this data');
  });

  it('report an unreachable Binance only where a perpetual is shown', async () => {
    render(
      <>
        <DataBadge />
        <StatusBar />
      </>,
    );
    const footer = screen.getByRole('contentinfo');
    expect(footer).toHaveTextContent('Binance Spot polled every 3 s · Binance polled every 3 s – not real-time');

    source.failWith('network', 'binance');
    await act(async () => {
      await fetchCandles('BTC-PERP', '1D', { count: 5 }).catch(() => undefined);
    });
    // The spot market still answers: the charted pair is fine, and the footer names the failing source.
    expect(screen.getByRole('button')).toHaveTextContent('Binance Spot · 3 s refresh');
    expect(footer).toHaveTextContent('Binance prices are not updating. Fake network failure.');
    chart('BTC-PERP');
    expect(screen.getByRole('button')).toHaveTextContent('Data source unreachable');
    chart('BTCUSDT');
    expect(screen.getByRole('button')).toHaveTextContent('Binance Spot · 3 s refresh');

    // All down: no source is singled out.
    source.failWith('rate-limit');
    await act(async () => {
      await fetchCandles('ETHUSDT', '1D', { count: 5 }).catch(() => undefined);
      await fetchCandles('SOLUSDT', '1D', { count: 5 }).catch(() => undefined);
      await fetchCandles('BTC-PERP', '1D', { count: 5 }).catch(() => undefined);
    });
    expect(footer).toHaveTextContent(/^Prices are not updating\. Fake rate-limit failure\./);
    expect(screen.getByRole('button')).toHaveTextContent('Data source unreachable');

    source.failWith(null);
    await act(async () => {
      await fetchCandles('ETHUSDT', '1D', { count: 5 });
      await fetchCandles('BTC-PERP', '1D', { count: 5 });
    });
    expect(footer).toHaveTextContent('not real-time');
  });

  it('reach the tab title and the chart’s accessible name', () => {
    expect(formatDocumentTitle('BTCUSDT', null)).toBe('BTCUSDT – Kestrel (3 s refresh)');
    expect(formatDocumentTitle('BTC-PERP', null)).toBe('BTC-PERP – Kestrel (3 s refresh)');
    expect(chartAriaLabel('BTCUSDT', '1D')).toBe('BTCUSDT price chart, 1 day bars, data refreshed every 3 seconds');
    expect(chartAriaLabel('BTC-PERP', '1m')).toBe('BTC-PERP price chart, 1 minute bars, data refreshed every 3 seconds');
  });
});

describe('the Perps watchlist', () => {
  it('lists every contract with prices and names Binance in the footer', () => {
    const perps = useWatchlistStore.getState().lists.find((list) => list.name === 'Perps');
    if (!perps) throw new Error('No Perps list was seeded');
    act(() => useWatchlistStore.getState().setActiveList(perps.id));
    render(<WatchlistPanel />);
    const panel = screen.getByRole('region', { name: 'Watchlist' });
    expect(panel).toHaveTextContent('BTC-PERP');
    expect(panel).toHaveTextContent('DOT-PERP');
    expect(panel).toHaveTextContent('30 of 100 symbols');
    expect(within(panel).getByText('Binance · 3 s refresh')).toBeInTheDocument();
    expect(within(panel).queryByText(/Binance Spot/)).not.toBeInTheDocument();
    expect(within(panel).getAllByText('Perp')).toHaveLength(30);
  });

  it('names both markets once a list mixes them', () => {
    const crypto = useWatchlistStore.getState().lists.find((list) => list.name === 'Crypto');
    if (!crypto) throw new Error('No Crypto list was seeded');
    act(() => useWatchlistStore.getState().setActiveList(crypto.id));
    render(<WatchlistPanel />);
    const panel = screen.getByRole('region', { name: 'Watchlist' });
    expect(within(panel).getByText('Binance Spot · 3 s refresh')).toBeInTheDocument();
    act(() => {
      useWatchlistStore.getState().addSymbol(crypto.id, 'btc-perp');
    });
    expect(within(panel).getByText('Binance Spot (3 s refresh), Binance (3 s refresh)')).toBeInTheDocument();
  });
});

describe('while the Binance stream is delivering', () => {
  let stream: FakeStream;

  beforeEach(() => {
    stream = installFakeStream();
  });

  afterEach(() => {
    stream.uninstall();
  });

  it('every label of a perpetual switches to real-time, and back when the stream is lost', async () => {
    const perps = useWatchlistStore.getState().lists.find((list) => list.name === 'Perps');
    if (!perps) throw new Error('No Perps list was seeded');
    act(() => useWatchlistStore.getState().setActiveList(perps.id));
    chart('BTC-PERP');
    render(
      <>
        <DataBadge />
        <DetailsPanel />
        <WatchlistPanel />
        <StatusBar />
      </>,
    );
    const badge = screen.getByRole('button', { name: /about this data/ });
    const details = screen.getByRole('region', { name: 'Symbol details' });
    const watchlist = screen.getByRole('region', { name: 'Watchlist' });
    const footer = document.querySelector('.k-statusbar');

    // The app connects, but until something is delivered nothing claims to be real-time.
    await poll();
    const socket = stream.socket();
    act(() => socket.accept());
    expect(badge).toHaveTextContent('Binance · 3 s refresh');
    expect(footer).toHaveTextContent('Binance polled every 3 s – not real-time');
    expect(socket.streams()).toEqual(expect.arrayContaining(['btcusdt@kline_1d', 'dotusdt@kline_1d', 'btcusdt@markPrice@1s']));

    act(() => socket.pushMarkPrice('BTC-PERP'));
    expect(badge).toHaveTextContent('Binance · real-time');
    expect(within(details).getByText('Binance · real-time')).toBeInTheDocument();
    expect(within(watchlist).getByText('Binance · real-time')).toBeInTheDocument();
    expect(footer).toHaveTextContent('Binance Spot polled every 3 s · Binance real-time stream');
    expect(footer).not.toHaveTextContent('not real-time');
    expect(formatDocumentTitle('BTC-PERP', null)).toBe('BTC-PERP – Kestrel (real-time)');
    expect(chartAriaLabel('BTC-PERP', '1m')).toBe('BTC-PERP price chart, 1 minute bars, real-time data');
    // Spot pairs are not affected: their own stream is not connected.
    expect(formatDocumentTitle('BTCUSDT', null)).toBe('BTCUSDT – Kestrel (3 s refresh)');
    expect(chartAriaLabel('BTCUSDT', '1D')).toBe('BTCUSDT price chart, 1 day bars, data refreshed every 3 seconds');

    act(() => socket.drop());
    expect(badge).toHaveTextContent('Binance · 3 s refresh');
    expect(within(details).getByText('Binance · 3 s refresh')).toBeInTheDocument();
    expect(within(watchlist).getByText('Binance · 3 s refresh')).toBeInTheDocument();
    expect(footer).toHaveTextContent('Binance polled every 3 s – not real-time');
  });

  it('a pushed price reaches the details panel', async () => {
    chart('ETH-PERP');
    render(<DetailsPanel />);
    const panel = screen.getByRole('region', { name: 'Symbol details' });
    await poll();
    const socket = stream.socket();
    act(() => socket.accept());
    await poll();
    const [today] = fakeCandles('ETH-PERP', '1D', 1);
    await act(async () => {
      socket.pushKline('ETH-PERP', '1D', { ...today, close: 12345.67, high: Math.max(today.high, 12345.67) });
      socket.pushMarkPrice('ETH-PERP', { markPrice: 12346.5 });
      await new Promise((resolve) => setTimeout(resolve, 300));
    });
    expect(panel).toHaveTextContent('12,345.67');
    const section = within(panel).getByRole('region', { name: /Perpetual contract/ });
    expect(within(section).getByText('Mark price').closest('.k-details__stat')?.querySelector('dd')?.textContent).toBe('12,346.5000');
  });
});
