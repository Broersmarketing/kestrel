import {
  dataSourcesOf,
  fetchCandles,
  getDataSource,
  getDataSourcesVersion,
  getLiveCandle,
  getQuote,
  getSymbol,
  isStreamLive,
  listDataSources,
  runTasksNow,
  searchWorldwide,
  subscribeDataSources,
} from './index';
import { NOW_OPEN, encodePricingMessage, installFakeSources, installFakeYahooStream } from './testing';
import type { FakeSources, FakeYahooSocket, FakeYahooStream } from './testing';
import { yahooStreamId } from './stream';
import { decodePricingMessage, float32Step } from './yahooStream';

let fake: FakeSources;
let stream: FakeYahooStream;
let now = NOW_OPEN;

async function settle(): Promise<void> {
  for (let i = 0; i < 30; i += 1) await Promise.resolve();
}

async function poll(): Promise<void> {
  runTasksNow();
  await settle();
}

function advance(ms: number): void {
  now += ms;
  vi.setSystemTime(now);
}

/** Wants the AAPL quote, waits for its first batch, lets the app connect, accepts and delivers a heartbeat. */
async function connect(): Promise<FakeYahooSocket> {
  getQuote('AAPL');
  await poll();
  await poll();
  const socket = stream.socket();
  socket.accept();
  socket.pushPrice('BTC-USD');
  await settle();
  return socket;
}

beforeEach(() => {
  now = NOW_OPEN;
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(now);
  fake = installFakeSources();
  stream = installFakeYahooStream();
});

afterEach(() => {
  stream.uninstall();
  fake.uninstall();
  vi.useRealTimers();
});

describe('decodePricingMessage', () => {
  it('reads a message as Yahoo Finance sends it', () => {
    // Captured from wss://streamer.finance.yahoo.com: NVDA before the US open.
    const message = decodePricingMessage('{"type":"pricing","message":"CgROVkRBFT0K/0IYkOiqzc5oKgNOTVMwCDgARcp/ALxlAOAjvNgBBPUCAOAjvP0Cyn8AvA=="}');
    expect(message).toMatchObject({ ticker: 'NVDA', marketHours: 'pre', dayVolume: null });
    expect(message?.price).toBeCloseTo(127.52, 2);
    expect(message?.time).toBe(Date.UTC(2026, 11, 14, 13, 54, 29));
  });

  it('round-trips every field the app reads', () => {
    const time = Date.UTC(2026, 11, 14, 15, 0, 1, 250);
    const decoded = decodePricingMessage(encodePricingMessage({ ticker: 'ASML.AS', price: 1221.2, time, marketHours: 1, dayVolume: 455_526 }));
    expect(decoded).toEqual({ ticker: 'ASML.AS', price: expect.closeTo(1221.2, 3), time, marketHours: 'regular', dayVolume: 455_526 });
  });

  it('says how exact a single-precision price is', () => {
    expect(float32Step(700_000)).toBe(0.0625);
    expect(float32Step(200)).toBe(2 ** -16);
    expect(float32Step(1)).toBe(2 ** -23);
    expect(float32Step(-3)).toBe(2 ** -22);
    expect(float32Step(0)).toBe(0);
    expect(float32Step(Number.NaN)).toBe(0);
    // A streamed price is within half a step of the real one.
    const real = 712_345.67;
    expect(Math.abs(Math.fround(real) - real)).toBeLessThanOrEqual(float32Step(real) / 2);
  });

  it('rejects anything that is not a usable price', () => {
    expect(decodePricingMessage('not json')).toBeNull();
    expect(decodePricingMessage('{"type":"other","message":"CgRBQVBM"}')).toBeNull();
    expect(decodePricingMessage('{"type":"pricing","message":"%%%"}')).toBeNull();
    // Only an id, no price or time.
    expect(decodePricingMessage('{"type":"pricing","message":"CgRBQVBM"}')).toBeNull();
    // Truncated in the middle of the price.
    expect(decodePricingMessage('{"type":"pricing","message":"CgRBQVBMFQAA"}')).toBeNull();
    expect(decodePricingMessage(42)).toBeNull();
  });
});

describe('Yahoo Finance stream', () => {
  it('subscribes to the symbols on screen plus round-the-clock heartbeats, under the ids the stream uses', async () => {
    getQuote('AAPL');
    getQuote('USDJPY');
    getQuote('SPX');
    await poll();
    const socket = stream.socket();
    expect(socket.url).toBe('wss://streamer.finance.yahoo.com/?version=2');
    socket.accept();
    expect(socket.ids()).toEqual(['AAPL', 'BTC-USD', 'ETH-USD', 'EURUSD=X', 'JPY=X', 'SOL-USD', '^GSPC']);
    expect(yahooStreamId('USDCAD=X')).toBe('CAD=X');
    expect(yahooStreamId('EURUSD=X')).toBe('EURUSD=X');
    expect(yahooStreamId('BRK-B')).toBe('BRK-B');
  });

  it('calls a US price real-time only once the stream delivered it, and never the exchanges abroad', async () => {
    const [asml] = await searchWorldwide('asml.as');
    expect(asml?.symbol).toBe('ASML.AS');
    expect(getDataSource('AAPL')).toMatchObject({ kind: 'polled', label: 'Yahoo Finance · 15 s refresh' });

    getQuote('AAPL');
    getQuote('SPX');
    await poll();
    const socket = stream.socket();
    socket.accept();
    expect(isStreamLive('yahoo')).toBe(false);
    socket.pushPrice('EURUSD');
    expect(isStreamLive('yahoo')).toBe(true);
    expect(listDataSources()[0].label).toBe('Yahoo Finance · real-time');
    expect(getDataSource('EURUSD')).toMatchObject({ kind: 'live', label: 'Yahoo Finance · real-time' });
    // The connection delivers, but nothing for these yet: a ticker the stream does not know is never sent.
    expect(getDataSource('AAPL').kind).toBe('polled');
    expect(getDataSource('SPX').kind).toBe('polled');
    socket.pushPrice('AAPL');
    socket.pushPrice('SPX');
    expect(getDataSource('AAPL')).toMatchObject({ kind: 'live', label: 'Yahoo Finance · real-time' });
    expect(getDataSource('SPX').kind).toBe('live');
    expect(dataSourcesOf(['AAPL', 'MSFT', 'ASML.AS']).map((source) => source.label)).toEqual([
      'Yahoo Finance · real-time',
      'Yahoo Finance · 15 s refresh',
      'Yahoo Finance · delayed',
    ]);
    // Delayed by the exchange, streamed or not.
    expect(getDataSource('ASML.AS')).toMatchObject({ kind: 'delayed', label: 'Yahoo Finance · delayed' });
    // Yahoo Finance has these two indices only 15 minutes late, on the stream too.
    expect(getDataSource('VIX').kind).toBe('delayed');
    expect(getDataSource('RUT').kind).toBe('delayed');

    // Quiet for longer than the live window: no longer real-time.
    advance(13_000);
    await poll();
    expect(isStreamLive('yahoo')).toBe(false);
    expect(getDataSource('AAPL').label).toBe('Yahoo Finance · 15 s refresh');
  });

  it('is not live on pre-market and after-hours prices, which the quotes do not use, but keeps the connection', async () => {
    getQuote('AAPL');
    await poll();
    const socket = stream.socket();
    socket.accept();
    socket.pushPrice('BTC-USD', { marketHours: 0 });
    socket.pushPrice('AAPL', { marketHours: 2 });
    expect(isStreamLive('yahoo')).toBe(false);
    expect(getDataSource('AAPL').kind).toBe('polled');
    expect(listDataSources()[0].label).toBe('Yahoo Finance · 15 s refresh');

    // The socket delivers, so it is not replaced as silent, however long only those arrive.
    for (let i = 0; i < 4; i += 1) {
      advance(10_000);
      getQuote('AAPL');
      socket.pushPrice('AAPL', { marketHours: 2 });
      await poll();
    }
    expect(socket.closed).toBe(false);
    expect(isStreamLive('yahoo')).toBe(false);

    socket.pushPrice('AAPL');
    expect(isStreamLive('yahoo')).toBe(true);
    expect(getDataSource('AAPL').kind).toBe('live');
  });

  it('reports a symbol turning real-time, and back once it is no longer subscribed, while the connection stays live', async () => {
    const socket = await connect();
    let reports = 0;
    const stop = subscribeDataSources(() => {
      reports += 1;
    });
    const connected = getDataSourcesVersion();

    // The connection was live already: only AAPL's description changes.
    socket.pushPrice('AAPL');
    expect(isStreamLive('yahoo')).toBe(true);
    expect(reports).toBe(1);
    const streamed = getDataSourcesVersion();
    expect(streamed).not.toBe(connected);
    expect(dataSourcesOf(['AAPL']).map((source) => source.kind)).toEqual(['live']);

    // Its next prices change nothing.
    socket.pushPrice('AAPL');
    expect(reports).toBe(1);
    expect(getDataSourcesVersion()).toBe(streamed);

    // Only MSFT is read from here on: AAPL is unsubscribed, and says so.
    for (let i = 0; i < 4; i += 1) {
      advance(3_000);
      getQuote('MSFT');
      socket.pushPrice('BTC-USD');
      await poll();
    }
    expect(socket.ids()).not.toContain('AAPL');
    expect(isStreamLive('yahoo')).toBe(true);
    expect(reports).toBe(2);
    expect(getDataSourcesVersion()).not.toBe(streamed);
    expect(getDataSource('AAPL').kind).toBe('polled');
    stop();
  });

  it('never calls a ticker it does not know real-time', async () => {
    const socket = await connect();
    socket.pushPrice('AAPL');
    expect(listDataSources()[0].kind).toBe('live');
    expect(getDataSource('NOPE')).toMatchObject({ id: 'yahoo', kind: 'polled', label: 'Yahoo Finance · 15 s refresh' });
  });

  it('starts over after a reconnect: each symbol proves itself again', async () => {
    const socket = await connect();
    socket.pushPrice('AAPL');
    expect(getDataSource('AAPL').kind).toBe('live');
    socket.drop();
    expect(getDataSource('AAPL').kind).toBe('polled');
    advance(2_000);
    getQuote('AAPL');
    await poll();
    const next = stream.socket();
    expect(next).not.toBe(socket);
    next.accept();
    next.pushPrice('BTC-USD');
    expect(getDataSource('AAPL').kind).toBe('polled');
    next.pushPrice('AAPL');
    expect(getDataSource('AAPL').kind).toBe('live');
  });

  it('moves the quote with each regular-hours price and ignores pre-market and after-hours prices', async () => {
    const socket = await connect();
    const before = getQuote('AAPL');
    expect(before).not.toBeNull();
    const price = Math.round((before!.price + 1.23) * 100) / 100;

    advance(1_000);
    socket.pushPrice('AAPL', { price, time: now });
    expect(getQuote('AAPL')).toMatchObject({ price, time: now, change: Math.round((price - before!.prevClose) * 100) / 100 });

    socket.pushPrice('AAPL', { price: price + 5, time: now + 1, marketHours: 2 });
    socket.pushPrice('AAPL', { price: price + 5, time: now + 2, marketHours: 0 });
    expect(getQuote('AAPL')?.price).toBe(price);

    // An older price than the one shown is ignored too.
    socket.pushPrice('AAPL', { price: price - 3, time: now - 5_000 });
    expect(getQuote('AAPL')?.price).toBe(price);

    // The next batch keeps the streamed price: it is newer than the batch's last point.
    advance(16_000);
    await poll();
    expect(getQuote('AAPL')?.price).toBe(price);
  });

  it('takes a streamed price within one float step of the one shown as that same price', async () => {
    const socket = await connect();
    advance(1_000);
    socket.pushPrice('AAPL', { price: 700_000, time: now });
    expect(getQuote('AAPL')?.price).toBe(700_000);
    // 700000.04 arrives as 700000.0625: no move, and not 700000.06.
    advance(1_000);
    socket.pushPrice('AAPL', { price: 700_000.04, time: now });
    expect(getQuote('AAPL')).toMatchObject({ price: 700_000, time: now });
    // A move larger than the step is a move.
    advance(1_000);
    socket.pushPrice('AAPL', { price: 700_001.5, time: now });
    expect(getQuote('AAPL')?.price).toBe(700_001.5);
  });

  it('finds the instrument behind a currency pair against the dollar by the stream id', async () => {
    getQuote('USDJPY');
    const socket = await connect();
    const price = 151.234;
    socket.pushPrice('USDJPY', { price, time: now });
    expect(getQuote('USDJPY')?.price).toBe(price);
  });

  it('asks for a new batch when a price belongs to a session after the one the quote describes', async () => {
    const socket = await connect();
    const sparks = (): number => fake.requests.filter((path) => path.startsWith('/v8/finance/spark')).length;
    const asked = sparks();
    const quote = getQuote('AAPL')!;
    // Far past this session's end: the next trading day.
    socket.pushPrice('AAPL', { price: quote.price + 10, time: now + 24 * 3_600_000 });
    expect(getQuote('AAPL')?.price).toBe(quote.price);
    await poll();
    expect(sparks()).toBe(asked + 1);
  });

  it('folds the streamed price into the forming chart bar', async () => {
    const socket = await connect();
    await fetchCandles('AAPL', '5m');
    const bar = getLiveCandle('AAPL', '5m');
    const price = Math.round((bar.high + 2) * 100) / 100;
    socket.pushPrice('AAPL', { price, time: Math.max(now, bar.time) });
    expect(getLiveCandle('AAPL', '5m')).toMatchObject({ close: price, high: price, open: bar.open });
  });

  it('describes a symbol found abroad as an instrument of its own exchange', async () => {
    await searchWorldwide('toyota');
    expect(getSymbol('7203.T')).toMatchObject({ exchange: 'TOKYO', session: 'jpx', currency: 'JPY', tradable: false, assetClass: 'stock' });
  });
});
