import { INTERVAL_MS } from '../types';
import type { Interval } from '../types';
import { fetchCandles, getCandles, getHistoryStart, getLiveCandle, getQuote, runTasksNow } from './index';
import { FAKE_HISTORY_START, NOW_OPEN, NOW_WEEKEND, fakeCandles, installFakeSources } from './testing';
import type { FakeSources } from './testing';

const DAY = 86_400_000;
let fake: FakeSources;

/** Lets queued requests and their continuations finish. */
async function settle(): Promise<void> {
  for (let i = 0; i < 20; i += 1) await Promise.resolve();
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

describe('fetchCandles', () => {
  it('loads ascending, well-formed bars ending with the forming bar', async () => {
    const candles = await fetchCandles('AAPL', '5m', { count: 100 });
    expect(candles).toHaveLength(100);
    for (let i = 1; i < candles.length; i += 1) expect(candles[i].time).toBeGreaterThan(candles[i - 1].time);
    for (const candle of candles) {
      expect(candle.high).toBeGreaterThanOrEqual(Math.max(candle.open, candle.close));
      expect(candle.low).toBeLessThanOrEqual(Math.min(candle.open, candle.close));
    }
    const last = candles[candles.length - 1];
    expect(last.time).toBe(NOW_OPEN); // 16:00 UTC is on the 5 minute grid and has just started
    expect(candles).toEqual(fakeCandles('AAPL', '5m', 100));
  });

  it.each<[string, Interval, number]>([
    ['AAPL', '1m', 600],
    ['AAPL', '1h', 600],
    ['EURUSD', '15m', 600],
    ['BTCUSDT', '4h', 600],
    ['SPX', '1D', 600],
    ['AAPL', '1W', 200],
  ])('pages %s %s back until %i bars are available', async (symbol, interval, count) => {
    const candles = await fetchCandles(symbol, interval, { count });
    expect(candles).toEqual(fakeCandles(symbol, interval, count));
    expect(candles).toHaveLength(count);
  });

  it('answers a second read from the cache without another request', async () => {
    await fetchCandles('AAPL', '1D', { count: 300 });
    const requests = fake.requests.length;
    const again = await fetchCandles('AAPL', '1D', { count: 300 });
    expect(fake.requests).toHaveLength(requests);
    expect(again).toEqual(getCandles('AAPL', '1D', { count: 300 }));
  });

  it('pages older bars with `before` and returns copies', async () => {
    const first = await fetchCandles('BTCUSDT', '1h', { count: 200 });
    const older = await fetchCandles('BTCUSDT', '1h', { count: 200, before: first[0].time });
    expect(older).toHaveLength(200);
    expect(older[older.length - 1].time).toBe(first[0].time - INTERVAL_MS['1h']);
    expect(older).toEqual(fakeCandles('BTCUSDT', '1h', 200, first[0].time));
    older[0].close = -1;
    expect(getCandles('BTCUSDT', '1h', { count: 1, before: older[1].time })[0].close).not.toBe(-1);
  });

  it('returns fewer bars than asked once history is exhausted', async () => {
    // Daily history: everything the source has.
    const daily = await fetchCandles('EURUSD', '1D', { count: 20_000 });
    expect(daily[0].time).toBe(FAKE_HISTORY_START);
    expect(daily.length).toBeLessThan(20_000);
    // One-minute history stops at the source's 30 day limit.
    const minutes = await fetchCandles('EURUSD', '1m', { count: 20_000, before: NOW_OPEN - 25 * DAY });
    expect(minutes.length).toBeLessThan(20_000);
    expect(minutes[0].time).toBeGreaterThanOrEqual(getHistoryStart('EURUSD', '1m'));
    expect(minutes[0].time).toBeLessThan(getHistoryStart('EURUSD', '1m') + 60 * 60_000);
  });

  it('has no forming bar while the market is closed', async () => {
    vi.setSystemTime(NOW_WEEKEND);
    const candles = await fetchCandles('AAPL', '5m', { count: 10 });
    // Friday 11 December 2026: the last five minutes of the session start at 20:55 UTC.
    expect(candles[candles.length - 1].time).toBe(Date.UTC(2026, 11, 11, 20, 55));
  });

  it('rejects for unknown symbols, unknown intervals, aborts and an unreachable source', async () => {
    await expect(fetchCandles('NOPE', '1D')).rejects.toThrow(/NOPE/);
    await expect(fetchCandles('AAPL', '2h' as Interval)).rejects.toThrow(/interval/i);
    const controller = new AbortController();
    const pending = fetchCandles('MSFT', '1D', { signal: controller.signal });
    controller.abort();
    await expect(pending).rejects.toMatchObject({ name: 'AbortError' });
    fake.failWith('network');
    await expect(fetchCandles('NVDA', '1D')).rejects.toMatchObject({ kind: 'network' });
    // Nothing was cached for the failed series, so a retry asks again and succeeds.
    fake.failWith(null);
    await expect(fetchCandles('NVDA', '1D', { count: 5 })).resolves.toHaveLength(5);
  });
});

describe('daily currency-pair bars', () => {
  it('close where the next day opens, also across pages, while other bars are left as sent', async () => {
    const first = await fetchCandles('EURUSD', '1D', { count: 3000 });
    const all = await fetchCandles('EURUSD', '1D', { count: 20_000 });
    expect(all.length).toBeGreaterThan(first.length); // a second, older page was merged in
    for (let i = 0; i < all.length - 1; i += 1) expect(all[i].close).toBe(all[i + 1].open);
    expect(all).toEqual(fakeCandles('EURUSD', '1D', 20_000));
    // Hourly bars of the same pair are not touched: across the weekend the close is not the next open.
    const hourly = await fetchCandles('EURUSD', '1h', { count: 200 });
    expect(hourly.some((bar, i) => i < hourly.length - 1 && bar.close !== hourly[i + 1].open)).toBe(true);
  });
});

describe('getCandles and getLiveCandle', () => {
  it('read only what is loaded', async () => {
    expect(getCandles('AAPL', '1D')).toEqual([]);
    expect(() => getLiveCandle('AAPL', '1D')).toThrow(/No bars/);
    expect(() => getCandles('NOPE', '1D')).toThrow();
    await fetchCandles('AAPL', '1D', { count: 50 });
    expect(getCandles('AAPL', '1D', { count: 3 })).toHaveLength(3);
    expect(getLiveCandle('AAPL', '1D').time).toBe(Date.UTC(2026, 11, 10));
  });

  it('folds the latest quote into the forming bar', async () => {
    const [bar] = await fetchCandles('AAPL', '5m', { count: 1 });
    vi.setSystemTime(NOW_OPEN + 2 * 60_000);
    getQuote('AAPL');
    runTasksNow();
    await settle();
    const quote = getQuote('AAPL');
    const live = getLiveCandle('AAPL', '5m');
    expect(quote).not.toBeNull();
    expect(live.time).toBe(bar.time);
    expect(live.close).toBe(quote?.price);
    expect(live.high).toBeGreaterThanOrEqual(live.close);
    expect(live.low).toBeLessThanOrEqual(live.close);
  });

  it('refreshes the newest bars of a series that is being read', async () => {
    const before = await fetchCandles('BTCUSDT', '1m', { count: 5 });
    vi.setSystemTime(NOW_OPEN + 3 * 60_000 + 20_000);
    getLiveCandle('BTCUSDT', '1m'); // marks the series as on screen
    runTasksNow();
    await settle();
    const after = getCandles('BTCUSDT', '1m', { count: 5 });
    expect(after[after.length - 1].time).toBe(before[before.length - 1].time + 3 * 60_000);
    // The bar that was forming at the first load now has its final close.
    const finished = getCandles('BTCUSDT', '1m', { count: 1, before: before[before.length - 1].time + 60_000 })[0];
    expect(finished).toEqual(fakeCandles('BTCUSDT', '1m', 1, before[before.length - 1].time + 60_000)[0]);
  });

  it('does not refresh a series nobody reads', async () => {
    await fetchCandles('BTCUSDT', '1m', { count: 5 });
    const requests = fake.requests.length;
    vi.setSystemTime(NOW_OPEN + 10 * 60_000);
    runTasksNow();
    await settle();
    expect(fake.requests).toHaveLength(requests);
  });
});
