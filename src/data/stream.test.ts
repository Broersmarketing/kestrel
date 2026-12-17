import type { Candle } from '../types';
import { parseStreamMessage } from './binance';
import {
  fetchCandles,
  getCandles,
  getDataSource,
  getDataStatus,
  getLiveCandle,
  getMarketDataVersion,
  getPerpInfo,
  getQuote,
  isStreamLive,
  listDataSources,
  runTasksNow,
  subscribeDataSources,
} from './index';
import { FAKE_FUNDING_RATE, NOW_OPEN, fakeCandles, installFakeSources, installFakeStream } from './testing';
import type { FakeSocket, FakeSources, FakeStream } from './testing';

const HEARTBEAT = 'btcusdt@markPrice@1s';
let fake: FakeSources;
let stream: FakeStream;
let now = NOW_OPEN;

async function settle(): Promise<void> {
  for (let i = 0; i < 30; i += 1) await Promise.resolve();
}

async function poll(): Promise<void> {
  runTasksNow();
  await settle();
}

/** Moves the clock; nothing runs by itself. */
function advance(ms: number): void {
  now += ms;
  vi.setSystemTime(now);
}

const requestsFor = (part: string): string[] => fake.requests.filter((path) => path.includes(part));

/** Wants the BTC-PERP quote, lets the app connect, accepts, and delivers a first message. */
async function connect(): Promise<FakeSocket> {
  getQuote('BTC-PERP');
  await poll();
  const socket = stream.socket();
  socket.accept();
  socket.pushMarkPrice('BTC-PERP');
  await settle();
  return socket;
}

function todayBar(symbol: string): Candle {
  return fakeCandles(symbol, '1D', 1)[0];
}

beforeEach(() => {
  now = NOW_OPEN;
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(now);
  fake = installFakeSources();
  stream = installFakeStream();
});

afterEach(() => {
  stream.uninstall();
  fake.uninstall();
  vi.useRealTimers();
});

describe('stream messages', () => {
  it('reads a candlestick event, wrapped or bare', () => {
    const data = { e: 'kline', E: 1, s: 'BTCUSDT', k: { t: 60_000, T: 119_999, s: 'BTCUSDT', i: '1m', o: '10', c: '11.5', h: '12', l: '9', v: '3.5', x: true } };
    const expected = { type: 'kline', ticker: 'BTCUSDT', interval: '1m', closed: true, candle: { time: 60_000, open: 10, high: 12, low: 9, close: 11.5, volume: 3.5 } };
    expect(parseStreamMessage({ stream: 'btcusdt@kline_1m', data })).toEqual(expected);
    expect(parseStreamMessage(data)).toEqual(expected);
    expect(parseStreamMessage({ ...data, k: { ...data.k, i: '1d' } })).toMatchObject({ interval: '1D' });
  });

  it('reads a mark-price event', () => {
    expect(parseStreamMessage({ e: 'markPriceUpdate', E: 5_000, s: 'ETHUSDT', p: '2000.5', i: '2000.1', r: '0.0001', T: 9_000 })).toEqual({
      type: 'markPrice',
      ticker: 'ETHUSDT',
      markPrice: 2000.5,
      indexPrice: 2000.1,
      fundingRate: 0.0001,
      nextFundingTime: 9_000,
      time: 5_000,
    });
  });

  it('ignores replies, unknown events and malformed payloads', () => {
    expect(parseStreamMessage({ result: null, id: 1 })).toBeNull();
    expect(parseStreamMessage({ e: 'aggTrade', s: 'BTCUSDT', p: '1' })).toBeNull();
    expect(parseStreamMessage({ e: 'kline', s: 'BTCUSDT', k: { t: 0, i: '3m', o: '1', c: '1', h: '1', l: '1', v: '1' } })).toBeNull();
    expect(parseStreamMessage({ e: 'kline', s: 'BTCUSDT', k: { t: 0, i: '1m', o: '0', c: '1', h: '1', l: '1', v: '1' } })).toBeNull();
    expect(parseStreamMessage({ e: 'markPriceUpdate', s: 'BTCUSDT', p: 'x' })).toBeNull();
    expect(parseStreamMessage('text')).toBeNull();
    expect(parseStreamMessage(null)).toBeNull();
  });
});

describe('connection', () => {
  it('opens no socket for Yahoo Finance symbols', async () => {
    getQuote('AAPL');
    await poll();
    advance(1_000);
    await poll();
    expect(stream.sockets).toHaveLength(0);
  });

  it('connects when a contract is wanted and subscribes to its daily bar', async () => {
    getQuote('ETH-PERP');
    expect(stream.sockets).toHaveLength(0);
    await poll();
    const socket = stream.socket();
    expect(socket.url).toBe('wss://fstream.binance.com/market/stream');
    expect(socket.sent).toHaveLength(0);
    socket.accept();
    expect(socket.sent).toEqual([{ method: 'SUBSCRIBE', params: [HEARTBEAT, 'ethusdt@kline_1d'], id: expect.any(Number) }]);
  });

  it('is called real-time only once market data actually arrives', async () => {
    const changes = vi.fn();
    const stop = subscribeDataSources(changes);
    getQuote('BTC-PERP');
    await poll();
    const socket = stream.socket();
    expect(isStreamLive()).toBe(false);
    socket.accept();
    await settle(); // the subscribe request is acknowledged, but nothing has been delivered
    expect(isStreamLive()).toBe(false);
    expect(getDataSource('BTC-PERP')).toMatchObject({ kind: 'polled', label: 'Binance · 3 s refresh' });
    expect(changes).not.toHaveBeenCalled();

    socket.pushMarkPrice('BTC-PERP');
    expect(isStreamLive()).toBe(true);
    expect(changes).toHaveBeenCalledTimes(1);
    expect(getDataSource('BTC-PERP')).toMatchObject({ id: 'binance', kind: 'live', note: 'real-time', label: 'Binance · real-time' });
    expect(getDataSource('BTC-PERP')).toBe(getDataSource('ETH-PERP'));
    expect(getDataSource('BTC-PERP').description).toMatch(/streamed from the exchange/);
    // Only the futures stream delivers: Binance spot is still polled.
    expect(listDataSources().map((source) => source.kind)).toEqual(['polled', 'polled', 'live']);
    // Yahoo Finance is never described that way.
    expect(getDataSource('AAPL')).toMatchObject({ kind: 'polled', label: 'Yahoo Finance · 15 s refresh' });
    expect(getDataSource('BTCUSDT').kind).toBe('polled');
    stop();
  });

  it('goes back to the polled description when the connection is lost, and reconnects', async () => {
    const socket = await connect();
    expect(isStreamLive()).toBe(true);
    socket.drop();
    expect(isStreamLive()).toBe(false);
    expect(getDataSource('BTC-PERP')).toMatchObject({ kind: 'polled', label: 'Binance · 3 s refresh' });

    // First retry after a second.
    getQuote('BTC-PERP');
    await poll();
    expect(stream.sockets).toHaveLength(1);
    advance(1_000);
    getQuote('BTC-PERP');
    await poll();
    expect(stream.sockets).toHaveLength(2);

    // A second failure in a row waits longer.
    stream.socket().drop();
    advance(1_000);
    getQuote('BTC-PERP');
    await poll();
    expect(stream.sockets).toHaveLength(2);
    advance(1_000);
    getQuote('BTC-PERP');
    await poll();
    expect(stream.sockets).toHaveLength(3);

    const again = stream.socket();
    again.accept();
    expect(again.streams()).toEqual(['btcusdt@kline_1d', HEARTBEAT]);
    again.pushMarkPrice('BTC-PERP');
    expect(isStreamLive()).toBe(true);
  });

  it('stops calling a silent connection real-time, then replaces it', async () => {
    const socket = await connect();
    advance(4_000);
    getQuote('BTC-PERP');
    await poll();
    expect(isStreamLive()).toBe(true);
    advance(2_000);
    getQuote('BTC-PERP');
    await poll();
    expect(isStreamLive()).toBe(false);
    expect(getDataSource('BTC-PERP').kind).toBe('polled');
    expect(socket.closed).toBe(false);

    advance(10_000);
    getQuote('BTC-PERP');
    await poll();
    expect(socket.closed).toBe(true);
    expect(isStreamLive()).toBe(false);
  });

  it('gives up on a connection that never opens', async () => {
    getQuote('BTC-PERP');
    await poll();
    const socket = stream.socket();
    advance(11_000);
    getQuote('BTC-PERP');
    await poll();
    expect(socket.closed).toBe(true);
    expect(isStreamLive()).toBe(false);
  });

  it('unsubscribes what is no longer wanted and closes when nothing is', async () => {
    const socket = await connect();
    getQuote('ETH-PERP');
    await poll();
    expect(socket.streams()).toEqual(['btcusdt@kline_1d', HEARTBEAT, 'ethusdt@kline_1d']);

    for (let i = 0; i < 9; i += 1) {
      advance(1_000);
      getQuote('ETH-PERP');
      socket.pushMarkPrice('BTC-PERP');
      await poll();
    }
    expect(socket.streams()).toEqual([HEARTBEAT, 'ethusdt@kline_1d']);
    expect(socket.closed).toBe(false);

    for (let i = 0; i < 21; i += 1) {
      advance(1_000);
      socket.pushMarkPrice('BTC-PERP');
      await poll();
    }
    expect(socket.closed).toBe(true);
    expect(isStreamLive()).toBe(false);
    expect(stream.sockets).toHaveLength(1);
  });
});

describe('streamed quotes', () => {
  it('follow the pushed daily bar and keep the previous close from the request', async () => {
    const socket = await connect();
    const before = getQuote('BTC-PERP');
    expect(before).not.toBeNull();
    const today = todayBar('BTC-PERP');
    const price = today.close + 123;

    advance(400);
    socket.pushKline('BTC-PERP', '1D', { ...today, close: price, high: price + 10, volume: today.volume + 5 });
    const quote = getQuote('BTC-PERP');
    expect(quote).toMatchObject({
      price,
      bid: price,
      ask: price,
      time: now,
      prevClose: before?.prevClose,
      dayOpen: today.open,
      dayHigh: price + 10,
      dayLow: today.low,
      dayVolume: today.volume + 5,
    });
    expect(quote?.change).toBeCloseTo(price - (before?.prevClose ?? 0), 1);
  });

  it('are not created from the stream alone', async () => {
    fake.failWith('network', 'binance');
    getQuote('SOL-PERP');
    await poll();
    const socket = stream.socket();
    socket.accept();
    socket.pushKline('SOL-PERP', '1D', todayBar('SOL-PERP'));
    // No request has answered, so the previous close is unknown: no quote rather than a partial one.
    expect(getQuote('SOL-PERP')).toBeNull();
  });

  it('round prices like the request does', async () => {
    const socket = await connect();
    const today = todayBar('BTC-PERP');
    socket.pushKline('BTC-PERP', '1D', { ...today, close: today.close + 0.04 });
    expect(getQuote('BTC-PERP')?.price).toBe(today.close);
  });

  it('are not requested while the stream keeps them fresh, and are again once it stops', async () => {
    const socket = await connect();
    const quotePath = 'symbol=BTCUSDT&interval=1d&limit=2';
    expect(requestsFor(quotePath)).toHaveLength(1);

    for (let i = 0; i < 8; i += 1) {
      advance(1_000);
      socket.pushKline('BTC-PERP', '1D', todayBar('BTC-PERP'));
      getQuote('BTC-PERP');
      await poll();
    }
    expect(requestsFor(quotePath)).toHaveLength(1);

    // The stream stops delivering this contract: within a poll period the request is back.
    for (let i = 0; i < 4; i += 1) {
      advance(1_000);
      socket.pushMarkPrice('BTC-PERP');
      getQuote('BTC-PERP');
      await poll();
    }
    expect(requestsFor(quotePath).length).toBeGreaterThanOrEqual(2);
  });

  it('take the new reference close from a request when a new UTC day starts', async () => {
    const socket = await connect();
    const quotePath = 'symbol=BTCUSDT&interval=1d&limit=2';
    const before = getQuote('BTC-PERP');
    const today = todayBar('BTC-PERP');
    const asked = requestsFor(quotePath).length;

    socket.pushKline('BTC-PERP', '1D', { ...today, time: today.time + 86_400_000, open: 1, high: 1, low: 1, close: 1 });
    // The bar of a day the quote does not know yet is not applied to it.
    expect(getQuote('BTC-PERP')?.price).toBe(before?.price);
    await poll();
    expect(requestsFor(quotePath)).toHaveLength(asked + 1);
  });

  it('notify readers a few times a second at most', async () => {
    const socket = await connect();
    const today = todayBar('BTC-PERP');
    advance(1_000);
    const version = getMarketDataVersion();
    for (let i = 1; i <= 20; i += 1) socket.pushKline('BTC-PERP', '1D', { ...today, close: today.close + i });
    // The first change is announced at once; the rest wait for the next slot.
    expect(getMarketDataVersion()).toBe(version + 1);
    expect(getQuote('BTC-PERP')?.price).toBe(today.close + 20);
  });
});

describe('streamed bars', () => {
  it('replace the forming bar, append the next one and skip over a gap', async () => {
    const socket = await connect();
    await fetchCandles('BTC-PERP', '1m', { count: 50 });
    getLiveCandle('BTC-PERP', '1m');
    await poll();
    expect(socket.streams()).toContain('btcusdt@kline_1m');

    const last = getCandles('BTC-PERP', '1m', { count: 1 })[0];
    const count = getCandles('BTC-PERP', '1m', { count: 5000 }).length;
    advance(500);
    socket.pushKline('BTC-PERP', '1m', { ...last, close: last.close + 7, high: last.high + 9, volume: last.volume + 2 });
    expect(getCandles('BTC-PERP', '1m', { count: 1 })[0]).toEqual({ ...last, close: last.close + 7, high: last.high + 9, volume: last.volume + 2 });
    expect(getLiveCandle('BTC-PERP', '1m').close).toBe(last.close + 7);

    // The next minute starts.
    const next: Candle = { time: last.time + 60_000, open: last.close + 7, high: last.close + 8, low: last.close + 6, close: last.close + 8, volume: 1 };
    socket.pushKline('BTC-PERP', '1m', next);
    expect(getCandles('BTC-PERP', '1m', { count: 5000 })).toHaveLength(count + 1);
    expect(getLiveCandle('BTC-PERP', '1m')).toEqual(next);

    // The closing values of the bar before it arrive late.
    socket.pushKline('BTC-PERP', '1m', { ...last, close: last.close + 1 }, true);
    expect(getCandles('BTC-PERP', '1m', { count: 2 })[0].close).toBe(last.close + 1);

    // Bars are missing in between: nothing is appended, the bars are re-read instead.
    const tailRequests = requestsFor('interval=1m&startTime=').length;
    socket.pushKline('BTC-PERP', '1m', { ...next, time: next.time + 5 * 60_000 });
    expect(getCandles('BTC-PERP', '1m', { count: 5000 })).toHaveLength(count + 1);
    getLiveCandle('BTC-PERP', '1m');
    await poll();
    expect(requestsFor('interval=1m&startTime=')).toHaveLength(tailRequests + 1);
  });

  it('are re-read far less often while the stream delivers them', async () => {
    const socket = await connect();
    await fetchCandles('BTC-PERP', '1m', { count: 50 });
    getLiveCandle('BTC-PERP', '1m');
    await poll(); // subscribes; the connection is already live
    const tail = (): number => requestsFor('interval=1m&startTime=').length;
    for (let i = 0; i < 20; i += 1) {
      advance(1_000);
      socket.pushMarkPrice('BTC-PERP');
      socket.pushKline('BTC-PERP', '1m', fakeCandles('BTC-PERP', '1m', 1)[0]);
      getLiveCandle('BTC-PERP', '1m');
      await poll();
    }
    const streamed = tail();
    expect(streamed).toBeLessThanOrEqual(1);

    // Without the stream the bars are re-read every five seconds again.
    socket.drop();
    for (let i = 0; i < 20; i += 1) {
      advance(1_000);
      getLiveCandle('BTC-PERP', '1m');
      runTasksNow();
      await settle();
    }
    expect(tail() - streamed).toBeGreaterThanOrEqual(3);
  });
});

describe('streamed funding figures', () => {
  it('follow the pushed mark price and are not requested meanwhile', async () => {
    const socket = await connect();
    expect(getPerpInfo('ETH-PERP')).toBeNull();
    await poll();
    expect(socket.streams()).toContain('ethusdt@markPrice@1s');
    expect(requestsFor('premiumIndex?symbol=ETHUSDT')).toHaveLength(1);

    advance(1_000);
    socket.pushMarkPrice('ETH-PERP', { markPrice: 2500.25, indexPrice: 2499.75, fundingRate: 0.0002, nextFundingTime: now + 3_600_000 });
    const info = getPerpInfo('ETH-PERP');
    expect(info).toEqual({ symbol: 'ETH-PERP', markPrice: 2500.25, indexPrice: 2499.75, fundingRate: 0.0002, nextFundingTime: now + 3_600_000, time: now });
    expect(Object.isFrozen(info)).toBe(true);

    for (let i = 0; i < 10; i += 1) {
      advance(1_000);
      socket.pushMarkPrice('ETH-PERP', { markPrice: 2500.25, indexPrice: 2499.75, fundingRate: 0.0002, nextFundingTime: info?.nextFundingTime ?? 0 });
      getPerpInfo('ETH-PERP');
      await poll();
    }
    expect(requestsFor('premiumIndex?symbol=ETHUSDT')).toHaveLength(1);
    // Unchanged figures keep the object's identity.
    expect(getPerpInfo('ETH-PERP')).toBe(info);
  });

  it('ignore the heartbeat stream of a contract nobody reads', async () => {
    const socket = await connect();
    socket.pushMarkPrice('BTC-PERP', { markPrice: 1, fundingRate: FAKE_FUNDING_RATE });
    expect(requestsFor('premiumIndex')).toHaveLength(0);
    // Reading it now starts from nothing: the heartbeat was not kept.
    expect(getPerpInfo('BTC-PERP')).toBeNull();
  });
});

describe('source status', () => {
  it('stays ok while the stream delivers, even when a request fails', async () => {
    const socket = await connect();
    fake.failWith('network', 'binance');
    advance(3_000);
    socket.pushMarkPrice('BTC-PERP');
    await expect(fetchCandles('ETH-PERP', '1h', { count: 10 })).rejects.toMatchObject({ kind: 'network' });
    expect(getDataStatus('binance')).toMatchObject({ state: 'ok', lastSuccessAt: now });

    // Without the stream the same failure is reported.
    socket.drop();
    await expect(fetchCandles('ETH-PERP', '1h', { count: 10 })).rejects.toMatchObject({ kind: 'network' });
    expect(getDataStatus('binance').state).toBe('error');
  });

  it('recovers when the stream delivers again', async () => {
    fake.failWith('network', 'binance');
    getQuote('BTC-PERP');
    await poll();
    expect(getDataStatus('binance').state).toBe('error');
    const socket = stream.socket();
    socket.accept();
    socket.pushMarkPrice('BTC-PERP');
    expect(getDataStatus('binance').state).toBe('ok');
  });
});

describe('background tab', () => {
  function setHidden(hidden: boolean): void {
    Object.defineProperty(document, 'hidden', { configurable: true, get: () => hidden });
    document.dispatchEvent(new Event('visibilitychange'));
  }

  afterEach(() => {
    setHidden(false);
    vi.useRealTimers();
  });

  it('closes the connection after a while in the background, not at once', async () => {
    const socket = await connect();
    vi.useFakeTimers();
    vi.setSystemTime(now);
    setHidden(true);
    vi.advanceTimersByTime(14_000);
    expect(socket.closed).toBe(false);
    vi.advanceTimersByTime(2_000);
    expect(socket.closed).toBe(true);
    expect(isStreamLive()).toBe(false);
    expect(getDataSource('BTC-PERP').kind).toBe('polled');
  });

  it('keeps the connection when the tab comes back quickly', async () => {
    const socket = await connect();
    vi.useFakeTimers();
    vi.setSystemTime(now);
    setHidden(true);
    vi.advanceTimersByTime(5_000);
    setHidden(false);
    vi.advanceTimersByTime(20_000);
    expect(socket.closed).toBe(false);
  });

  it('starts no timer when there is no connection', () => {
    vi.useFakeTimers();
    setHidden(true);
    expect(vi.getTimerCount()).toBe(0);
  });
});
