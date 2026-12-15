import {
  COPY_PRICE_OFFSET,
  FALLBACK_NUDGE_PX,
  barPixelWidth,
  canMoveInStack,
  clampLineWidth,
  constrainHorizontal,
  copyDrawing,
  createDrawing,
  isDegenerate,
  moveHandle,
  moveInStack,
  normalizePoint,
  nudgeDrawing,
  pointsEqual,
  roundToTick,
  tickDecimals,
  translateDrawing,
  withHiddenDrawings,
} from './edit';
import { BAR_MS, BAR_PX, T0, dataAt, drawingAt, makeCoords, priceAt, timeAt } from './test-utils';
import type { CoordSpace, Drawing } from './types';

const STYLE = { color: '#e08a1e', lineWidth: 3, lineStyle: 'dashed' } as const;

/** Recursively freezes a drawing so any mutation throws in strict mode. */
function frozen(d: Drawing): Drawing {
  d.points.forEach((p) => Object.freeze(p));
  Object.freeze(d.points);
  return Object.freeze(d);
}

/**
 * Coordinate space with a session gap: 40 contiguous bars, 500 bars of missing time, 40 more bars.
 * Bars are evenly spaced on screen, so time -> x is piecewise linear as in the real engine.
 */
function gappedCoords(): CoordSpace & { times: number[] } {
  const times: number[] = [];
  for (let i = 0; i < 40; i++) times.push(T0 + i * BAR_MS);
  for (let i = 0; i < 40; i++) times.push(T0 + (540 + i) * BAR_MS);
  const last = times.length - 1;
  const timeToIndex = (t: number): number => {
    if (t <= times[0]) return (t - times[0]) / BAR_MS;
    if (t >= times[last]) return last + (t - times[last]) / BAR_MS;
    let i = 0;
    while (times[i + 1] <= t) i += 1;
    return i + (t - times[i]) / (times[i + 1] - times[i]);
  };
  const indexToTime = (index: number): number => {
    if (index <= 0) return times[0] + index * BAR_MS;
    if (index >= last) return times[last] + (index - last) * BAR_MS;
    const i = Math.floor(index);
    return times[i] + (index - i) * (times[i + 1] - times[i]);
  };
  return {
    ...makeCoords({
      timeToX: (t) => timeToIndex(t) * BAR_PX,
      xToTime: (x) => indexToTime(x / BAR_PX),
      barStep: BAR_MS,
    }),
    times,
  };
}

describe('createDrawing', () => {
  it('creates a drawing with a drw_ id, the given style and copied points', () => {
    const points = [dataAt(100, 100), dataAt(200, 150)];
    const d = createDrawing('trendline', points, STYLE);
    expect(d.id).toMatch(/^drw_/);
    expect(d).toMatchObject({ type: 'trendline', color: '#e08a1e', lineWidth: 3, lineStyle: 'dashed' });
    expect(d.points).toEqual(points);
    expect(d.points[0]).not.toBe(points[0]);
    expect(d.locked).toBeUndefined();
  });

  it('gives every drawing a different id', () => {
    const a = createDrawing('hline', [dataAt(1, 1)], STYLE);
    const b = createDrawing('hline', [dataAt(1, 1)], STYLE);
    expect(a.id).not.toBe(b.id);
  });

  it('keeps only as many points as the tool uses and clamps the width', () => {
    const d = createDrawing('hline', [dataAt(1, 1), dataAt(2, 2)], { ...STYLE, lineWidth: 9 });
    expect(d.points).toHaveLength(1);
    expect(d.lineWidth).toBe(4);
    expect(clampLineWidth(0)).toBe(1);
    expect(clampLineWidth(Number.NaN)).toBe(1);
  });
});

describe('tick helpers', () => {
  it('derives decimals from the tick size', () => {
    expect(tickDecimals(1)).toBe(0);
    expect(tickDecimals(5)).toBe(0);
    expect(tickDecimals(0.01)).toBe(2);
    expect(tickDecimals(0.25)).toBe(2);
    expect(tickDecimals(0.00001)).toBe(5);
    expect(tickDecimals(0)).toBe(2);
    expect(tickDecimals(Number.NaN)).toBe(2);
  });

  it('rounds to the nearest tick without float noise', () => {
    expect(roundToTick(231.4037, 0.01)).toBe(231.4);
    expect(roundToTick(231.406, 0.01)).toBe(231.41);
    expect(roundToTick(100.13, 0.25)).toBe(100.25);
    expect(roundToTick(1.234567, 0.00001)).toBe(1.23457);
    expect(roundToTick(0.1 + 0.2, 0.1)).toBe(0.3);
    expect(roundToTick(12.3, 0)).toBe(12.3);
  });
});

describe('point predicates', () => {
  it('compares point lists by value', () => {
    expect(pointsEqual([dataAt(1, 2)], [dataAt(1, 2)])).toBe(true);
    expect(pointsEqual([dataAt(1, 2)], [dataAt(1, 3)])).toBe(false);
    expect(pointsEqual([dataAt(1, 2)], [dataAt(1, 2), dataAt(1, 2)])).toBe(false);
  });

  it('flags zero-length two-point drawings', () => {
    const a = dataAt(100, 100);
    for (const type of ['trendline', 'ray', 'rect'] as const) {
      expect(isDegenerate(type, [a, { ...a }])).toBe(true);
      expect(isDegenerate(type, [a, dataAt(100, 140)])).toBe(false);
      expect(isDegenerate(type, [a, dataAt(140, 100)])).toBe(false);
      expect(isDegenerate(type, [a])).toBe(true);
    }
  });

  it('flags a fib without a price range, wherever its times are', () => {
    expect(isDegenerate('fib', [dataAt(100, 100), dataAt(300, 100)])).toBe(true);
    // Its levels run between the two points: at one time they would have no length.
    expect(isDegenerate('fib', [dataAt(100, 100), dataAt(100, 140)])).toBe(true);
    expect(isDegenerate('fib', [dataAt(100, 100), dataAt(160, 140)])).toBe(false);
  });

  it('never flags one-point tools that have their point', () => {
    expect(isDegenerate('hline', [dataAt(1, 1)])).toBe(false);
    expect(isDegenerate('vline', [dataAt(1, 1)])).toBe(false);
    expect(isDegenerate('hline', [])).toBe(true);
  });

  it('constrains only trendlines and rays, only when active', () => {
    const anchor = dataAt(100, 100);
    const point = dataAt(200, 150);
    expect(constrainHorizontal('trendline', anchor, point, true)).toEqual({ time: point.time, price: anchor.price });
    expect(constrainHorizontal('ray', anchor, point, true)).toEqual({ time: point.time, price: anchor.price });
    expect(constrainHorizontal('trendline', anchor, point, false)).toBe(point);
    expect(constrainHorizontal('rect', anchor, point, true)).toBe(point);
    expect(constrainHorizontal('fib', anchor, point, true)).toBe(point);
  });

  it('rounds only hline anchors to the tick', () => {
    expect(normalizePoint('hline', { time: 5, price: 10.126 }, 0.01)).toEqual({ time: 5, price: 10.13 });
    expect(normalizePoint('trendline', { time: 5, price: 10.126 }, 0.01)).toEqual({ time: 5, price: 10.126 });
  });
});

describe('translateDrawing', () => {
  it('moves every point by the same delta without touching the original', () => {
    const d = frozen(drawingAt('trendline', [[100, 100], [200, 150]]));
    const moved = translateDrawing(d, 2 * BAR_MS, -5, 0.01);
    expect(moved).not.toBe(d);
    expect(moved.points).toEqual([
      { time: timeAt(120), price: priceAt(100) - 5 },
      { time: timeAt(220), price: priceAt(150) - 5 },
    ]);
    expect(moved.id).toBe(d.id);
    expect(d.points[0]).toEqual(dataAt(100, 100));
  });

  it('keeps an hline on the tick grid', () => {
    const d = drawingAt('hline', [[100, 100]]);
    expect(translateDrawing(d, 0, 0.126, 0.01).points[0].price).toBe(175.13);
  });
});

describe('moveHandle', () => {
  const opts = { minTick: 0.01 };
  const to = dataAt(400, 60);

  it('moves one end of a trendline, ray or fib', () => {
    for (const type of ['trendline', 'ray', 'fib'] as const) {
      const d = frozen(drawingAt(type, [[100, 100], [200, 150]]));
      expect(moveHandle(d, 0, to, opts).points).toEqual([to, dataAt(200, 150)]);
      expect(moveHandle(d, 1, to, opts).points).toEqual([dataAt(100, 100), to]);
    }
  });

  it('applies the horizontal constraint against the other end', () => {
    const d = drawingAt('trendline', [[100, 100], [200, 150]]);
    const horizontal = { minTick: 0.01, horizontal: true };
    expect(moveHandle(d, 1, to, horizontal).points[1]).toEqual({ time: to.time, price: priceAt(100) });
    expect(moveHandle(d, 0, to, horizontal).points[0]).toEqual({ time: to.time, price: priceAt(150) });
    const fib = drawingAt('fib', [[100, 100], [200, 150]]);
    expect(moveHandle(fib, 1, to, horizontal).points[1]).toEqual(to);
  });

  it('moves an hline only vertically and a vline only horizontally', () => {
    const h = drawingAt('hline', [[100, 100]]);
    expect(moveHandle(h, 0, to, opts).points).toEqual([{ time: timeAt(100), price: priceAt(60) }]);
    const v = drawingAt('vline', [[100, 100]]);
    expect(moveHandle(v, 0, to, opts).points).toEqual([{ time: timeAt(400), price: priceAt(100) }]);
  });

  it('rounds a dragged hline to the tick', () => {
    const h = drawingAt('hline', [[100, 100]]);
    expect(moveHandle(h, 0, { time: 0, price: 181.237 }, opts).points[0].price).toBe(181.24);
  });

  it('moves each rectangle corner while the opposite corner stays put', () => {
    const d = frozen(drawingAt('rect', [[100, 100], [200, 180]]));
    const [p0, p1] = d.points;
    expect(moveHandle(d, 0, to, opts).points).toEqual([to, p1]);
    expect(moveHandle(d, 2, to, opts).points).toEqual([p0, to]);
    // Handle 1 = (time 2, price 1): the fixed opposite corner is (time 1, price 2).
    expect(moveHandle(d, 1, to, opts).points).toEqual([
      { time: p0.time, price: to.price },
      { time: to.time, price: p1.price },
    ]);
    // Handle 3 = (time 1, price 2): the fixed opposite corner is (time 2, price 1).
    expect(moveHandle(d, 3, to, opts).points).toEqual([
      { time: to.time, price: p0.price },
      { time: p1.time, price: to.price },
    ]);
  });

  it('returns the same object for a handle that does not exist', () => {
    const d = drawingAt('trendline', [[100, 100], [200, 150]]);
    expect(moveHandle(d, 2, to, opts)).toBe(d);
    const h = drawingAt('hline', [[1, 1]]);
    expect(moveHandle(h, 1, to, opts)).toBe(h);
    const r = drawingAt('rect', [[1, 1], [2, 2]]);
    expect(moveHandle(r, 4, to, opts)).toBe(r);
  });
});

describe('barPixelWidth', () => {
  it('falls back to a fixed step without barStep', () => {
    expect(barPixelWidth(makeCoords())).toBe(FALLBACK_NUDGE_PX);
    expect(barPixelWidth(makeCoords({ barStep: 0 }))).toBe(FALLBACK_NUDGE_PX);
    expect(barPixelWidth(makeCoords({ barStep: Number.NaN }))).toBe(FALLBACK_NUDGE_PX);
  });

  it('measures the slot width from barStep', () => {
    expect(barPixelWidth(makeCoords({ barStep: BAR_MS }))).toBeCloseTo(BAR_PX, 6);
    expect(barPixelWidth(makeCoords({ barStep: 5 * BAR_MS }))).toBeCloseTo(5 * BAR_PX, 6);
  });

  it('is not fooled by a session gap', () => {
    expect(barPixelWidth(gappedCoords())).toBeCloseTo(BAR_PX, 6);
  });
});

describe('nudgeDrawing', () => {
  const coords = makeCoords({ barStep: BAR_MS });

  it('moves one bar per step horizontally and one tick per step vertically', () => {
    const d = frozen(drawingAt('trendline', [[100, 100], [200, 150]]));
    expect(nudgeDrawing(d, coords, 1, 0).points).toEqual([dataAt(110, 100), dataAt(210, 150)]);
    expect(nudgeDrawing(d, coords, -10, 0).points).toEqual([dataAt(0, 100), dataAt(100, 150)]);
    expect(nudgeDrawing(d, coords, 0, 1).points).toEqual([
      { time: timeAt(100), price: 175.01 },
      { time: timeAt(200), price: 162.51 },
    ]);
    expect(nudgeDrawing(d, coords, 0, -10).points[0].price).toBe(174.9);
  });

  it('uses the fallback pixel step without barStep', () => {
    const d = drawingAt('vline', [[100, 100]]);
    expect(nudgeDrawing(d, makeCoords(), 1, 0).points[0].time).toBe(Math.round(timeAt(100 + FALLBACK_NUDGE_PX)));
  });

  it('ignores the axis that cannot affect the drawing and returns the same object', () => {
    const h = drawingAt('hline', [[100, 100]]);
    expect(nudgeDrawing(h, coords, 1, 0)).toBe(h);
    expect(nudgeDrawing(h, coords, 0, 1).points[0].price).toBe(175.01);
    const v = drawingAt('vline', [[100, 100]]);
    expect(nudgeDrawing(v, coords, 0, 1)).toBe(v);
    expect(nudgeDrawing(v, coords, 1, 0).points[0].time).toBe(timeAt(110));
    expect(nudgeDrawing(v, coords, 0, 0)).toBe(v);
  });

  it('steps across a session gap onto the next bar', () => {
    const gapped = gappedCoords();
    const lastBeforeGap = gapped.times[39];
    const firstAfterGap = gapped.times[40];
    const v: Drawing = { ...drawingAt('vline', [[0, 100]]), points: [{ time: lastBeforeGap, price: 150 }] };
    expect(nudgeDrawing(v, gapped, 1, 0).points[0].time).toBe(firstAfterGap);
    const back: Drawing = { ...v, points: [{ time: firstAfterGap, price: 150 }] };
    expect(nudgeDrawing(back, gapped, -1, 0).points[0].time).toBe(lastBeforeGap);
  });
});

describe('copyDrawing', () => {
  it('gives the copy a new id and moves it up, so it does not lie on its original', () => {
    const original = drawingAt('hline', [[100, 100]], { locked: true, hidden: true, text: 'Support' });
    const copy = copyDrawing(original);
    expect(copy.id).not.toBe(original.id);
    expect(copy.points[0].time).toBe(original.points[0].time);
    expect(copy.points[0].price).toBeCloseTo(original.points[0].price * (1 + COPY_PRICE_OFFSET), 10);
    expect(copy.text).toBe('Support');
    expect(copy).not.toHaveProperty('locked');
    expect(copy).not.toHaveProperty('hidden');
    expect(original.locked).toBe(true);
  });
});

describe('withHiddenDrawings', () => {
  const at = (id: string, extra: Partial<Drawing> = {}): Drawing => ({ ...drawingAt('hline', [[10, 10]], extra), id });
  const ids = (list: Drawing[]): string[] => list.map((drawing) => drawing.id);

  it('is the edited list while every drawing was shown', () => {
    const a = at('a');
    expect(withHiddenDrawings([a], [a, at('b')], '1D')).toHaveLength(2);
  });

  it('puts hidden drawings back after the drawing that came before them', () => {
    const [a, b, c, d] = [at('a'), at('b', { hidden: true }), at('c'), at('d', { intervals: ['5m'] })];
    expect(ids(withHiddenDrawings([a, b, c, d], [a, c], '1D'))).toEqual(['a', 'b', 'c', 'd']);
    // The chart reordered, removed and added: the hidden ones keep their place relative to what is still there.
    const e = at('e');
    expect(ids(withHiddenDrawings([a, b, c, d], [c, e], '1D'))).toEqual(['b', 'c', 'd', 'e']);
    expect(ids(withHiddenDrawings([a, b, c, d], [], '1D'))).toEqual(['b', 'd']);
  });

  it('keeps the order of several hidden drawings at the start', () => {
    const [a, b, c] = [at('a', { hidden: true }), at('b', { hidden: true }), at('c')];
    expect(ids(withHiddenDrawings([a, b, c], [c], '1D'))).toEqual(['a', 'b', 'c']);
  });

  it('counts a drawing as shown on the intervals it is limited to', () => {
    const limited = at('l', { intervals: ['5m'] });
    expect(ids(withHiddenDrawings([limited], [], '5m'))).toEqual([]);
    expect(ids(withHiddenDrawings([limited], [], '1D'))).toEqual(['l']);
  });
});

describe('moveInStack', () => {
  const at = (id: string, extra: Partial<Drawing> = {}): Drawing => ({ ...drawingAt('hline', [[10, 10]], extra), id });
  const ids = (list: Drawing[] | null): string[] | null => (list ? list.map((drawing) => drawing.id) : null);
  const [a, b, c, d] = [at('a'), at('b'), at('c'), at('d')];
  const all = [a, b, c, d];

  it('moves to the front and to the back', () => {
    expect(ids(moveInStack(all, 'b', 'front', '1D'))).toEqual(['a', 'c', 'd', 'b']);
    expect(ids(moveInStack(all, 'c', 'back', '1D'))).toEqual(['c', 'a', 'b', 'd']);
  });

  it('moves one step forward and backward', () => {
    expect(ids(moveInStack(all, 'b', 'forward', '1D'))).toEqual(['a', 'c', 'b', 'd']);
    expect(ids(moveInStack(all, 'c', 'backward', '1D'))).toEqual(['a', 'c', 'b', 'd']);
  });

  it('passes drawings that are not shown, which cannot be in the way', () => {
    const hidden = at('x', { hidden: true });
    expect(ids(moveInStack([a, hidden, c], 'a', 'forward', '1D'))).toEqual(['x', 'c', 'a']);
    expect(ids(moveInStack([a, hidden, c], 'c', 'backward', '1D'))).toEqual(['c', 'a', 'x']);
  });

  it('is null when there is nothing to move', () => {
    expect(moveInStack(all, 'd', 'front', '1D')).toBeNull();
    expect(moveInStack(all, 'd', 'forward', '1D')).toBeNull();
    expect(moveInStack(all, 'a', 'back', '1D')).toBeNull();
    expect(moveInStack(all, 'a', 'backward', '1D')).toBeNull();
    expect(moveInStack(all, 'zzz', 'front', '1D')).toBeNull();
    expect(moveInStack([a, at('x', { hidden: true })], 'a', 'forward', '1D')).toBeNull();
    expect(canMoveInStack(all, 'b', 'front', '1D')).toBe(true);
  });

  it('does not change the list it was given', () => {
    moveInStack(all, 'a', 'front', '1D');
    expect(ids(all)).toEqual(['a', 'b', 'c', 'd']);
  });
});
