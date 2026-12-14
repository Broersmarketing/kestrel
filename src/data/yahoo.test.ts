import { DataError } from './transport';
import { chartPath, chartRangePath, parseChart, parseSpark, repairDailyForexCloses, sparkPath } from './yahoo';

const DAY = 86_400_000;

function chart(timestamps: number[], quote: Record<string, (number | null)[]>, meta: Record<string, unknown> = {}): unknown {
  return { chart: { result: [{ meta, timestamp: timestamps, indicators: { quote: [quote] } }], error: null } };
}

describe('request paths', () => {
  it('builds a windowed chart request in whole seconds with an encoded ticker', () => {
    expect(chartPath('^GSPC', '1h', 1_000_500, 2_000_100)).toBe('/v8/finance/chart/%5EGSPC?interval=1h&period1=1000&period2=2001&includePrePost=false&events=');
    expect(chartPath('EURUSD=X', '1W', -5, 0)).toContain('interval=1wk&period1=0&period2=1&');
  });

  it('builds range and spark requests', () => {
    expect(chartRangePath('BTC-USD', '1D', '1y')).toBe('/v8/finance/chart/BTC-USD?interval=1d&range=1y&includePrePost=false&events=');
    expect(sparkPath(['AAPL', '^NDX', 'EURUSD=X'])).toBe('/v8/finance/spark?symbols=AAPL,%5ENDX,EURUSD%3DX&range=1d&interval=5m');
  });
});

describe('parseChart', () => {
  it('turns columns into rounded candles and drops bars with gaps', () => {
    const t = Date.UTC(2026, 11, 10, 14, 30) / 1000;
    const json = chart([t, t + 300, t + 600], {
      open: [100.004, null, 101.5],
      high: [100.5, null, 102],
      low: [99.5, null, 101],
      close: [100.25, null, 101.749],
      volume: [1200, null, null],
    });
    expect(parseChart(json, '5m', 2).candles).toEqual([
      { time: t * 1000, open: 100, high: 100.5, low: 99.5, close: 100.25, volume: 1200 },
      { time: (t + 600) * 1000, open: 101.5, high: 102, low: 101, close: 101.75, volume: 0 },
    ]);
  });

  it('never lets high or low contradict open and close', () => {
    const json = chart([600], { open: [10], high: [9], low: [11], close: [12], volume: [1] });
    expect(parseChart(json, '5m', 2).candles[0]).toMatchObject({ high: 12, low: 10 });
  });

  it('labels daily bars with the exchange-local date and weekly bars with their Monday', () => {
    // Session opens 14:30 UTC on Thursday 10 December 2026 (09:30 in New York).
    const open = Date.UTC(2026, 11, 10, 14, 30) / 1000;
    const column = { open: [1], high: [2], low: [1], close: [2], volume: [5] };
    expect(parseChart(chart([open], column, { gmtoffset: -18000 }), '1D', 2).candles[0].time).toBe(Date.UTC(2026, 11, 10));
    expect(parseChart(chart([open], column, { gmtoffset: -18000 }), '1W', 2).candles[0].time).toBe(Date.UTC(2026, 11, 7));
    // A market east of UTC: the bar's UTC timestamp is still the previous day.
    const tokyo = Date.UTC(2026, 11, 9, 15, 0) / 1000;
    expect(parseChart(chart([tokyo], column, { gmtoffset: 32400 }), '1D', 2).candles[0].time).toBe(Date.UTC(2026, 11, 10));
  });

  it('merges a repeated daily bar instead of duplicating the date', () => {
    const open = Date.UTC(2026, 11, 10, 14, 30) / 1000;
    const json = chart([open, open + 3600], { open: [10, 10.5], high: [11, 12], low: [9, 10], close: [10.5, 11.5], volume: [100, 140] }, { gmtoffset: -18000 });
    expect(parseChart(json, '1D', 2).candles).toEqual([{ time: Date.UTC(2026, 11, 10), open: 10, high: 12, low: 9, close: 11.5, volume: 140 }]);
  });

  it('folds the trailing latest-trade point into the bar it belongs to', () => {
    const t = Date.UTC(2026, 11, 10, 15, 0) / 1000;
    const json = chart([t, t + 300, t + 300 + 137], { open: [10, 11, 11.4], high: [11, 11.5, 11.4], low: [10, 11, 11.4], close: [11, 11.2, 11.4], volume: [50, 60, 0] });
    const candles = parseChart(json, '5m', 2).candles;
    expect(candles).toHaveLength(2);
    expect(candles[1]).toEqual({ time: (t + 300) * 1000, open: 11, high: 11.5, low: 11, close: 11.4, volume: 60 });
  });

  it('starts a new bar on the grid when the latest trade is past the last bar', () => {
    const t = Date.UTC(2026, 11, 10, 15, 0) / 1000;
    const json = chart([t, t + 300 + 42], { open: [10, 10.6], high: [11, 10.6], low: [10, 10.6], close: [10.5, 10.6], volume: [50, 0] });
    const candles = parseChart(json, '5m', 2).candles;
    expect(candles.map((candle) => candle.time)).toEqual([t * 1000, (t + 300) * 1000]);
  });

  it('treats the closing print at the session end as part of the last bar', () => {
    const end = Date.UTC(2026, 11, 10, 21, 0) / 1000;
    const json = chart(
      [end - 300, end],
      { open: [10, 10.2], high: [10.3, 10.2], low: [9.9, 10.2], close: [10.1, 10.2], volume: [70, 0] },
      { currentTradingPeriod: { regular: { start: end - 23_400, end } } },
    );
    expect(parseChart(json, '5m', 2).candles).toEqual([{ time: (end - 300) * 1000, open: 10, high: 10.3, low: 9.9, close: 10.2, volume: 70 }]);
  });

  it('reads the metadata it needs and tolerates its absence', () => {
    const meta = parseChart(
      chart([], {}, { gmtoffset: -14400, regularMarketPrice: 12.5, regularMarketTime: 100, regularMarketDayHigh: 13, fiftyTwoWeekLow: 4, currentTradingPeriod: { regular: { start: 10, end: 20 } } }),
      '1D',
      2,
    ).meta;
    expect(meta).toMatchObject({ gmtoffset: -14400, regularMarketPrice: 12.5, regularMarketTime: 100_000, dayHigh: 13, dayLow: null, week52Low: 4, regularStart: 10_000, regularEnd: 20_000 });
    expect(parseChart({ chart: { result: [{}], error: null } }, '1D', 2)).toMatchObject({ candles: [], meta: { gmtoffset: 0, regularMarketPrice: null } });
  });

  it('returns no candles for "no data" and throws for other errors or junk', () => {
    expect(parseChart({ chart: { result: null, error: { code: 'Not Found', description: 'No data found, symbol may be delisted' } } }, '1D', 2).candles).toEqual([]);
    expect(parseChart({ chart: { result: null, error: null } }, '1D', 2).candles).toEqual([]);
    const tooOld = { chart: { result: null, error: { code: 'Unprocessable Entity', description: '1m data not available for startTime=1' } } };
    expect(() => parseChart(tooOld, '1m', 2)).toThrow(DataError);
    expect(() => parseChart('<html>', '1D', 2)).toThrow(DataError);
    expect(DAY).toBe(86_400_000);
  });
});

describe('repairDailyForexCloses', () => {
  it('gives each completed bar the next open as its close and keeps the newest bar', () => {
    const bars = [
      { time: 0, open: 1.089, high: 1.0891, low: 1.0782, close: 1.0892, volume: 0 },
      { time: DAY, open: 1.0768, high: 1.0852, low: 1.0763, close: 1.0769, volume: 0 },
      { time: 2 * DAY, open: 1.0861, high: 1.087, low: 1.085, close: 1.0865, volume: 0 },
    ];
    const repaired = repairDailyForexCloses(bars);
    expect(repaired).toBe(bars);
    expect(bars[0]).toMatchObject({ close: 1.0768, high: 1.0891, low: 1.0768 });
    // The range is widened when the corrected close lies outside it.
    expect(bars[1]).toMatchObject({ close: 1.0861, high: 1.0861, low: 1.0763 });
    expect(bars[2].close).toBe(1.0865);
    const once = JSON.stringify(bars);
    expect(JSON.stringify(repairDailyForexCloses(bars))).toBe(once);
    expect(repairDailyForexCloses([])).toEqual([]);
  });
});

describe('parseSpark', () => {
  it('reads the latest price, its time, the previous close and the session per ticker', () => {
    const parsed = parseSpark({
      AAPL: { timestamp: [100, 400, 700], close: [10, null, 10.4], previousClose: 9.8, start: 100, end: 23_500 },
      'EURUSD=X': { timestamp: [100], close: [1.0834], chartPreviousClose: 1.08 },
    });
    expect(parsed.get('AAPL')).toEqual({ price: 10.4, time: 700_000, previousClose: 9.8, closes: [10, 10.4], start: 100_000, end: 23_500_000 });
    expect(parsed.get('EURUSD=X')).toMatchObject({ price: 1.0834, previousClose: 1.08, start: null, end: null });
  });

  it('omits tickers without usable prices and survives junk', () => {
    const parsed = parseSpark({ A: { timestamp: [1], close: [null], previousClose: 5 }, B: { timestamp: [1], close: [3] }, C: null });
    expect(parsed.size).toBe(0);
    expect(parseSpark(null).size).toBe(0);
  });
});
