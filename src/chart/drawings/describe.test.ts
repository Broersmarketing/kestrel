import { describeDrawing } from './describe';
import { pictureId, setPictureSource } from './images';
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

  it('describes a table by its size, a post by its author and an image by its picture', () => {
    const table = { ...make('table', [[1, 10]]), text: 'Level\tPrice\nEntry\t\nStop\t' };
    expect(describeDrawing(table, price, time)).toBe('Table with 3 rows and 2 columns at T1 at 10.00');
    expect(describeDrawing({ ...table, text: 'One' }, price, time)).toBe('Table with 1 row and 1 column at T1 at 10.00');

    // Cleared cells are still cells; only a table without any text of its own is the starting one.
    expect(describeDrawing({ ...table, text: '\t\t\n\t\t' }, price, time)).toBe('Table with 2 rows and 3 columns at T1 at 10.00');
    expect(describeDrawing(make('table', [[1, 10]]), price, time)).toBe('Table with 4 rows and 2 columns at T1 at 10.00');
    expect(describeDrawing({ ...make('idea', [[1, 10]]), text: '\n' }, price, time)).toBe('Idea at T1 at 10.00');

    const post = { ...make('post', [[1, 10]]), text: '' };
    expect(describeDrawing(post, price, time)).toBe('Post without a link at T1 at 10.00');
    const linked = { ...post, link: 'https://x.com/jack/status/20' };
    expect(describeDrawing(linked, price, time)).toBe('Post by @jack at T1 at 10.00');
    expect(describeDrawing({ ...linked, text: 'jack (@jack) · March 21, 2006\njust setting up my twttr' }, price, time)).toBe(
      'Post by jack (@jack) · March 21, 2006 at T1 at 10.00',
    );

    const data = 'data:image/png;base64,AAAA';
    const image = { ...make('image', [[1, 10]]), image: pictureId(data) };
    expect(describeDrawing(make('image', [[1, 10]]), price, time)).toBe('Image without a picture at T1 at 10.00');
    expect(describeDrawing(image, price, time)).toBe('Image without a picture at T1 at 10.00');
    setPictureSource(() => data);
    try {
      expect(describeDrawing(image, price, time)).toBe('Image at T1 at 10.00');
    } finally {
      setPictureSource(() => null);
    }
  });

  it('reads the first line of a text tool and names a tool without text by itself', () => {
    expect(describeDrawing({ ...make('idea', [[1, 10]]), text: 'Breakout\nAbove the range on volume' }, price, time)).toBe(
      'Idea "Breakout" at T1 at 10.00',
    );
    expect(describeDrawing({ ...make('pin', [[1, 10]]), text: '' }, price, time)).toBe('Pin at T1 at 10.00');
    expect(describeDrawing({ ...make('pin', [[1, 10]]), text: 'Gap' }, price, time)).toBe('Pin "Gap" at T1 at 10.00');
    expect(describeDrawing(make('crossLine', [[1, 10]]), price, time)).toBe('Cross line at T1 at 10.00');
    expect(describeDrawing(make('barsPattern', [[1, 10], [2, 20]]), price, time)).toBe('Bars pattern from T1 at 10.00 to T2 at 20.00');
  });

  it('degrades gracefully for malformed drawings', () => {
    expect(describeDrawing(make('trendline', [[1, 10]]), price, time)).toBe('Trend line');
    const unknown = { ...make('hline', [[1, 10]]), type: 'spiral' } as unknown as Drawing;
    expect(describeDrawing(unknown, price, time)).toBe('Drawing');
  });
});
