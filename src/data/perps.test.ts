import { INTERVAL_MS } from '../types';
import type { Interval } from '../types';
import {
  PERP_INFO_POLL_MS,
  dataSourcesOf,
  fetchCandles,
  fetchStats,
  getCandles,
  getDataSource,
  getDataStatus,
  getHistoryStart,
  getLiveCandle,
  getPerpInfo,
  getQuote,
  getSparkline,
  listDataSources,
  retryQuotesNow,
  runTasksNow,
} from './index';
import { PERP_QUOTE_POLL_MS } from './quotes';
import { FAKE_FUNDING_RATE, FAKE_PERP_START, NOW_OPEN, NOW_WEEKEND, fakeCandles, installFakeSources } from './testing';
import type { FakeSources } from './testing';

const DAY = 86_400_000;
let fake: FakeSources;

async function settle(): Promise<void> {
  for (let i = 0; i < 30; i += 1) await Promise.resolve();
}

async function poll(): Promise<void> {
  runTasksNow();
  await settle();
}

const binanceRequests = (): string[] => fake.requests.filter((path) => path.startsWith('/fapi/'));

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(NOW_OPEN);
  fake = installFakeSources();
});

afterEach(() => {
  fake.uninstall();
  vi.useRealTimers();
});

describe('data sources', () => {
  it('names the provider of each symbol without calling either one live', () => {
    expect(getDataSource('AAPL')).toMatchObject({ id: 'yahoo', kind: 'polled', label: 'Yahoo Finance · 15 s refresh' });
    expect(getDataSource('BTCUSD').id).toBe('yahoo');
    expect(getDataSource('btc-perp')).toMatchObject({ id: 'binance', kind: 'polled', name: 'Binance', refreshMs: PERP_QUOTE_POLL_MS });
    expect(getDataSource('NOPE').id).toBe('yahoo');
    for (const source of listDataSources()) {
      expect(source.label).toBe(`${source.name} · ${source.note}`);
      expect(`${source.label} ${source.description}`).not.toMatch(/\blive\b|real-time|realtime/i);
    }
    expect(getDataSource('BTC-PERP').description).toMatch(/fetched every 3 seconds rather than streamed/);
  });

  it('lists the providers behind a set of symbols', () => {
    expect(dataSourcesOf(['AAPL', 'EURUSD']).map((source) => source.id)).toEqual(['yahoo']);
    expect(dataSourcesOf(['ETH-PERP']).map((source) => source.id)).toEqual(['binance']);
    expect(dataSourcesOf(['SOL-PERP', 'NOPE', 'AAPL']).map((source) => source.id)).toEqual(['yahoo', 'binance']);
    expect(dataSourcesOf([])).toEqual([]);
  });
});

describe('perpetual bars', () => {
  it('loads the latest bars from Binance in one request', async () => {
    const candles = await fetchCandles('BTC-PERP', '5m', { count: 300 });
    expect(candles).toHaveLength(300);
    expect(candles).toEqual(fakeCandles('BTC-PERP', '5m', 300));
    expect(candles[candles.length - 1].time).toBe(NOW_OPEN);
    expect(fake.requests).toEqual(['/fapi/v1/klines?symbol=BTCUSDT&interval=5m&limit=1000']);
  });

  it.each<[Interval, number]>([
    ['1m', 2600],
    ['1h', 2600],
    ['1D', 600],
  ])('pages %s bars back until %i are available', async (interval, count) => {
    const candles = await fetchCandles('ETH-PERP', interval, { count });
    expect(candles).toHaveLength(count);
    expect(candles).toEqual(fakeCandles('ETH-PERP', interval, count));
    for (let i = 1; i < candles.length; i += 1) expect(candles[i].time - candles[i - 1].time).toBe(INTERVAL_MS[interval]);
  });

  it('answers a page before a given time, as the chart asks when scrolling back', async () => {
    const newest = await fetchCandles('SOL-PERP', '15m', { count: 500 });
    const older = await fetchCandles('SOL-PERP', '15m', { count: 1200, before: newest[0].time });
    expect(older).toHaveLength(1200);
    expect(older[older.length - 1].time).toBe(newest[0].time - INTERVAL_MS['15m']);
    expect(older).toEqual(fakeCandles('SOL-PERP', '15m', 1200, newest[0].time));
  });

  it('stops at the listing of the contract and then asks no more', async () => {
    const weekly = await fetchCandles('BTC-PERP', '1W', { count: 5000 });
    expect(weekly.length).toBeGreaterThan(90);
    expect(weekly.length).toBeLessThan(110);
    expect(weekly[0].time).toBeGreaterThanOrEqual(FAKE_PERP_START - 7 * DAY);
    // Weekly bars open on Monday 00:00 UTC (the fake's listing week starts mid-week).
    for (const bar of weekly.slice(1)) expect(new Date(bar.time).getUTCDay()).toBe(1);

    const daily = await fetchCandles('BTC-PERP', '1D', { count: 5000 });
    expect(daily[0].time).toBe(FAKE_PERP_START);
    expect(daily[daily.length - 1].time).toBe(Math.floor(NOW_OPEN / DAY) * DAY);
    const requests = fake.requests.length;
    await fetchCandles('BTC-PERP', '1D', { count: 5000 });
    expect(fake.requests).toHaveLength(requests);
  });

  it('has no fixed history window, unlike the intraday bars of Yahoo Finance', () => {
    expect(getHistoryStart('BTC-PERP', '1m')).toBe(0);
    expect(getHistoryStart('BTC-PERP', '1D')).toBe(0);
    expect(getHistoryStart('BTCUSD', '1m')).toBeGreaterThan(NOW_OPEN - 30 * DAY);
  });

  it('re-reads the newest bars every few seconds while the series is being read', async () => {
    await fetchCandles('BTC-PERP', '1m', { count: 100 });
    const before = getLiveCandle('BTC-PERP', '1m');
    const loaded = fake.requests.length;

    vi.setSystemTime(NOW_OPEN + 2_000);
    getLiveCandle('BTC-PERP', '1m');
    await poll();
    expect(fake.requests).toHaveLength(loaded); // not due yet

    vi.setSystemTime(NOW_OPEN + 65_000);
    getLiveCandle('BTC-PERP', '1m');
    await poll();
    expect(fake.requests).toHaveLength(loaded + 1);
    expect(fake.requests[loaded]).toBe(`/fapi/v1/klines?symbol=BTCUSDT&interval=1m&startTime=${NOW_OPEN - 180_000}&limit=7`);
    const live = getLiveCandle('BTC-PERP', '1m');
    expect(live.time).toBe(NOW_OPEN + 60_000);
    expect(live.time).toBeGreaterThan(before.time);
    expect(getCandles('BTC-PERP', '1m', { count: 101 })).toEqual(fakeCandles('BTC-PERP', '1m', 101));
  });

  it('catches up page by page after a long pause', async () => {
    await fetchCandles('BTC-PERP', '1m', { count: 50 });
    vi.setSystemTime(NOW_OPEN + 4000 * 60_000);
    for (let round = 0; round < 4; round += 1) {
      getLiveCandle('BTC-PERP', '1m');
      await poll();
      vi.setSystemTime(Date.now() + 6_000);
    }
    const bars = getCandles('BTC-PERP', '1m', { count: 20_000 });
    for (let i = 1; i < bars.length; i += 1) expect(bars[i].time - bars[i - 1].time).toBe(60_000);
    expect(bars[bars.length - 1].time).toBe(Math.floor(Date.now() / 60_000) * 60_000);
  });

  it('folds a newer quote into the forming bar, but not an older one', async () => {
    await fetchCandles('BTC-PERP', '1h', { count: 10 });
    const loadedClose = getLiveCandle('BTC-PERP', '1h').close;

    vi.setSystemTime(NOW_OPEN + 2_500);
    getQuote('BTC-PERP');
    await poll();
    const quote = getQuote('BTC-PERP');
    expect(quote?.price).not.toBe(loadedClose);
    const live = getLiveCandle('BTC-PERP', '1h');
    expect(live.close).toBe(quote?.price);
    expect(live.high).toBeGreaterThanOrEqual(live.close);
    expect(live.low).toBeLessThanOrEqual(live.close);

    // Once the bars themselves have been re-read later than the quote, they win.
    vi.setSystemTime(NOW_OPEN + 5_400);
    getLiveCandle('BTC-PERP', '1h');
    runTasksNow(); // re-reads the bars and starts the next quote request
    await settle();
    const bars = getCandles('BTC-PERP', '1h', { count: 1 });
    expect(getLiveCandle('BTC-PERP', '1h').close).toBe(getQuote('BTC-PERP')?.price);
    expect(bars[0].close).toBe(fakeCandles('BTC-PERP', '1h', 1)[0].close);
  });

  it('rejects when Binance cannot be reached, while Yahoo Finance symbols keep working', async () => {
    fake.failWith('network', 'binance');
    await expect(fetchCandles('BTC-PERP', '1D', { count: 10 })).rejects.toMatchObject({ kind: 'network' });
    expect(getDataStatus('binance').state).toBe('error');
    await expect(fetchCandles('BTCUSD', '1D', { count: 10 })).resolves.toHaveLength(10);
    expect(getDataStatus('yahoo').state).toBe('ok');
    // Together: something that was asked for is failing.
    expect(getDataStatus()).toMatchObject({ state: 'error', lastSuccessAt: NOW_OPEN });

    fake.failWith(null);
    await expect(fetchCandles('BTC-PERP', '1D', { count: 10 })).resolves.toHaveLength(10);
    expect(getDataStatus('binance').state).toBe('ok');
    expect(getDataStatus().state).toBe('ok');
  });
});

describe('perpetual quotes', () => {
  it('is null until Binance has answered, then carries the day against the previous UTC close', async () => {
    expect(getQuote('BTC-PERP')).toBeNull();
    await poll();
    const quote = getQuote('btc-perp');
    const [yesterday, today] = fakeCandles('BTC-PERP', '1D', 2);
    expect(quote).toMatchObject({
      symbol: 'BTC-PERP',
      price: today.close,
      bid: today.close,
      ask: today.close,
      time: NOW_OPEN,
      prevClose: yesterday.close,
      dayOpen: today.open,
      dayVolume: today.volume,
      marketOpen: true,
    });
    expect(quote?.dayHigh).toBe(Math.max(today.high, today.close));
    expect(quote?.dayLow).toBe(Math.min(today.low, today.close));
    expect(quote?.change).toBeCloseTo(today.close - yesterday.close, 1);
    expect(quote?.changePct).toBeCloseTo(((today.close - yesterday.close) / yesterday.close) * 100, 6);
    expect(binanceRequests()).toContain('/fapi/v1/klines?symbol=BTCUSDT&interval=1d&limit=2');
  });

  it('is open at the weekend too', async () => {
    vi.setSystemTime(NOW_WEEKEND);
    getQuote('ETH-PERP');
    await poll();
    expect(getQuote('ETH-PERP')).toMatchObject({ marketOpen: true, time: NOW_WEEKEND });
  });

  it('asks again every three seconds per contract, and only for contracts still being read', async () => {
    getQuote('BTC-PERP');
    getQuote('ETH-PERP');
    await poll();
    const quoteRequests = (): string[] => binanceRequests().filter((path) => path.includes('interval=1d&limit=2'));
    expect(quoteRequests()).toHaveLength(2);
    const first = getQuote('BTC-PERP');

    vi.setSystemTime(NOW_OPEN + 1_000);
    getQuote('BTC-PERP');
    await poll();
    expect(quoteRequests()).toHaveLength(2);

    vi.setSystemTime(NOW_OPEN + PERP_QUOTE_POLL_MS);
    getQuote('BTC-PERP');
    getQuote('ETH-PERP');
    await poll();
    expect(quoteRequests()).toHaveLength(4);
    const second = getQuote('BTC-PERP');
    expect(second?.time).toBe(NOW_OPEN + PERP_QUOTE_POLL_MS);
    expect(second?.price).not.toBe(first?.price);

    // ETH is no longer read: after a few seconds only BTC is refreshed.
    vi.setSystemTime(NOW_OPEN + 20_000);
    getQuote('BTC-PERP');
    await poll();
    expect(quoteRequests().slice(4)).toEqual(['/fapi/v1/klines?symbol=BTCUSDT&interval=1d&limit=2']);
  });

  it('does not ask Yahoo Finance about a perpetual, nor Binance about a spot symbol', async () => {
    getQuote('BTC-PERP');
    getQuote('BTCUSD');
    await poll();
    const yahoo = fake.requests.filter((path) => !path.startsWith('/fapi/'));
    expect(yahoo).toHaveLength(1);
    expect(yahoo[0]).toContain('BTC-USD');
    expect(yahoo[0]).not.toContain('USDT');
    expect(binanceRequests().every((path) => path.includes('symbol=BTCUSDT'))).toBe(true);
    expect(getQuote('BTCUSD')?.price).toBeGreaterThan(0);
    expect(getQuote('BTC-PERP')?.price).toBeGreaterThan(0);
  });

  it('draws the sparkline from the last 24 hours, ending at the latest price', async () => {
    expect(getSparkline('BTC-PERP')).toEqual([]);
    getQuote('BTC-PERP');
    await poll();
    expect(binanceRequests()).toContain('/fapi/v1/klines?symbol=BTCUSDT&interval=15m&limit=96');
    const spark = getSparkline('BTC-PERP', 24);
    expect(spark).toHaveLength(24);
    expect(spark[spark.length - 1]).toBe(getQuote('BTC-PERP')?.price);
    expect(getSparkline('BTC-PERP', 500)).toHaveLength(96);
    // The 24 hours are not fetched again with every quote.
    vi.setSystemTime(NOW_OPEN + PERP_QUOTE_POLL_MS);
    getQuote('BTC-PERP');
    await poll();
    expect(binanceRequests().filter((path) => path.includes('interval=15m'))).toHaveLength(1);
  });

  it('keeps the last quote and backs off while Binance is failing, then recovers on retry', async () => {
    getQuote('BTC-PERP');
    getQuote('ETH-PERP');
    await poll();
    const price = getQuote('BTC-PERP')?.price;

    fake.failWith('rate-limit', 'binance');
    vi.setSystemTime(NOW_OPEN + 3_000);
    getQuote('BTC-PERP');
    getQuote('ETH-PERP');
    await poll();
    expect(getDataStatus('binance')).toMatchObject({ state: 'error', lastSuccessAt: NOW_OPEN });
    expect(getQuote('BTC-PERP')?.price).toBe(price);

    // Rate limited: nothing is asked for a while, however often the quotes are read.
    const asked = fake.requests.length;
    for (const later of [6_000, 12_000, 24_000]) {
      vi.setSystemTime(NOW_OPEN + later);
      getQuote('BTC-PERP');
      getQuote('ETH-PERP');
      await poll();
    }
    expect(fake.requests).toHaveLength(asked);

    fake.failWith(null);
    retryQuotesNow();
    getQuote('BTC-PERP');
    await poll();
    expect(getDataStatus('binance').state).toBe('ok');
    expect(getQuote('BTC-PERP')?.time).toBe(NOW_OPEN + 24_000);
  });
});

describe('perpetual statistics', () => {
  it('derives the 52-week range, performance and volatility from a year of daily bars', async () => {
    const stats = await fetchStats('BTC-PERP');
    const daily = fakeCandles('BTC-PERP', '1D', 366);
    expect(fake.requests).toEqual(['/fapi/v1/klines?symbol=BTCUSDT&interval=1d&limit=366']);
    expect(stats.symbol).toBe('BTC-PERP');
    expect(stats.week52High).toBe(Math.max(...daily.map((bar) => bar.high)));
    expect(stats.week52Low).toBe(Math.min(...daily.map((bar) => bar.low)));
    expect(stats.marketCap).toBeNull();
    expect(stats.avgVolume).toBeGreaterThan(0);
    expect(stats.volatility30d).toBeGreaterThan(0);
    const last = daily[daily.length - 1].close;
    expect(stats.perf.w1).toBeCloseTo(((last - daily[daily.length - 8].close) / daily[daily.length - 8].close) * 100, 6);
    expect(stats.perf.y1).toBeCloseTo(((last - daily[0].close) / daily[0].close) * 100, 6);
  });
});

describe('getPerpInfo', () => {
  it('is null until Binance has answered, then carries mark price, index price and funding', async () => {
    expect(getPerpInfo('BTC-PERP')).toBeNull();
    await poll();
    const info = getPerpInfo('btc-perp');
    expect(fake.requests).toEqual(['/fapi/v1/premiumIndex?symbol=BTCUSDT']);
    expect(info).toMatchObject({ symbol: 'BTC-PERP', fundingRate: FAKE_FUNDING_RATE, time: NOW_OPEN });
    expect(info?.markPrice).toBeGreaterThan(0);
    expect(info?.indexPrice).toBeGreaterThan(info?.markPrice ?? Infinity);
    expect(info?.nextFundingTime).toBe(Date.UTC(2026, 11, 11, 0, 0, 0));
    expect(Object.isFrozen(info)).toBe(true);
  });

  it('keeps the same object until a figure changes, and refreshes every few seconds', async () => {
    getPerpInfo('BTC-PERP');
    await poll();
    const first = getPerpInfo('BTC-PERP');

    vi.setSystemTime(NOW_OPEN + 1_000);
    getPerpInfo('BTC-PERP');
    await poll();
    expect(fake.requests).toHaveLength(1);
    expect(getPerpInfo('BTC-PERP')).toBe(first);

    vi.setSystemTime(NOW_OPEN + PERP_INFO_POLL_MS);
    getPerpInfo('BTC-PERP');
    await poll();
    expect(fake.requests).toHaveLength(2);
    const second = getPerpInfo('BTC-PERP');
    expect(second).not.toBe(first);
    expect(second?.markPrice).not.toBe(first?.markPrice);
  });

  it('answers null for anything that is not a perpetual, without a request, and throws for unknown symbols', async () => {
    expect(getPerpInfo('BTCUSD')).toBeNull();
    expect(getPerpInfo('AAPL')).toBeNull();
    await poll();
    expect(fake.requests).toEqual([]);
    expect(() => getPerpInfo('NOPE')).toThrow(/NOPE/);
  });

  it('keeps the last figures when a refresh fails', async () => {
    getPerpInfo('ETH-PERP');
    await poll();
    const first = getPerpInfo('ETH-PERP');
    fake.failWith('network', 'binance');
    vi.setSystemTime(NOW_OPEN + PERP_INFO_POLL_MS);
    getPerpInfo('ETH-PERP');
    await poll();
    expect(getPerpInfo('ETH-PERP')).toBe(first);
    expect(getDataStatus('binance').state).toBe('error');
  });
});
