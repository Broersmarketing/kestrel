import { describeDrawing } from './describe';
import type { Drawing, DrawingType } from './types';

const price = (p: number): string => p.toFixed(2);
const time = (t: number): string => `T${t}`;

function make(type: DrawingType, points: [number, number][], locked = false): Drawing {
  return {
    id: 'x',
    type,
    points: points.map(([t, p]) => ({ time: t, price: p })),
    color: '#4f8ff7',
    lineWidth: 1,
    lineStyle: 'solid',
    ...(locked ? { locked: true } : {}),
  };
}

describe('describeDrawing', () => {
  it('describes a horizontal level by its price', () => {
    expect(describeDrawing(make('hline', [[1, 231.4]]), price, time)).toBe('Horizontal level at 231.40');
  });

  it('describes a vertical line by its time', () => {
    expect(describeDrawing(make('vline', [[7, 231.4]]), price, time)).toBe('Vertical line at T7');
  });

  it('describes a trend line by both ends', () => {
    expect(describeDrawing(make('trendline', [[1, 228.1], [2, 236.75]]), price, time)).toBe(
      'Trend line from T1 at 228.10 to T2 at 236.75',
    );
  });

  it('describes a ray by its start and direction point', () => {
    expect(describeDrawing(make('ray', [[1, 228.1], [2, 236.75]]), price, time)).toBe(
      'Ray from T1 at 228.10 through T2 at 236.75',
    );
  });

  it('describes a rectangle with earlier time and lower price first', () => {
    expect(describeDrawing(make('rect', [[9, 240], [3, 230]]), price, time)).toBe(
      'Rectangle from T3 to T9, between 230.00 and 240.00',
    );
  });

  it('describes a fib by the move it measures', () => {
    expect(describeDrawing(make('fib', [[1, 100], [2, 150]]), price, time)).toBe(
      'Fibonacci retracement from T1 at 100.00 to T2 at 150.00',
    );
  });

  it('uses the formatters it is given', () => {
    const text = describeDrawing(
      make('trendline', [[1, 228.1], [2, 236.75]]),
      (p) => `$${p}`,
      (t) => (t === 1 ? 'Dec 3, 15:30' : 'Dec 9, 17:00'),
    );
    expect(text).toBe('Trend line from Dec 3, 15:30 at $228.1 to Dec 9, 17:00 at $236.75');
  });

  it('mentions when a drawing is locked', () => {
    expect(describeDrawing(make('hline', [[1, 10]], true), price, time)).toBe('Horizontal level at 10.00, locked');
  });

  it('degrades gracefully for malformed drawings', () => {
    expect(describeDrawing(make('trendline', [[1, 10]]), price, time)).toBe('Trend line');
    const unknown = { ...make('hline', [[1, 10]]), type: 'spiral' } as unknown as Drawing;
    expect(describeDrawing(unknown, price, time)).toBe('Drawing');
  });
});
