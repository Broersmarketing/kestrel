import { fetchStats, getDataStatus, getMarketDataVersion, getQuote, getSparkline, getStats, retryQuotesNow, runTasksNow, subscribeDataStatus, subscribeMarketData } from './index';
import { NOW_OPEN, NOW_WEEKEND, installFakeSources } from './testing';
import { QUOTE_POLL_MS } from './quotes';
import type { FakeSources } from './testing';

let fake: FakeSources;

async function settle(): Promise<void> {
  for (let i = 0; i < 20; i += 1) await Promise.resolve();
}

async function poll(): Promise<void> {
  runTasksNow();
  await settle();
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(NOW_OPEN);
  fake = installFakeSources();
});

afterEach(() => {
  fake.uninstall();
  vi.useRealTimers();
});

describe('getQuote', () => {
  it('is null until the source has answered, then carries the latest price', async () => {
    expect(getQuote('AAPL')).toBeNull();
    await poll();
    const quote = getQuote('aapl');
    expect(quote).toMatchObject({ symbol: 'AAPL', marketOpen: true });
    expect(quote?.price).toBeGreaterThan(0);
    expect(quote?.bid).toBe(quote?.price);
    expect(quote?.ask).toBe(quote?.price);
    expect(quote?.time).toBeLessThanOrEqual(NOW_OPEN);
    expect(quote?.change).toBeCloseTo((quote?.price ?? 0) - (quote?.prevClose ?? 0), 2);
    expect(quote?.changePct).toBeCloseTo(((quote?.change ?? 0) / (quote?.prevClose ?? 1)) * 100, 6);
    expect(() => getQuote('NOPE')).toThrow();
  });

  it('asks for every wanted symbol in one batched request', async () => {
    for (const symbol of ['AAPL', 'MSFT', 'EURUSD', 'BTCUSD', 'SPX']) getQuote(symbol);
    await poll();
    expect(fake.requests).toHaveLength(1);
    expect(fake.requests[0]).toContain('symbols=AAPL,MSFT,EURUSD%3DX,BTC-USD,%5EGSPC');
    for (const symbol of ['AAPL', 'MSFT', 'EURUSD', 'BTCUSD', 'SPX']) expect(getQuote(symbol)).not.toBeNull();
    expect(getQuote('EURUSD')?.price).toBe(Number(getQuote('EURUSD')?.price.toFixed(5)));
  });

  it('polls again only after the poll interval, and only for symbols still being read', async () => {
    getQuote('AAPL');
    getQuote('MSFT');
    await poll();
    const first = getQuote('AAPL');
    vi.setSystemTime(NOW_OPEN + 5000);
    getQuote('AAPL');
    await poll();
    expect(fake.requests).toHaveLength(1);
    vi.setSystemTime(NOW_OPEN + QUOTE_POLL_MS + 1000);
    getQuote('AAPL'); // MSFT is no longer read
    await poll();
    expect(fake.requests).toHaveLength(2);
    expect(fake.requests[1]).toContain('symbols=AAPL&');
    vi.setSystemTime(NOW_OPEN + 10 * 60_000);
    getQuote('AAPL');
    await poll();
    expect(getQuote('AAPL')?.time).toBeGreaterThan(first?.time ?? 0);
  });

  it('fetches a newly wanted symbol without waiting for the interval', async () => {
    getQuote('AAPL');
    await poll();
    vi.setSystemTime(NOW_OPEN + 2000);
    getQuote('NVDA');
    await poll();
    expect(fake.requests).toHaveLength(2);
    expect(getQuote('NVDA')).not.toBeNull();
  });

  it('reports the session of the prices: closed at the weekend except for crypto', async () => {
    vi.setSystemTime(NOW_WEEKEND);
    for (const symbol of ['AAPL', 'EURUSD', 'BTCUSD']) getQuote(symbol);
    await poll();
    expect(getQuote('AAPL')?.marketOpen).toBe(false);
    expect(getQuote('EURUSD')?.marketOpen).toBe(false);
    expect(getQuote('BTCUSD')?.marketOpen).toBe(true);
    // The price shown while closed is the last trade of the last session.
    expect(getQuote('AAPL')?.time).toBeLessThanOrEqual(Date.UTC(2026, 11, 11, 21, 0));
  });

  it('has no day figures until the detail of that symbol was loaded', async () => {
    getQuote('AAPL');
    await poll();
    expect(getQuote('AAPL')?.dayHigh).toBeNaN();
    expect(getQuote('AAPL')?.dayVolume).toBeNaN();
    await fetchStats('AAPL');
    const quote = getQuote('AAPL');
    expect(quote?.dayHigh).toBeGreaterThanOrEqual(quote?.price ?? Infinity);
    expect(quote?.dayLow).toBeLessThanOrEqual(quote?.price ?? -Infinity);
    expect(quote?.dayOpen).toBeGreaterThan(0);
    expect(quote?.dayVolume).toBeGreaterThan(0);
  });
});

describe('failures', () => {
  it('keeps the last quote, flags the source as unreachable and backs off', async () => {
    const statuses: string[] = [];
    const stop = subscribeDataStatus(() => statuses.push(getDataStatus().state));
    getQuote('AAPL');
    await poll();
    const good = getQuote('AAPL');
    expect(getDataStatus()).toMatchObject({ state: 'ok', lastSuccessAt: NOW_OPEN });

    fake.failWith('rate-limit');
    vi.setSystemTime(NOW_OPEN + QUOTE_POLL_MS + 1000);
    getQuote('AAPL');
    await poll();
    expect(getQuote('AAPL')?.price).toBe(good?.price);
    expect(getDataStatus()).toMatchObject({ state: 'error', lastSuccessAt: NOW_OPEN });
    expect(getDataStatus().message).toMatch(/rate-limit/);

    // Inside the back-off window nothing is requested.
    const requests = fake.requests.length;
    vi.setSystemTime(NOW_OPEN + QUOTE_POLL_MS + 3000);
    getQuote('AAPL');
    await poll();
    expect(fake.requests).toHaveLength(requests);

    // A manual retry skips the back-off.
    fake.failWith(null);
    retryQuotesNow();
    getQuote('AAPL');
    await poll();
    expect(fake.requests).toHaveLength(requests + 1);
    expect(getDataStatus().state).toBe('ok');
    expect(statuses).toEqual(['ok', 'error', 'ok']);
    stop();
  });

  it('never invents a quote when the first request fails', async () => {
    fake.failWith('network');
    getQuote('AAPL');
    await poll();
    expect(getQuote('AAPL')).toBeNull();
    expect(getSparkline('AAPL')).toEqual([]);
  });
});

describe('sparklines and change notifications', () => {
  it('samples the latest session and notifies subscribers when data arrives', async () => {
    const listener = vi.fn();
    const stop = subscribeMarketData(listener);
    const version = getMarketDataVersion();
    expect(getSparkline('BTCUSD')).toEqual([]);
    getQuote('BTCUSD');
    await poll();
    expect(listener).toHaveBeenCalled();
    expect(getMarketDataVersion()).toBeGreaterThan(version);
    const line = getSparkline('BTCUSD', 24);
    expect(line).toHaveLength(24);
    expect(line[line.length - 1]).toBeCloseTo(getQuote('BTCUSD')?.price ?? 0, 1);
    expect(getSparkline('BTCUSD', 1)).toHaveLength(2);
    expect(() => getSparkline('NOPE')).toThrow();
    stop();
  });
});

describe('statistics', () => {
  it('derives the 52-week range, averages and performance from a year of daily bars', async () => {
    expect(() => getStats('AAPL')).toThrow(/not been loaded/);
    const stats = await fetchStats('AAPL');
    expect(stats.symbol).toBe('AAPL');
    expect(stats.week52High).toBeGreaterThan(stats.week52Low);
    expect(stats.week52Low).toBeGreaterThan(0);
    expect(stats.avgVolume).toBeGreaterThan(0);
    expect(stats.marketCap).toBeNull();
    expect(stats.volatility30d).toBeGreaterThan(0);
    for (const key of ['w1', 'm1', 'm3', 'ytd', 'y1'] as const) expect(stats.perf[key]).toEqual(expect.any(Number));
    expect(getStats('AAPL')).toEqual(stats);
  });

  it('reuses a fresh answer, reloads a stale one and falls back to the old numbers on failure', async () => {
    const first = await fetchStats('MSFT');
    await fetchStats('MSFT');
    expect(fake.requests).toHaveLength(1);
    vi.setSystemTime(NOW_OPEN + 61_000);
    await fetchStats('MSFT');
    expect(fake.requests).toHaveLength(2);
    fake.failWith('server');
    vi.setSystemTime(NOW_OPEN + 130_000);
    await expect(fetchStats('MSFT')).resolves.toMatchObject({ symbol: 'MSFT', week52High: first.week52High });
    await expect(fetchStats('NVDA')).rejects.toMatchObject({ kind: 'server' });
    await expect(fetchStats('NOPE')).rejects.toThrow();
  });
});
