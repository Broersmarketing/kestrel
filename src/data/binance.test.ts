import {
  KLINE_LIMIT,
  fundingHistoryPath,
  klinesPath,
  openInterestChange,
  openInterestHistoryPath,
  parseFundingHistory,
  parseKlines,
  parseLongShort,
  parseOpenInterest,
  parsePremiumIndex,
  parseTakerVolume,
  parseTicker24h,
  premiumIndexPath,
  takerVolumePath,
} from './binance';

describe('klinesPath', () => {
  it('asks for the latest bars when no time is given', () => {
    expect(klinesPath('BTCUSDT', '1D', { limit: 2 })).toBe('/fapi/v1/klines?symbol=BTCUSDT&interval=1d&limit=2');
    expect(klinesPath('ETHUSDT', '1W', { limit: 10 })).toBe('/fapi/v1/klines?symbol=ETHUSDT&interval=1w&limit=10');
  });

  it('carries the window and keeps the limit inside what the API accepts', () => {
    expect(klinesPath('BTCUSDT', '1m', { startTime: 1000.7, limit: 5 })).toBe('/fapi/v1/klines?symbol=BTCUSDT&interval=1m&startTime=1000&limit=5');
    expect(klinesPath('BTCUSDT', '4h', { endTime: 2000, limit: 99_999 })).toBe(`/fapi/v1/klines?symbol=BTCUSDT&interval=4h&endTime=2000&limit=${KLINE_LIMIT}`);
    expect(klinesPath('BTCUSDT', '15m', { startTime: -5, endTime: 9, limit: 0 })).toBe('/fapi/v1/klines?symbol=BTCUSDT&interval=15m&startTime=0&endTime=9&limit=1');
  });
});

describe('parseKlines', () => {
  // Two rows as the API returns them: numbers as decimal strings, base-asset volume in column 5.
  const rows = [
    [1796860800000, '50403.80', '50403.90', '46666.60', '46903.50', '299018.745', 1796947199999, '14388882502.32390', 7163545, '148679.653', '7155657179.45670', '0'],
    [1796947200000, '46903.60', '47470.50', '46176.80', '46722.80', '121599.780', 1797033599999, '5687172473.95940', 3092529, '62480.658', '2922906111.74200', '0'],
  ];

  it('turns rows into candles', () => {
    expect(parseKlines(rows, 1)).toEqual([
      { time: 1796860800000, open: 50403.8, high: 50403.9, low: 46666.6, close: 46903.5, volume: 299018.745 },
      { time: 1796947200000, open: 46903.6, high: 47470.5, low: 46176.8, close: 46722.8, volume: 121599.78 },
    ]);
  });

  it('skips malformed, non-positive, repeated and out-of-order rows', () => {
    const parsed = parseKlines([rows[0], ['x'], null, [1796860800000, '1', '1', '1', '1', '1'], [1796900000000, '0', '5', '1', '2', '3'], rows[1], rows[0]], 1);
    expect(parsed.map((candle) => candle.time)).toEqual([1796860800000, 1796947200000]);
  });

  it('keeps high and low around open and close, and never reports a negative volume', () => {
    const [candle] = parseKlines([[1000, '10.004', '10.001', '10.009', '10.006', '-4']], 2);
    expect(candle).toEqual({ time: 1000, open: 10, high: 10.01, low: 10, close: 10.01, volume: 0 });
  });

  it('answers anything that is not a klines array with no bars', () => {
    expect(parseKlines({ code: -1121, msg: 'Invalid symbol.' }, 2)).toEqual([]);
    expect(parseKlines(null, 2)).toEqual([]);
  });
});

describe('premium index', () => {
  it('builds the request path', () => {
    expect(premiumIndexPath('BTCUSDT')).toBe('/fapi/v1/premiumIndex?symbol=BTCUSDT');
  });

  it('reads mark price, index price and funding', () => {
    const json = {
      symbol: 'BTCUSDT',
      markPrice: '46726.44235507',
      indexPrice: '46745.47869565',
      estimatedSettlePrice: '46753.24852087',
      lastFundingRate: '-0.00001286',
      interestRate: '0.00010000',
      nextFundingTime: 1797004800000,
      time: 1796993950001,
    };
    expect(parsePremiumIndex(json, 'BTC-PERP')).toEqual({
      symbol: 'BTC-PERP',
      markPrice: 46726.44235507,
      indexPrice: 46745.47869565,
      fundingRate: -0.00001286,
      nextFundingTime: 1797004800000,
      time: 1796993950001,
    });
  });

  it('is null without a usable mark price, and tolerates missing funding fields', () => {
    expect(parsePremiumIndex({ symbol: 'BTCUSDT', markPrice: '0' }, 'BTC-PERP')).toBeNull();
    expect(parsePremiumIndex([], 'BTC-PERP')).toBeNull();
    expect(parsePremiumIndex(null, 'BTC-PERP')).toBeNull();
    const partial = parsePremiumIndex({ markPrice: '10.5', nextFundingTime: 0, time: 5 }, 'X-PERP');
    expect(partial).toMatchObject({ markPrice: 10.5, nextFundingTime: null, time: 5 });
    expect(partial?.indexPrice).toBeNaN();
    expect(partial?.fundingRate).toBeNaN();
  });
});

describe('market statistics', () => {
  const HOUR = 3_600_000;

  it('builds request paths for the statistics endpoints', () => {
    expect(openInterestHistoryPath('BTCUSDT')).toBe('/futures/data/openInterestHist?symbol=BTCUSDT&period=1h&limit=25');
    expect(takerVolumePath('ETHUSDT')).toBe('/futures/data/takerlongshortRatio?symbol=ETHUSDT&period=1h&limit=24');
    expect(fundingHistoryPath('BTCUSDT', 1000.9)).toBe('/fapi/v1/fundingRate?symbol=BTCUSDT&startTime=1000&limit=1000');
  });

  it('reads turnover and trade count from the 24-hour ticker', () => {
    expect(parseTicker24h({ quoteVolume: '8767967263.35', count: 4160169 })).toEqual({ quoteVolume: 8767967263.35, trades: 4160169 });
    expect(parseTicker24h({ quoteVolume: 'x', count: 5 })).toEqual({ quoteVolume: null, trades: 5 });
    expect(parseTicker24h({ code: -1121, msg: 'Invalid symbol.' })).toBeNull();
    expect(parseTicker24h([])).toBeNull();
  });

  it('reads open interest and works out its change against the reading closest to a day ago', () => {
    expect(parseOpenInterest({ symbol: 'BTCUSDT', openInterest: '104539.542', time: 1 })).toBe(104539.542);
    expect(parseOpenInterest({ openInterest: '-1' })).toBeNull();
    const now = 100 * HOUR + 10 * 60_000;
    const history = [
      { sumOpenInterest: '50', timestamp: 75 * HOUR },
      { sumOpenInterest: '80', timestamp: 76 * HOUR },
      { sumOpenInterest: '90', timestamp: 77 * HOUR },
      { sumOpenInterest: 'bad', timestamp: 76 * HOUR + 1 },
    ];
    expect(openInterestChange(history, 100, now)).toBeCloseTo(25);
    // Nothing within four hours of a day ago: no change rather than a misleading one.
    expect(openInterestChange([{ sumOpenInterest: '80', timestamp: 90 * HOUR }], 100, now)).toBeNull();
    expect(openInterestChange(null, 100, now)).toBeNull();
  });

  it('takes the newest long/short split', () => {
    const rows = [
      { longAccount: '0.6706', shortAccount: '0.3294', longShortRatio: '2.0358', timestamp: 2 },
      { longAccount: '0.5', shortAccount: '0.5', longShortRatio: '1', timestamp: 1 },
      { longAccount: 'x', shortAccount: '0.5', timestamp: 3 },
    ];
    expect(parseLongShort(rows)).toEqual({ long: 0.6706, short: 0.3294, ratio: 2.0358, time: 2 });
    expect(parseLongShort([{ longAccount: '0.6', shortAccount: '0.4', timestamp: 1 }])?.ratio).toBeCloseTo(1.5);
    expect(parseLongShort([])).toBeNull();
    expect(parseLongShort({})).toBeNull();
  });

  it('sums taker volume over every period', () => {
    const rows = [
      { buyVol: '3983.7410', sellVol: '4214.4870' },
      { buyVol: '5748.2840', sellVol: '9774.9700' },
      { buyVol: 'nope', sellVol: '1' },
    ];
    const result = parseTakerVolume(rows);
    expect(result?.buyVolume).toBeCloseTo(9732.025);
    expect(result?.sellVolume).toBeCloseTo(13989.457);
    expect(result?.ratio).toBeCloseTo(9732.025 / 13989.457);
    expect(parseTakerVolume([{ buyVol: '1', sellVol: '0' }])).toBeNull();
    expect(parseTakerVolume([])).toBeNull();
  });

  it('lists settled funding payments oldest first without repeats', () => {
    const rows = [
      { fundingTime: 1797235200004, fundingRate: '0.00001701' },
      { fundingTime: 1797177600000, fundingRate: '-0.00000560' },
      { fundingTime: 1797177600000, fundingRate: '-0.00000560' },
      { fundingTime: 'x', fundingRate: '0.1' },
    ];
    expect(parseFundingHistory(rows)).toEqual([
      { time: 1797177600000, rate: -0.0000056 },
      { time: 1797235200004, rate: 0.00001701 },
    ]);
    expect(parseFundingHistory({ msg: 'error' })).toEqual([]);
  });
});
