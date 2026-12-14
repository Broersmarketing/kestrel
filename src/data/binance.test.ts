import { KLINE_LIMIT, klinesPath, parseKlines, parsePremiumIndex, premiumIndexPath } from './binance';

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
