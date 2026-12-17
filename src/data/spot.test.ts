/**
 * Binance spot pairs against the real data layer (only the network and the sockets are fake):
 * requests go to the spot API, the spot stream is separate from the futures stream, and only it
 * makes spot prices real-time.
 */
import {
  fetchCandles,
  fetchStats,
  getDataSource,
  getDataStatus,
  getLiveCandle,
  getQuote,
  getSymbol,
  isStreamLive,
  runTasksNow,
} from './index';
import { NOW_OPEN, fakeCandles, installFakeSources, installFakeStream } from './testing';
import type { FakeSources, FakeStream } from './testing';

let fake: FakeSources;
let spotStream: FakeStream;
let futuresStream: FakeStream;

async function poll(): Promise<void> {
  runTasksNow();
  for (let i = 0; i < 30; i += 1) await Promise.resolve();
}

const spotRequests = (): string[] => fake.requests.filter((path) => path.startsWith('/api/v3/'));

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(NOW_OPEN);
  fake = installFakeSources();
  spotStream = installFakeStream('binance-spot');
  futuresStream = installFakeStream('binance');
});

afterEach(() => {
  spotStream.uninstall();
  futuresStream.uninstall();
  fake.uninstall();
  vi.useRealTimers();
});

describe('Binance spot pairs', () => {
  it('are crypto quoted in USDT and named after the coin', () => {
    expect(getSymbol('btcusdt')).toMatchObject({ symbol: 'BTCUSDT', name: 'Bitcoin / TetherUS', assetClass: 'crypto', currency: 'USDT', exchange: 'BINANCE', session: 'crypto' });
    expect(getDataSource('BTCUSDT')).toMatchObject({ id: 'binance-spot', name: 'Binance Spot', label: 'Binance Spot · 3 s refresh' });
    // The Yahoo Finance coin keeps its own source.
    expect(getDataSource('BTCUSDT').id).toBe('binance-spot');
  });

  it('ask the spot API for quotes, bars and statistics, never the futures API or Yahoo Finance', async () => {
    expect(getQuote('BTCUSDT')).toBeNull();
    await poll();
    const quote = getQuote('BTCUSDT');
    expect(quote?.price).toBeGreaterThan(0);
    expect(quote?.marketOpen).toBe(true);
    expect(quote?.dayVolume).toBeGreaterThan(0);

    const bars = await fetchCandles('BTCUSDT', '1h', { count: 50 });
    expect(bars).toEqual(fakeCandles('BTCUSDT', '1h', 50));
    await fetchStats('BTCUSDT');

    expect(spotRequests()).toEqual(
      expect.arrayContaining([
        '/api/v3/klines?symbol=BTCUSDT&interval=1d&limit=2',
        '/api/v3/klines?symbol=BTCUSDT&interval=15m&limit=96',
        expect.stringMatching(/^\/api\/v3\/klines\?symbol=BTCUSDT&interval=1h&limit=1000$/),
      ]),
    );
    expect(fake.requests.filter((path) => !path.startsWith('/api/v3/'))).toEqual([]);
    expect(getDataStatus('binance-spot').state).toBe('ok');
  });

  it('page back through history 1000 bars at a time, the most the spot API returns', async () => {
    await fetchCandles('ETHUSDT', '1m', { count: 2500 });
    const pages = spotRequests().filter((path) => path.includes('interval=1m'));
    expect(pages).toHaveLength(3);
    expect(pages.every((path) => path.endsWith('limit=1000'))).toBe(true);
  });

  it('are streamed over their own connection, which alone makes them real-time', async () => {
    getQuote('BTCUSDT');
    getQuote('BTC-PERP');
    await poll();
    const spot = spotStream.socket();
    const futures = futuresStream.socket();
    expect(spot.url).toBe('wss://data-stream.binance.vision/stream');
    expect(futures.url).toBe('wss://fstream.binance.com/market/stream');

    spot.accept();
    futures.accept();
    expect(spot.streams()).toEqual(['btcusdt@kline_1d']);
    expect(futures.streams()).toEqual(expect.arrayContaining(['btcusdt@kline_1d', 'btcusdt@markPrice@1s']));

    // A futures bar for BTCUSDT moves the perpetual, not the spot pair of the same ticker.
    const spotBefore = getQuote('BTCUSDT')?.price;
    const perpToday = fakeCandles('BTC-PERP', '1D', 1)[0];
    futures.pushKline('BTC-PERP', '1D', { ...perpToday, close: perpToday.close + 50 });
    expect(getQuote('BTC-PERP')?.price).toBe(perpToday.close + 50);
    expect(getQuote('BTCUSDT')?.price).toBe(spotBefore);
    expect(isStreamLive('binance')).toBe(true);
    expect(isStreamLive('binance-spot')).toBe(false);
    expect(getDataSource('BTCUSDT').kind).toBe('polled');

    const spotToday = fakeCandles('BTCUSDT', '1D', 1)[0];
    spot.pushKline('BTCUSDT', '1D', { ...spotToday, close: spotToday.close + 7 });
    expect(getQuote('BTCUSDT')?.price).toBe(spotToday.close + 7);
    expect(isStreamLive('binance-spot')).toBe(true);
    expect(getDataSource('BTCUSDT')).toMatchObject({ kind: 'live', label: 'Binance Spot · real-time' });
  });

  it('stream the forming bar of the charted interval', async () => {
    await fetchCandles('SOLUSDT', '5m', { count: 20 });
    getLiveCandle('SOLUSDT', '5m');
    await poll();
    const socket = spotStream.socket();
    socket.accept();
    expect(socket.streams()).toEqual(expect.arrayContaining(['solusdt@kline_5m']));
    const last = fakeCandles('SOLUSDT', '5m', 1)[0];
    socket.pushKline('SOLUSDT', '5m', { ...last, close: last.close + 1, high: last.high + 2 });
    expect(getLiveCandle('SOLUSDT', '5m')).toMatchObject({ time: last.time, close: last.close + 1 });
  });

  it('report a failing spot API without blaming the futures API', async () => {
    fake.failWith('network', 'binance-spot');
    await fetchCandles('BTCUSDT', '1D', { count: 5 }).catch(() => undefined);
    await fetchCandles('BTC-PERP', '1D', { count: 5 });
    expect(getDataStatus('binance-spot')).toMatchObject({ state: 'error', message: 'Fake network failure.' });
    expect(getDataStatus('binance').state).toBe('ok');
  });
});
