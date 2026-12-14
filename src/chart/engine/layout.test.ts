import {
  MIN_PANE_HEIGHT,
  MIN_PRICE_AXIS_WIDTH,
  PRICE_PANE_ID,
  TIME_AXIS_HEIGHT,
  computeLayout,
  hitTest,
  layoutsEqual,
  paneAt,
  priceAxisWidthFor,
  toPublicLayout,
} from './layout';

describe('computeLayout', () => {
  it('gives everything above the time axis to the price pane when there are no indicator panes', () => {
    const l = computeLayout(800, 500, [], 60);
    expect(l.panes).toEqual([{ id: PRICE_PANE_ID, top: 0, height: 500 - TIME_AXIS_HEIGHT }]);
    expect(l.plotWidth).toBe(740);
    expect(l.priceAxisWidth).toBe(60);
    expect(l.timeAxisHeight).toBe(TIME_AXIS_HEIGHT);
    expect(l.timeAxisTop).toBe(474);
  });

  it('allocates ~22% per indicator pane on a tall chart, separated by 1 px', () => {
    const l = computeLayout(1000, 826, ['rsi', 'macd'], 60);
    const stackable = 826 - 26 - 2;
    const paneH = Math.round(stackable * 0.22);
    expect(l.panes.map((p) => p.id)).toEqual([PRICE_PANE_ID, 'rsi', 'macd']);
    expect(l.panes[1].height).toBe(paneH);
    expect(l.panes[2].height).toBe(paneH);
    expect(l.panes[0].height).toBe(stackable - 2 * paneH);
    expect(l.panes[1].top).toBe(l.panes[0].height + 1);
    expect(l.panes[2].top).toBe(l.panes[1].top + paneH + 1);
    expect(l.panes[2].top + l.panes[2].height).toBe(l.timeAxisTop);
  });

  it('uses the 72 px minimum on a medium chart', () => {
    const l = computeLayout(600, 300, ['rsi'], 56);
    expect(l.panes[1].height).toBe(MIN_PANE_HEIGHT);
    expect(l.panes[0].height).toBe(300 - 26 - 1 - 72);
  });

  it('shrinks indicator panes evenly so the price pane keeps at least 45%', () => {
    const ids = ['a', 'b', 'c', 'd'];
    const l = computeLayout(600, 400, ids, 56);
    const stackable = 400 - 26 - ids.length;
    const heights = l.panes.slice(1).map((p) => p.height);
    expect(new Set(heights).size).toBe(1);
    expect(heights[0]).toBeLessThan(MIN_PANE_HEIGHT);
    expect(l.panes[0].height).toBeGreaterThanOrEqual(stackable * 0.45);
    const total = l.panes.reduce((sum, p) => sum + p.height, 0) + ids.length;
    expect(total).toBe(l.timeAxisTop);
  });

  it('never produces negative sizes for tiny or zero containers', () => {
    for (const [w, h] of [
      [0, 0],
      [10, 10],
      [40, 30],
      [-5, -5],
    ]) {
      const l = computeLayout(w, h, ['x', 'y'], 56);
      expect(l.plotWidth).toBeGreaterThanOrEqual(0);
      expect(l.priceAxisWidth).toBeGreaterThanOrEqual(0);
      expect(l.timeAxisHeight).toBeGreaterThanOrEqual(0);
      for (const p of l.panes) {
        expect(p.height).toBeGreaterThanOrEqual(0);
        expect(p.top).toBeGreaterThanOrEqual(0);
        expect(p.top + p.height).toBeLessThanOrEqual(Math.max(0, h));
      }
    }
  });
});

describe('layout helpers', () => {
  it('compares layouts structurally', () => {
    const a = computeLayout(800, 500, ['rsi'], 60);
    const b = computeLayout(800, 500, ['rsi'], 60);
    expect(layoutsEqual(a, b)).toBe(true);
    expect(layoutsEqual(a, toPublicLayout(b))).toBe(true);
    expect(layoutsEqual(a, computeLayout(800, 501, ['rsi'], 60))).toBe(false);
    expect(layoutsEqual(a, computeLayout(800, 500, ['macd'], 60))).toBe(false);
    expect(layoutsEqual(a, computeLayout(800, 500, [], 60))).toBe(false);
    expect(layoutsEqual(a, null)).toBe(false);
    expect(layoutsEqual(null, null)).toBe(true);
  });

  it('sizes the price axis from its widest label with a 56 px floor', () => {
    expect(priceAxisWidthFor(0)).toBe(MIN_PRICE_AXIS_WIDTH);
    expect(priceAxisWidthFor(20)).toBe(MIN_PRICE_AXIS_WIDTH);
    expect(priceAxisWidthFor(70)).toBe(88);
    expect(priceAxisWidthFor(70.4) % 2).toBe(0);
    expect(priceAxisWidthFor(NaN)).toBe(MIN_PRICE_AXIS_WIDTH);
  });

  it('hit-tests plot, axes and separators', () => {
    const l = computeLayout(800, 500, ['rsi'], 60);
    const rsi = l.panes[1];
    expect(hitTest(l, 100, 100)).toEqual({ region: 'plot', pane: 0 });
    expect(hitTest(l, 100, rsi.top + 5)).toEqual({ region: 'plot', pane: 1 });
    expect(hitTest(l, 770, 100)).toEqual({ region: 'priceAxis', pane: 0 });
    expect(hitTest(l, 770, rsi.top + 5)).toEqual({ region: 'priceAxis', pane: 1 });
    expect(hitTest(l, 100, 490)).toEqual({ region: 'timeAxis', pane: -1 });
    expect(hitTest(l, 790, 490).region).toBe('timeAxis');
    expect(hitTest(l, 100, rsi.top - 1).region).toBe('none');
    expect(hitTest(l, -1, 10).region).toBe('none');
    expect(hitTest(l, 800, 10).region).toBe('none');
    expect(paneAt(l, rsi.top)).toBe(1);
    expect(paneAt(l, 499)).toBe(-1);
  });
});
