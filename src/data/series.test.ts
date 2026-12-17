import { INTERVAL_MS } from '../types';
import type { Interval } from '../types';
import { fetchCandles, getCandles, getHistoryStart, getLiveCandle, getQuote, runTasksNow } from './index';
import { FAKE_PERP_START, NOW_OPEN, fakeCandles, installFakeSources } from './testing';
import type { FakeSources } from './testing';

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
    const candles = await fetchCandles('BTCUSDT', '5m', { count: 100 });
    expect(candles).toHaveLength(100);
    for (let i = 1; i < candles.length; i += 1) expect(candles[i].time).toBeGreaterThan(candles[i - 1].time);
    for (const candle of candles) {
      expect(candle.high).toBeGreaterThanOrEqual(Math.max(candle.open, candle.close));
      expect(candle.low).toBeLessThanOrEqual(Math.min(candle.open, candle.close));
    }
    const last = candles[candles.length - 1];
    expect(last.time).toBe(NOW_OPEN); // 16:00 UTC is on the 5 minute grid and has just started
    expect(candles).toEqual(fakeCandles('BTCUSDT', '5m', 100));
  });

  it.each<[string, Interval, number]>([
    ['BTCUSDT', '1m', 2600],
    ['ETHUSDT', '1h', 2600],
    ['SOLUSDT', '15m', 600],
    ['BTCUSDT', '4h', 600],
    ['ETHUSDT', '1D', 600],
    ['BTCUSDT', '1W', 90],
  ])('pages %s %s back until %i bars are available', async (symbol, interval, count) => {
    const candles = await fetchCandles(symbol, interval, { count });
    expect(candles).toEqual(fakeCandles(symbol, interval, count));
    expect(candles).toHaveLength(count);
  });

  it('answers a second read from the cache without another request', async () => {
    await fetchCandles('BTCUSDT', '1D', { count: 300 });
    const requests = fake.requests.length;
    const again = await fetchCandles('BTCUSDT', '1D', { count: 300 });
    expect(fake.requests).toHaveLength(requests);
    expect(again).toEqual(getCandles('BTCUSDT', '1D', { count: 300 }));
  });

  it('pages older bars with `before` and returns copies', async () => {
    const first = await fetchCandles('XRPUSDT', '1h', { count: 200 });
    const older = await fetchCandles('XRPUSDT', '1h', { count: 200, before: first[0].time });
    expect(older).toHaveLength(200);
    expect(older[older.length - 1].time).toBe(first[0].time - INTERVAL_MS['1h']);
    expect(older).toEqual(fakeCandles('XRPUSDT', '1h', 200, first[0].time));
    older[0].close = -1;
    expect(getCandles('XRPUSDT', '1h', { count: 1, before: older[1].time })[0].close).not.toBe(-1);
  });

  it('returns fewer bars than asked once history is exhausted', async () => {
    const daily = await fetchCandles('ADAUSDT', '1D', { count: 20_000 });
    expect(daily[0].time).toBe(FAKE_PERP_START);
    expect(daily.length).toBeLessThan(20_000);
    const requests = fake.requests.length;
    await fetchCandles('ADAUSDT', '1D', { count: 20_000 });
    expect(fake.requests).toHaveLength(requests);
    expect(getHistoryStart('ADAUSDT', '1m')).toBe(0);
  });

  it('rejects for unknown symbols, unknown intervals, aborts and an unreachable source', async () => {
    await expect(fetchCandles('NOPE', '1D')).rejects.toThrow(/NOPE/);
    await expect(fetchCandles('BTCUSDT', '2h' as Interval)).rejects.toThrow(/interval/i);
    const controller = new AbortController();
    const pending = fetchCandles('ETHUSDT', '1D', { signal: controller.signal });
    controller.abort();
    await expect(pending).rejects.toMatchObject({ name: 'AbortError' });
    fake.failWith('network');
    await expect(fetchCandles('SOLUSDT', '1D')).rejects.toMatchObject({ kind: 'network' });
    // Nothing was cached for the failed series, so a retry asks again and succeeds.
    fake.failWith(null);
    await expect(fetchCandles('SOLUSDT', '1D', { count: 5 })).resolves.toHaveLength(5);
  });
});

describe('getCandles and getLiveCandle', () => {
  it('read only what is loaded', async () => {
    expect(getCandles('BTCUSDT', '1D')).toEqual([]);
    expect(() => getLiveCandle('BTCUSDT', '1D')).toThrow(/No bars/);
    expect(() => getCandles('NOPE', '1D')).toThrow();
    await fetchCandles('BTCUSDT', '1D', { count: 50 });
    expect(getCandles('BTCUSDT', '1D', { count: 3 })).toHaveLength(3);
    expect(getLiveCandle('BTCUSDT', '1D').time).toBe(Date.UTC(2026, 11, 10)); // the current UTC day
  });

  it('folds the latest quote into the forming bar', async () => {
    const [bar] = await fetchCandles('BTCUSDT', '5m', { count: 1 });
    vi.setSystemTime(NOW_OPEN + 2 * 60_000);
    getQuote('BTCUSDT');
    runTasksNow();
    await settle();
    const quote = getQuote('BTCUSDT');
    const live = getLiveCandle('BTCUSDT', '5m');
    expect(quote).not.toBeNull();
    expect(live.time).toBe(bar.time);
    expect(live.close).toBe(quote?.price);
    expect(live.high).toBeGreaterThanOrEqual(live.close);
    expect(live.low).toBeLessThanOrEqual(live.close);
  });

  it('refreshes the newest bars of a series that is being read', async () => {
    const before = await fetchCandles('XRPUSDT', '1m', { count: 5 });
    vi.setSystemTime(NOW_OPEN + 3 * 60_000 + 20_000);
    getLiveCandle('XRPUSDT', '1m'); // marks the series as on screen
    runTasksNow();
    await settle();
    const after = getCandles('XRPUSDT', '1m', { count: 5 });
    expect(after[after.length - 1].time).toBe(before[before.length - 1].time + 3 * 60_000);
    // The bar that was forming at the first load now has its final close.
    const finished = getCandles('XRPUSDT', '1m', { count: 1, before: before[before.length - 1].time + 60_000 })[0];
    expect(finished).toEqual(fakeCandles('XRPUSDT', '1m', 1, before[before.length - 1].time + 60_000)[0]);
  });

  it('does not refresh a series nobody reads', async () => {
    await fetchCandles('XRPUSDT', '1m', { count: 5 });
    const requests = fake.requests.length;
    vi.setSystemTime(NOW_OPEN + 10 * 60_000);
    runTasksNow();
    await settle();
    expect(fake.requests).toHaveLength(requests);
  });
});
