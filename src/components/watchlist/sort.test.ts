import { sparklinePoints } from './Sparkline';
import { SORT_OPTIONS, isChangeSort, sameOrder, sortLabel, sortSymbols } from './sort';

const SAVED = ['MSFT', 'AAPL', 'NVDA', 'SPY'];
const CHANGES: Record<string, number | null> = { MSFT: -1.2, AAPL: 0.4, NVDA: 3.1, SPY: 0.4 };
const changeOf = (symbol: string) => CHANGES[symbol];

describe('sortSymbols', () => {
  it('keeps the saved order in custom mode and never mutates the input', () => {
    const input = Object.freeze(SAVED.slice());
    expect(sortSymbols(input, 'custom', changeOf)).toEqual(SAVED);
    expect(sortSymbols(input, 'custom', changeOf)).not.toBe(input);
    expect(sortSymbols(input, 'symbol', changeOf)).toEqual(['AAPL', 'MSFT', 'NVDA', 'SPY']);
    expect(input).toEqual(SAVED);
  });

  it('sorts by change in both directions, keeping ties in saved order', () => {
    expect(sortSymbols(SAVED, 'changeDesc', changeOf)).toEqual(['NVDA', 'AAPL', 'SPY', 'MSFT']);
    expect(sortSymbols(SAVED, 'changeAsc', changeOf)).toEqual(['MSFT', 'AAPL', 'SPY', 'NVDA']);
  });

  it('puts symbols without a quote last in either direction', () => {
    const partial = (symbol: string) => (symbol === 'AAPL' ? null : symbol === 'SPY' ? Number.NaN : CHANGES[symbol]);
    expect(sortSymbols(SAVED, 'changeDesc', partial)).toEqual(['NVDA', 'MSFT', 'AAPL', 'SPY']);
    expect(sortSymbols(SAVED, 'changeAsc', partial)).toEqual(['MSFT', 'NVDA', 'AAPL', 'SPY']);
  });
});

describe('sort helpers', () => {
  it('labels every mode and knows which ones follow quotes', () => {
    expect(SORT_OPTIONS.map((option) => option.value)).toEqual(['custom', 'symbol', 'changeDesc', 'changeAsc']);
    expect(sortLabel('changeAsc')).toBe('Change % low–high');
    expect(isChangeSort('changeDesc')).toBe(true);
    expect(isChangeSort('symbol')).toBe(false);
  });

  it('compares orders by content', () => {
    expect(sameOrder(['A', 'B'], ['A', 'B'])).toBe(true);
    expect(sameOrder(['A', 'B'], ['B', 'A'])).toBe(false);
    expect(sameOrder(['A'], ['A', 'B'])).toBe(false);
  });
});

describe('sparklinePoints', () => {
  it('spreads values across the box with the highest price at the top', () => {
    expect(sparklinePoints([1, 3, 2], 50, 20, 0)).toBe('0,20 25,0 50,10');
  });

  it('draws a mid line for a flat or missing series', () => {
    expect(sparklinePoints([5, 5, 5], 40, 20, 0)).toBe('0,10 20,10 40,10');
    expect(sparklinePoints([], 40, 20, 2)).toBe('2,10 38,10');
    expect(sparklinePoints([Number.NaN, 4], 40, 20, 2)).toBe('2,10 38,10');
  });
});
