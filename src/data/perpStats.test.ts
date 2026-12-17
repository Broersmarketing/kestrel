import { PERP_STATS_FAST_MS, getPerpMarketStats, runTasksNow } from './index';
import { FAKE_FUNDING_RATES, FAKE_OPEN_INTEREST, FAKE_TRADES_24H, NOW_OPEN, installFakeSources } from './testing';
import type { FakeSources } from './testing';

const MINUTE = 60_000;
let fake: FakeSources;

async function poll(): Promise<void> {
  runTasksNow();
  for (let i = 0; i < 30; i += 1) await Promise.resolve();
}

const paths = (): string[] => fake.requests.map((path) => path.split('?')[0]);

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(NOW_OPEN);
  fake = installFakeSources();
});

afterEach(() => {
  fake.uninstall();
  vi.useRealTimers();
});

describe('getPerpMarketStats', () => {
  it('is null until every figure has answered once, then carries them all', async () => {
    expect(getPerpMarketStats('BTC-PERP')).toBeNull();
    await poll();
    expect(paths().sort()).toEqual(
      [
        '/fapi/v1/fundingRate',
        '/fapi/v1/openInterest',
        '/fapi/v1/ticker/24hr',
        '/futures/data/globalLongShortAccountRatio',
        '/futures/data/openInterestHist',
        '/futures/data/takerlongshortRatio',
        '/futures/data/topLongShortPositionRatio',
      ].sort(),
    );
    expect(fake.requests.every((path) => path.includes('symbol=BTCUSDT'))).toBe(true);

    const stats = getPerpMarketStats('btc-perp');
    expect(stats).toMatchObject({
      symbol: 'BTC-PERP',
      trades24h: FAKE_TRADES_24H,
      openInterest: FAKE_OPEN_INTEREST,
      accounts: { long: 0.6, short: 0.4, ratio: 1.5 },
      topTraders: { long: 0.4, short: 0.6 },
      takerBuySell: { ratio: 1.25 },
    });
    expect(stats?.quoteVolume24h).toBeGreaterThan(0);
    expect(stats?.openInterestChange24h).toBeCloseTo(25);
    // A week of payments every 8 hours.
    expect(stats?.fundingHistory.length).toBeGreaterThanOrEqual(20);
    expect(stats?.fundingHistory.map((payment) => payment.rate)).toEqual(expect.arrayContaining([...FAKE_FUNDING_RATES]));
    expect(Object.isFrozen(stats)).toBe(true);
  });

  it('refreshes each figure on its own schedule and keeps the same object while nothing changed', async () => {
    getPerpMarketStats('ETH-PERP');
    await poll();
    const first = getPerpMarketStats('ETH-PERP');
    expect(fake.requests).toHaveLength(7);

    vi.setSystemTime(NOW_OPEN + 1_000);
    getPerpMarketStats('ETH-PERP');
    await poll();
    expect(fake.requests).toHaveLength(7);

    vi.setSystemTime(NOW_OPEN + PERP_STATS_FAST_MS);
    getPerpMarketStats('ETH-PERP');
    await poll();
    expect(paths().slice(7).sort()).toEqual(['/fapi/v1/openInterest', '/fapi/v1/ticker/24hr']);

    vi.setSystemTime(NOW_OPEN + MINUTE);
    getPerpMarketStats('ETH-PERP');
    await poll();
    expect(paths().slice(9).sort()).toEqual([
      '/fapi/v1/openInterest',
      '/fapi/v1/ticker/24hr',
      '/futures/data/globalLongShortAccountRatio',
      '/futures/data/topLongShortPositionRatio',
    ]);
    // The fake's turnover follows the price, which moved: a new object.
    expect(getPerpMarketStats('ETH-PERP')).not.toBe(first);
  });

  it('stops asking about a contract nobody reads any more', async () => {
    getPerpMarketStats('SOL-PERP');
    await poll();
    vi.setSystemTime(NOW_OPEN + MINUTE);
    await poll();
    expect(fake.requests).toHaveLength(7);
  });

  it('answers null for anything that is not a perpetual, without a request, and throws for unknown symbols', async () => {
    expect(getPerpMarketStats('BTCUSDT')).toBeNull();
    expect(getPerpMarketStats('ETHUSDT')).toBeNull();
    await poll();
    expect(fake.requests).toEqual([]);
    expect(() => getPerpMarketStats('NOPE')).toThrow(/NOPE/);
  });

  it('settles with empty figures when Binance cannot be reached, and keeps earlier figures on a failed refresh', async () => {
    fake.failWith('network', 'binance');
    getPerpMarketStats('BTC-PERP');
    await poll();
    expect(getPerpMarketStats('BTC-PERP')).toMatchObject({ openInterest: null, accounts: null, fundingHistory: [] });

    fake.uninstall();
    fake = installFakeSources();
    getPerpMarketStats('BTC-PERP');
    await poll();
    const loaded = getPerpMarketStats('BTC-PERP');
    expect(loaded?.openInterest).toBe(FAKE_OPEN_INTEREST);

    fake.failWith('server', 'binance');
    vi.setSystemTime(NOW_OPEN + 5 * MINUTE);
    getPerpMarketStats('BTC-PERP');
    await poll();
    expect(getPerpMarketStats('BTC-PERP')?.openInterest).toBe(FAKE_OPEN_INTEREST);
    expect(getPerpMarketStats('BTC-PERP')?.fundingHistory).toEqual(loaded?.fundingHistory);
  });
});
