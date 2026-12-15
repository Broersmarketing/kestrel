import type { Drawing, DrawingType } from '../../../chart/drawings/types';
import { alertPrices, pointPrices } from './drawingPrices';

function drawing(type: DrawingType, prices: number[]): Drawing {
  return { id: 'd', type, points: prices.map((price, i) => ({ time: 1_000 + i * 60_000, price })), color: '#fff', lineWidth: 2, lineStyle: 'solid' };
}

describe('alertPrices', () => {
  it('is the price of a level', () => {
    expect(alertPrices(drawing('hline', [101]))).toEqual([{ label: 'Price', price: 101 }]);
  });

  it('is each level of a Fib retracement, highest first, named as on the chart', () => {
    expect(alertPrices(drawing('fib', [200, 100]))).toEqual([
      { label: '100.00%', price: 200 },
      { label: '50.00%', price: 150 },
      { label: '0.00%', price: 100 },
    ]);
  });

  it('names the entry, target and stop of a position', () => {
    expect(alertPrices(drawing('shortPosition', [100, 90, 105])).map((entry) => entry.label)).toEqual(['Entry', 'Target', 'Stop']);
  });

  it('is the highest and lowest point of a brush stroke', () => {
    expect(alertPrices(drawing('brush', [5, 9, 2, 7]))).toEqual([
      { label: 'Highest point', price: 9 },
      { label: 'Lowest point', price: 2 },
    ]);
  });

  it('is each point of any other drawing', () => {
    expect(alertPrices(drawing('trendline', [100, 110]))).toEqual([
      { label: 'Point 1', price: 100 },
      { label: 'Point 2', price: 110 },
    ]);
    expect(alertPrices(drawing('crossLine', [100]))).toEqual([{ label: 'Price', price: 100 }]);
  });

  it('is nothing for a drawing that marks times or holds content', () => {
    for (const type of ['vline', 'dateRange', 'fibTimeZone', 'image', 'table', 'emoji'] as const) {
      expect(alertPrices(drawing(type, [100, 110].slice(0, type === 'vline' || type === 'image' || type === 'table' || type === 'emoji' ? 1 : 2)))).toEqual([]);
    }
  });
});

describe('pointPrices', () => {
  it('names every point of a drawing with a set number of them', () => {
    expect(pointPrices(drawing('hray', [100]))).toEqual([{ label: 'Price', price: 100 }]);
    expect(pointPrices(drawing('fib', [100, 200])).map((entry) => entry.label)).toEqual(['Point 1', 'Point 2']);
    expect(pointPrices(drawing('longPosition', [100, 110, 95])).map((entry) => entry.label)).toEqual(['Entry', 'Target', 'Stop']);
  });

  it('is nothing for a drawing that marks times, or has any number of points', () => {
    expect(pointPrices(drawing('vline', [100]))).toEqual([]);
    expect(pointPrices(drawing('path', [100, 110, 120]))).toEqual([]);
    expect(pointPrices(drawing('brush', [100, 110]))).toEqual([]);
  });
});
