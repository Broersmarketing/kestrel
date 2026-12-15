import {
  FIB_LEVELS,
  HANDLE_RADIUS,
  distance,
  distanceToRay,
  distanceToRectOutline,
  distanceToSegment,
  drawingShape,
  fibLevels,
  handlePositions,
  hitTestDrawing,
  isShapeVisible,
  pointInRect,
  rayEnd,
  rectFromCorners,
  shapeBounds,
} from './geometry';
import { drawingAt, makeCoords, priceAt } from './test-utils';
import type { Drawing } from './types';

describe('distances', () => {
  it('measures point to point', () => {
    expect(distance({ x: 0, y: 0 }, { x: 3, y: 4 })).toBe(5);
  });

  it('measures point to segment along the perpendicular, and to the nearest end beyond it', () => {
    const a = { x: 0, y: 0 };
    const b = { x: 10, y: 0 };
    expect(distanceToSegment({ x: 5, y: 3 }, a, b)).toBe(3);
    expect(distanceToSegment({ x: -4, y: 3 }, a, b)).toBe(5);
    expect(distanceToSegment({ x: 13, y: 4 }, a, b)).toBe(5);
    expect(distanceToSegment({ x: 5, y: 0 }, a, b)).toBe(0);
  });

  it('treats a zero-length segment as a point', () => {
    expect(distanceToSegment({ x: 3, y: 4 }, { x: 0, y: 0 }, { x: 0, y: 0 })).toBe(5);
  });

  it('measures point to ray: unbounded forwards, clamped at the origin backwards', () => {
    const origin = { x: 0, y: 0 };
    const through = { x: 10, y: 0 };
    expect(distanceToRay({ x: 5000, y: 2 }, origin, through)).toBe(2);
    expect(distanceToRay({ x: -3, y: 4 }, origin, through)).toBe(5);
    expect(distanceToRay({ x: 3, y: 4 }, origin, origin)).toBe(5);
  });

  it('measures the distance to a rectangle outline from outside, inside and on an edge', () => {
    const rect = rectFromCorners({ x: 110, y: 60 }, { x: 10, y: 10 });
    expect(rect).toEqual({ left: 10, top: 10, right: 110, bottom: 60 });
    expect(distanceToRectOutline({ x: 60, y: 10 }, rect)).toBe(0); // top edge
    expect(distanceToRectOutline({ x: 110, y: 30 }, rect)).toBe(0); // right edge
    expect(distanceToRectOutline({ x: 60, y: 60 }, rect)).toBe(0); // bottom edge
    expect(distanceToRectOutline({ x: 10, y: 30 }, rect)).toBe(0); // left edge
    expect(distanceToRectOutline({ x: 60, y: 30 }, rect)).toBe(20); // inside, nearest = top
    expect(distanceToRectOutline({ x: 60, y: 4 }, rect)).toBe(6); // above
    expect(distanceToRectOutline({ x: 113, y: 64 }, rect)).toBe(5); // past the corner
  });

  it('tests rectangle containment with optional padding', () => {
    const rect = { left: 0, top: 0, right: 10, bottom: 10 };
    expect(pointInRect({ x: 10, y: 10 }, rect)).toBe(true);
    expect(pointInRect({ x: 12, y: 5 }, rect)).toBe(false);
    expect(pointInRect({ x: 12, y: 5 }, rect, 2)).toBe(true);
  });
});

describe('rayEnd', () => {
  const W = 800;
  const H = 400;

  it('extends a rightward ray to the right edge', () => {
    expect(rayEnd({ x: 100, y: 200 }, { x: 200, y: 190 }, W, H)).toEqual({ x: 800, y: 130 });
  });

  it('extends a leftward ray to the left edge', () => {
    expect(rayEnd({ x: 300, y: 200 }, { x: 200, y: 210 }, W, H)).toEqual({ x: 0, y: 230 });
  });

  it('extends a horizontal ray to the edge it points at', () => {
    expect(rayEnd({ x: 100, y: 50 }, { x: 150, y: 50 }, W, H)).toEqual({ x: 800, y: 50 });
    expect(rayEnd({ x: 100, y: 50 }, { x: 50, y: 50 }, W, H)).toEqual({ x: 0, y: 50 });
  });

  it('extends a vertical ray to the top or bottom edge', () => {
    expect(rayEnd({ x: 100, y: 200 }, { x: 100, y: 150 }, W, H)).toEqual({ x: 100, y: 0 });
    expect(rayEnd({ x: 100, y: 200 }, { x: 100, y: 250 }, W, H)).toEqual({ x: 100, y: 400 });
  });

  it('stops a steep ray where it leaves through the top edge', () => {
    // Slope -2: from (100, 200) it reaches y = 0 at x = 200, long before the right edge.
    expect(rayEnd({ x: 100, y: 200 }, { x: 110, y: 180 }, W, H)).toEqual({ x: 200, y: 0 });
  });

  it('never ends before the second anchor, even when both anchors are outside the plot', () => {
    expect(rayEnd({ x: 900, y: 100 }, { x: 950, y: 100 }, W, H)).toEqual({ x: 950, y: 100 });
  });

  it('returns the anchor for a zero-length direction', () => {
    expect(rayEnd({ x: 5, y: 6 }, { x: 5, y: 6 }, W, H)).toEqual({ x: 5, y: 6 });
  });
});

describe('fib levels', () => {
  it('draws three levels, in ascending order: 0, 0.5 and 1', () => {
    expect(FIB_LEVELS).toEqual([0, 0.5, 1]);
  });

  it('puts ratio 0 at the end of the move, 0.5 halfway back and ratio 1 at its start', () => {
    const levels = fibLevels(100, 200);
    expect(levels.map((l) => l.ratio)).toEqual([...FIB_LEVELS]);
    expect(levels.map((l) => l.price)).toEqual([200, 150, 100]);
  });

  it('works for a falling move', () => {
    const levels = fibLevels(200, 100);
    expect(levels.map((l) => l.price)).toEqual([100, 150, 200]);
  });
});

describe('drawingShape', () => {
  const coords = makeCoords();

  it('resolves a trendline to a segment', () => {
    expect(drawingShape(drawingAt('trendline', [[100, 100], [200, 150]]), coords)).toEqual({
      kind: 'segment',
      a: { x: 100, y: 100 },
      b: { x: 200, y: 150 },
    });
  });

  it('resolves a ray with its far end on the plot edge', () => {
    const shape = drawingShape(drawingAt('ray', [[100, 100], [200, 110]]), coords);
    expect(shape).toMatchObject({ kind: 'ray', end: { x: 800, y: 170 } });
  });

  it('resolves hline and vline to a row and a column', () => {
    expect(drawingShape(drawingAt('hline', [[100, 120]]), coords)).toEqual({ kind: 'hline', y: 120, width: 800 });
    expect(drawingShape(drawingAt('vline', [[130, 120]]), coords)).toEqual({ kind: 'vline', x: 130, height: 400 });
  });

  it('normalises a rectangle whatever the corner order', () => {
    expect(drawingShape(drawingAt('rect', [[300, 250], [100, 50]]), coords)).toEqual({
      kind: 'rect',
      rect: { left: 100, top: 50, right: 300, bottom: 250 },
    });
  });

  it('resolves a fib to level rows spanning from one anchor to the other', () => {
    const shape = drawingShape(drawingAt('fib', [[300, 300], [100, 100]]), coords);
    if (!shape || shape.kind !== 'fib') throw new Error('expected a fib shape');
    expect(shape.left).toBe(100);
    expect(shape.right).toBe(300);
    expect(shape.levels).toHaveLength(3);
    expect(shape.levels[0].y).toBeCloseTo(100, 8); // ratio 0 = second anchor
    expect(shape.levels[1].y).toBeCloseTo(200, 8);
    expect(shape.levels[2].y).toBeCloseTo(300, 8); // ratio 1 = first anchor
    expect(shape.levels[1].price).toBeCloseTo((priceAt(100) + priceAt(300)) / 2, 8);
  });

  it('returns null for malformed drawings and non-finite coordinates', () => {
    const short: Drawing = { ...drawingAt('trendline', [[1, 1], [2, 2]]), points: [{ time: 1, price: 1 }] };
    expect(drawingShape(short, coords)).toBeNull();
    const unknown = { ...drawingAt('hline', [[1, 1]]), type: 'spiral' } as unknown as Drawing;
    expect(drawingShape(unknown, coords)).toBeNull();
    const nan: Drawing = { ...drawingAt('hline', [[1, 1]]), points: [{ time: 1, price: Number.NaN }] };
    expect(drawingShape(nan, coords)).toBeNull();
    expect(handlePositions(short, coords)).toEqual([]);
    expect(hitTestDrawing(short, coords, 1, 1, 6)).toBeNull();
  });
});

describe('visibility', () => {
  const coords = makeCoords();
  const visible = (d: Drawing): boolean => {
    const shape = drawingShape(d, coords);
    if (!shape) throw new Error('expected a shape');
    return isShapeVisible(shape, coords.width, coords.height);
  };

  it('keeps shapes that touch the plot and drops those entirely outside', () => {
    expect(visible(drawingAt('trendline', [[100, 100], [200, 150]]))).toBe(true);
    expect(visible(drawingAt('trendline', [[-300, 100], [-200, 150]]))).toBe(false);
    expect(visible(drawingAt('trendline', [[-300, 100], [50, 150]]))).toBe(true);
    expect(visible(drawingAt('hline', [[100, -40]]))).toBe(false);
    expect(visible(drawingAt('hline', [[100, 399]]))).toBe(true);
    expect(visible(drawingAt('vline', [[900, 100]]))).toBe(false);
    expect(visible(drawingAt('rect', [[900, 100], [1000, 200]]))).toBe(false);
    expect(visible(drawingAt('rect', [[-100, -100], [1000, 900]]))).toBe(true);
  });

  it('treats a ray as visible when only its extension enters the plot', () => {
    expect(visible(drawingAt('ray', [[-300, 100], [-200, 110]]))).toBe(true);
    expect(visible(drawingAt('ray', [[-200, 100], [-300, 110]]))).toBe(false);
  });

  it('treats a fib as visible while its levels, which end at its anchors, are on screen', () => {
    expect(visible(drawingAt('fib', [[-400, 100], [30, 300]]))).toBe(true);
    expect(visible(drawingAt('fib', [[-400, 100], [-300, 300]]))).toBe(false);
    expect(visible(drawingAt('fib', [[100, -400], [200, -300]]))).toBe(false);
    expect(visible(drawingAt('fib', [[900, 100], [950, 300]]))).toBe(false);
  });

  it('reports bounds for line shapes', () => {
    const shape = drawingShape(drawingAt('hline', [[100, 120]]), coords);
    if (!shape) throw new Error('expected a shape');
    expect(shapeBounds(shape)).toEqual({ left: 0, right: 800, top: 120, bottom: 120 });
  });
});

describe('handlePositions', () => {
  const coords = makeCoords();

  it('puts trendline, ray and fib handles on their two anchors', () => {
    for (const type of ['trendline', 'ray', 'fib'] as const) {
      expect(handlePositions(drawingAt(type, [[100, 100], [200, 150]]), coords)).toEqual([
        { x: 100, y: 100 },
        { x: 200, y: 150 },
      ]);
    }
  });

  it('puts four corner handles on a rectangle, starting at point 1 and ending opposite point 2', () => {
    expect(handlePositions(drawingAt('rect', [[100, 100], [200, 180]]), coords)).toEqual([
      { x: 100, y: 100 },
      { x: 200, y: 100 },
      { x: 200, y: 180 },
      { x: 100, y: 180 },
    ]);
  });

  it('keeps the single hline / vline handle inside the plot', () => {
    expect(handlePositions(drawingAt('hline', [[100, 120]]), coords)).toEqual([{ x: 100, y: 120 }]);
    expect(handlePositions(drawingAt('hline', [[-5000, 120]]), coords)).toEqual([{ x: 16, y: 120 }]);
    expect(handlePositions(drawingAt('hline', [[5000, 120]]), coords)).toEqual([{ x: 784, y: 120 }]);
    expect(handlePositions(drawingAt('vline', [[130, 120]]), coords)).toEqual([{ x: 130, y: 120 }]);
    expect(handlePositions(drawingAt('vline', [[130, 9000]]), coords)).toEqual([{ x: 130, y: 384 }]);
  });

  it('centres the handle when the plot is too small for the edge inset', () => {
    const tiny = makeCoords({ width: 20, height: 20 });
    expect(handlePositions(drawingAt('hline', [[100, 10]]), tiny)).toEqual([{ x: 10, y: 10 }]);
  });
});

describe('hitTestDrawing', () => {
  const coords = makeCoords();
  const TOL = 6;

  it('hits a trendline body within tolerance and misses beyond it or past its ends', () => {
    const d = drawingAt('trendline', [[100, 100], [300, 100]]);
    expect(hitTestDrawing(d, coords, 200, 105, TOL)).toBe('body');
    expect(hitTestDrawing(d, coords, 200, 107, TOL)).toBeNull();
    expect(hitTestDrawing(d, coords, 320, 100, TOL)).toBeNull();
  });

  it('reports the nearest handle, which wins over the body', () => {
    const d = drawingAt('trendline', [[100, 100], [300, 100]]);
    expect(hitTestDrawing(d, coords, 101, 102, TOL)).toEqual({ handle: 0 });
    expect(hitTestDrawing(d, coords, 297, 99, TOL)).toEqual({ handle: 1 });
    // Handles reach a little further than the body tolerance.
    expect(hitTestDrawing(d, coords, 100, 100 + HANDLE_RADIUS + 3, TOL)).toEqual({ handle: 0 });
  });

  it('hits a ray along its extension but not behind its origin', () => {
    const d = drawingAt('ray', [[100, 100], [200, 100]]);
    expect(hitTestDrawing(d, coords, 700, 103, TOL)).toBe('body');
    expect(hitTestDrawing(d, coords, 60, 100, TOL)).toBeNull();
  });

  it('hits an hline anywhere along the row and a vline anywhere along the column', () => {
    const h = drawingAt('hline', [[100, 120]]);
    expect(hitTestDrawing(h, coords, 700, 124, TOL)).toBe('body');
    expect(hitTestDrawing(h, coords, 700, 130, TOL)).toBeNull();
    expect(hitTestDrawing(h, coords, 100, 120, TOL)).toEqual({ handle: 0 });
    const v = drawingAt('vline', [[130, 120]]);
    expect(hitTestDrawing(v, coords, 134, 350, TOL)).toBe('body');
    expect(hitTestDrawing(v, coords, 140, 350, TOL)).toBeNull();
    expect(hitTestDrawing(v, coords, 130, 120, TOL)).toEqual({ handle: 0 });
  });

  it('hits every rectangle edge, its interior and its four corners', () => {
    const d = drawingAt('rect', [[100, 100], [300, 200]]);
    expect(hitTestDrawing(d, coords, 200, 96, TOL)).toBe('body'); // top edge, just outside
    expect(hitTestDrawing(d, coords, 200, 204, TOL)).toBe('body'); // bottom edge
    expect(hitTestDrawing(d, coords, 95, 150, TOL)).toBe('body'); // left edge
    expect(hitTestDrawing(d, coords, 305, 150, TOL)).toBe('body'); // right edge
    expect(hitTestDrawing(d, coords, 200, 150, TOL)).toBe('body'); // filled interior
    expect(hitTestDrawing(d, coords, 200, 90, TOL)).toBeNull();
    expect(hitTestDrawing(d, coords, 320, 150, TOL)).toBeNull();
    expect(hitTestDrawing(d, coords, 100, 100, TOL)).toEqual({ handle: 0 });
    expect(hitTestDrawing(d, coords, 300, 100, TOL)).toEqual({ handle: 1 });
    expect(hitTestDrawing(d, coords, 300, 200, TOL)).toEqual({ handle: 2 });
    expect(hitTestDrawing(d, coords, 100, 200, TOL)).toEqual({ handle: 3 });
  });

  it('hits fib level lines between its anchors, and nothing between the lines', () => {
    const d = drawingAt('fib', [[100, 300], [200, 100]]);
    expect(hitTestDrawing(d, coords, 150, 200, TOL)).toBe('body'); // 0.5 level
    expect(hitTestDrawing(d, coords, 150, 100 + 3, TOL)).toBe('body'); // 0 level
    expect(hitTestDrawing(d, coords, 150, 215, TOL)).toBeNull(); // between levels
    expect(hitTestDrawing(d, coords, 150, 100 + 200 * 0.618, TOL)).toBeNull(); // no 0.618 level
    expect(hitTestDrawing(d, coords, 50, 200, TOL)).toBeNull(); // left of the anchors
    expect(hitTestDrawing(d, coords, 600, 200, TOL)).toBeNull(); // right of the anchors
    expect(hitTestDrawing(d, coords, 126, 250, TOL)).toBeNull(); // where a connector would be
    expect(hitTestDrawing(d, coords, 100, 300, TOL)).toEqual({ handle: 0 });
    expect(hitTestDrawing(d, coords, 200, 100, TOL)).toEqual({ handle: 1 });
  });

  it('widens with the tolerance (touch)', () => {
    const d = drawingAt('hline', [[100, 120]]);
    expect(hitTestDrawing(d, coords, 500, 134, 6)).toBeNull();
    expect(hitTestDrawing(d, coords, 500, 134, 16)).toBe('body');
  });
});

describe('horizontal ray', () => {
  const coords = makeCoords();
  const TOL = 5;

  it('hits a horizontal ray only from its start point to the right', () => {
    const d = drawingAt('hray', [[200, 150]]);
    expect(handlePositions(d, coords)).toHaveLength(1);
    expect(hitTestDrawing(d, coords, 600, 152, TOL)).toBe('body');
    expect(hitTestDrawing(d, coords, 100, 150, TOL)).toBeNull();
    expect(hitTestDrawing(d, coords, 201, 151, TOL)).toEqual({ handle: 0 });
  });
});
