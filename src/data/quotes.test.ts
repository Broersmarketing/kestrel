import { fetchStats, getDataStatus, getMarketDataVersion, getQuote, getSparkline, getStats, retryQuotesNow, runTasksNow, subscribeDataStatus, subscribeMarketData } from './index';
import { NOW_OPEN, NOW_WEEKEND, installFakeSources } from './testing';
import { PERP_QUOTE_POLL_MS } from './quotes';
import type { FakeSources } from './testing';

let fake: FakeSources;

async function settle(): Promise<void> {
  for (let i = 0; i < 20; i += 1) await Promise.resolve();
}

/** The requests for a symbol's two newest daily bars, which carry its quote. */
const quoteRequests = (): string[] => fake.requests.filter((path) => path.includes('interval=1d&limit=2'));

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
  it('is null until the source has answered, then carries the latest price and the day', async () => {
    expect(getQuote('BTCUSDT')).toBeNull();
    await poll();
    const quote = getQuote('btcusdt');
    expect(quote).toMatchObject({ symbol: 'BTCUSDT', marketOpen: true });
    expect(quote?.price).toBeGreaterThan(0);
    expect(quote?.bid).toBe(quote?.price);
    expect(quote?.ask).toBe(quote?.price);
    expect(quote?.time).toBe(NOW_OPEN);
    expect(quote?.change).toBeCloseTo((quote?.price ?? 0) - (quote?.prevClose ?? 0), 2);
    expect(quote?.changePct).toBeCloseTo(((quote?.change ?? 0) / (quote?.prevClose ?? 1)) * 100, 6);
    expect(quote?.dayHigh).toBeGreaterThanOrEqual(quote?.price ?? Infinity);
    expect(quote?.dayLow).toBeLessThanOrEqual(quote?.price ?? -Infinity);
    expect(quote?.dayOpen).toBeGreaterThan(0);
    expect(quote?.dayVolume).toBeGreaterThan(0);
    expect(() => getQuote('NOPE')).toThrow();
  });

  it('polls again only after the poll interval, and only for symbols still being read', async () => {
    getQuote('BTCUSDT');
    getQuote('ETHUSDT');
    await poll();
    const first = getQuote('BTCUSDT');
    expect(quoteRequests()).toHaveLength(2);
    vi.setSystemTime(NOW_OPEN + 1_000);
    getQuote('BTCUSDT');
    await poll();
    expect(quoteRequests()).toHaveLength(2);
    vi.setSystemTime(NOW_OPEN + 10 * 60_000);
    getQuote('BTCUSDT'); // ETH is no longer read
    await poll();
    expect(quoteRequests()).toHaveLength(3);
    expect(quoteRequests()[2]).toContain('symbol=BTCUSDT');
    expect(getQuote('BTCUSDT')?.time).toBeGreaterThan(first?.time ?? 0);
  });

  it('fetches a newly wanted symbol without waiting for the interval', async () => {
    getQuote('BTCUSDT');
    await poll();
    vi.setSystemTime(NOW_OPEN + 2000);
    getQuote('SOLUSDT');
    await poll();
    expect(getQuote('SOLUSDT')).not.toBeNull();
  });

  it('is open at the weekend too', async () => {
    vi.setSystemTime(NOW_WEEKEND);
    getQuote('BTCUSDT');
    await poll();
    expect(getQuote('BTCUSDT')).toMatchObject({ marketOpen: true, time: NOW_WEEKEND });
  });
});

describe('failures', () => {
  it('keeps the last quote, flags the source as unreachable and backs off', async () => {
    const statuses: string[] = [];
    const stop = subscribeDataStatus(() => statuses.push(getDataStatus().state));
    getQuote('BTCUSDT');
    await poll();
    const good = getQuote('BTCUSDT');
    expect(getDataStatus()).toMatchObject({ state: 'ok', lastSuccessAt: NOW_OPEN });

    fake.failWith('rate-limit');
    vi.setSystemTime(NOW_OPEN + PERP_QUOTE_POLL_MS + 1000);
    getQuote('BTCUSDT');
    await poll();
    expect(getQuote('BTCUSDT')?.price).toBe(good?.price);
    expect(getDataStatus()).toMatchObject({ state: 'error', lastSuccessAt: NOW_OPEN });
    expect(getDataStatus().message).toMatch(/rate-limit/);

    // Inside the back-off window nothing is requested.
    const requests = fake.requests.length;
    vi.setSystemTime(NOW_OPEN + PERP_QUOTE_POLL_MS + 3000);
    getQuote('BTCUSDT');
    await poll();
    expect(fake.requests).toHaveLength(requests);

    // A manual retry skips the back-off.
    fake.failWith(null);
    retryQuotesNow();
    getQuote('BTCUSDT');
    await poll();
    expect(fake.requests).toHaveLength(requests + 1);
    expect(getDataStatus().state).toBe('ok');
    expect(statuses).toEqual(['ok', 'error', 'ok']);
    stop();
  });

  it('never invents a quote when the first request fails', async () => {
    fake.failWith('network');
    getQuote('BTCUSDT');
    await poll();
    expect(getQuote('BTCUSDT')).toBeNull();
    expect(getSparkline('BTCUSDT')).toEqual([]);
  });
});

describe('sparklines and change notifications', () => {
  it('samples the latest session and notifies subscribers when data arrives', async () => {
    const listener = vi.fn();
    const stop = subscribeMarketData(listener);
    const version = getMarketDataVersion();
    expect(getSparkline('ADAUSDT')).toEqual([]);
    getQuote('ADAUSDT');
    await poll();
    expect(listener).toHaveBeenCalled();
    expect(getMarketDataVersion()).toBeGreaterThan(version);
    const line = getSparkline('ADAUSDT', 24);
    expect(line).toHaveLength(24);
    expect(line[line.length - 1]).toBeCloseTo(getQuote('ADAUSDT')?.price ?? 0, 1);
    expect(getSparkline('ADAUSDT', 1)).toHaveLength(2);
    expect(() => getSparkline('NOPE')).toThrow();
    stop();
  });
});

describe('statistics', () => {
  it('derives the 52-week range, averages and performance from a year of daily bars', async () => {
    expect(() => getStats('BTCUSDT')).toThrow(/not been loaded/);
    const stats = await fetchStats('BTCUSDT');
    expect(stats.symbol).toBe('BTCUSDT');
    expect(stats.week52High).toBeGreaterThan(stats.week52Low);
    expect(stats.week52Low).toBeGreaterThan(0);
    expect(stats.avgVolume).toBeGreaterThan(0);
    expect(stats.marketCap).toBeNull();
    expect(stats.volatility30d).toBeGreaterThan(0);
    for (const key of ['w1', 'm1', 'm3', 'ytd', 'y1'] as const) expect(stats.perf[key]).toEqual(expect.any(Number));
    expect(getStats('BTCUSDT')).toEqual(stats);
  });

  it('reuses a fresh answer, reloads a stale one and falls back to the old numbers on failure', async () => {
    const first = await fetchStats('ETHUSDT');
    await fetchStats('ETHUSDT');
    expect(fake.requests).toHaveLength(1);
    vi.setSystemTime(NOW_OPEN + 61_000);
    await fetchStats('ETHUSDT');
    expect(fake.requests).toHaveLength(2);
    fake.failWith('server');
    vi.setSystemTime(NOW_OPEN + 130_000);
    await expect(fetchStats('ETHUSDT')).resolves.toMatchObject({ symbol: 'ETHUSDT', week52High: first.week52High });
    await expect(fetchStats('SOLUSDT')).rejects.toMatchObject({ kind: 'server' });
    await expect(fetchStats('NOPE')).rejects.toThrow();
  });
});
