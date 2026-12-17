import { act, render } from '@testing-library/react';
import type { Drawing } from '../chart/drawings/types';
import { resetChartStore, snapshotOf, useChartStore } from './chartStore';
import {
  MAX_LAYOUTS,
  captureSnapshot,
  createDirtyCheck,
  isLayoutDirty,
  resetLayoutStore,
  sanitizeLayouts,
  selectActiveLayout,
  snapshotsEqual,
  useLayoutDirty,
  useLayoutStore,
} from './layoutStore';
import { fakeMarket } from './testing/fakeData';
import { cloneJson } from './validate';

vi.mock('../data', async () => (await import('./testing/fakeData')).fakeDataModule);
vi.mock('../indicators', async () => (await import('./testing/fakeIndicators')).fakeIndicatorsModule);

const layouts = () => useLayoutStore.getState();
const chart = () => useChartStore.getState();
/** The live chart state as a snapshot, by reference (not cloned, so -0 and friends survive). */
const snapshotOfChart = () => snapshotOf(chart());

function line(id: string): Drawing {
  return {
    id,
    type: 'trendline',
    points: [
      { time: 1_000, price: 10 },
      { time: 2_000, price: 20 },
    ],
    color: '#4f8ff7',
    lineWidth: 2,
    lineStyle: 'solid',
  };
}

function saveAs(name: string): string {
  const result = layouts().saveLayoutAs(name);
  if (!result.ok) throw new Error(result.error);
  return result.id;
}

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date('2026-03-02T10:00:00Z'));
  localStorage.clear();
  fakeMarket.reset();
  resetChartStore();
  resetLayoutStore();
});

afterEach(() => {
  vi.useRealTimers();
});

describe('saving', () => {
  it('saves the current chart as a named, active layout', () => {
    chart().setSymbol('ETHUSDT');
    chart().setDrawings('ETHUSDT', [line('a')]);
    const id = saveAs('  Swing  setup ');
    const saved = layouts().layouts[0];
    expect(saved).toMatchObject({
      id,
      name: 'Swing setup',
      createdAt: Date.parse('2026-03-02T10:00:00Z'),
      updatedAt: Date.parse('2026-03-02T10:00:00Z'),
    });
    expect(saved.snapshot).toEqual(captureSnapshot());
    expect(Object.keys(saved.snapshot).sort()).toEqual([
      'chartType',
      'drawingsBySymbol',
      'drawingsVisible',
      'indicators',
      'interval',
      'magnet',
      'showVolume',
      'symbol',
    ]);
    expect(layouts().activeLayoutId).toBe(id);
    expect(selectActiveLayout(layouts())).toBe(saved);
  });

  it('stores a deep copy that later chart edits cannot reach', () => {
    chart().setDrawings('BTCUSDT', [line('a')]);
    saveAs('Mine');
    const snapshot = layouts().layouts[0].snapshot;
    expect(snapshot.drawingsBySymbol.BTCUSDT).not.toBe(chart().drawingsBySymbol.BTCUSDT);
    expect(snapshot.indicators).not.toBe(chart().indicators);
    expect(snapshot.indicators[0]).not.toBe(chart().indicators[0]);

    chart().updateDrawing('BTCUSDT', 'a', { lineWidth: 4 });
    chart().updateIndicator(chart().indicators[0].id, { params: { period: 7 } });
    expect(snapshot.drawingsBySymbol.BTCUSDT[0].lineWidth).toBe(2);
    expect(snapshot.indicators[0].params.period).toBe(20);
  });

  it('applies the same name rules as watchlists', () => {
    saveAs('Mine');
    expect(layouts().saveLayoutAs('')).toEqual({ ok: false, error: 'Layout name is required.' });
    expect(layouts().saveLayoutAs('   ')).toMatchObject({ ok: false });
    expect(layouts().saveLayoutAs('x'.repeat(33))).toEqual({ ok: false, error: 'Layout name can be at most 32 characters.' });
    expect(layouts().saveLayoutAs('MINE')).toEqual({ ok: false, error: 'A layout named "MINE" already exists.' });
    expect(layouts().layouts).toHaveLength(1);
  });

  it('allows at most 30 layouts', () => {
    for (let i = 0; i < MAX_LAYOUTS; i += 1) saveAs(`Layout ${i}`);
    expect(layouts().saveLayoutAs('Overflow')).toMatchObject({ ok: false, error: expect.stringContaining('up to 30') });
    expect(layouts().duplicateLayout(layouts().layouts[0].id)).toMatchObject({ ok: false });
    expect(layouts().layouts).toHaveLength(MAX_LAYOUTS);
  });

  it('overwrites the active layout with the current chart', () => {
    const id = saveAs('Mine');
    vi.setSystemTime(new Date('2026-03-02T11:00:00Z'));
    chart().setChartType('area');
    expect(layouts().saveActiveLayout()).toEqual({ ok: true });
    const saved = layouts().layouts[0];
    expect(saved.id).toBe(id);
    expect(saved.snapshot.chartType).toBe('area');
    expect(saved.createdAt).toBe(Date.parse('2026-03-02T10:00:00Z'));
    expect(saved.updatedAt).toBe(Date.parse('2026-03-02T11:00:00Z'));
  });

  it('cannot overwrite when no layout is active', () => {
    expect(layouts().saveActiveLayout()).toMatchObject({ ok: false });
    saveAs('Mine');
    layouts().detachLayout();
    expect(layouts().activeLayoutId).toBeNull();
    expect(layouts().saveActiveLayout()).toMatchObject({ ok: false });
  });
});

describe('loading', () => {
  it('round-trips a layout: save, change everything, load', () => {
    chart().setSymbol('ETHUSDT');
    chart().setInterval('4h');
    chart().setChartType('bars');
    chart().toggleVolume();
    chart().toggleMagnet();
    chart().toggleDrawingsVisible();
    chart().addIndicator('macd');
    chart().setDrawings('ETHUSDT', [line('m1')]);
    chart().setDrawings('SOLUSDT', [line('n1'), line('n2')]);
    const expected = captureSnapshot();
    const id = saveAs('Round trip');

    chart().setSymbol('BTCUSDT');
    chart().setInterval('1m');
    chart().setChartType('line');
    chart().toggleVolume();
    chart().toggleMagnet();
    chart().toggleDrawingsVisible();
    for (const instance of chart().indicators) chart().removeIndicator(instance.id);
    chart().clearDrawings('SOLUSDT');
    chart().setDrawings('BTCUSDT', [line('a1')]);
    layouts().detachLayout();

    expect(layouts().loadLayout(id)).toEqual({ ok: true });
    expect(captureSnapshot()).toEqual(expected);
    expect(layouts().activeLayoutId).toBe(id);
    expect(isLayoutDirty()).toBe(false);
  });

  it('applies the snapshot in a single chart update and clears undo history', () => {
    chart().setDrawings('BTCUSDT', [line('a')]);
    const id = saveAs('Mine');
    chart().setDrawings('BTCUSDT', [line('a'), line('b')]);
    expect(chart().canUndo).toBe(true);

    let updates = 0;
    const unsubscribe = useChartStore.subscribe(() => {
      updates += 1;
    });
    layouts().loadLayout(id);
    unsubscribe();
    expect(updates).toBe(1);
    expect(chart().canUndo).toBe(false);
    expect(chart().drawingsBySymbol.BTCUSDT).toHaveLength(1);
  });

  it('gives the chart its own copy, so chart edits do not change the saved layout', () => {
    chart().setDrawings('BTCUSDT', [line('a')]);
    const id = saveAs('Mine');
    layouts().loadLayout(id);
    chart().updateDrawing('BTCUSDT', 'a', { color: '#e5645a' });
    expect(layouts().layouts[0].snapshot.drawingsBySymbol.BTCUSDT[0].color).toBe('#4f8ff7');
    expect(isLayoutDirty()).toBe(true);
  });

  it('reports an unknown layout', () => {
    expect(layouts().loadLayout('missing')).toEqual({ ok: false, error: 'That layout no longer exists.' });
  });
});

describe('rename, duplicate, delete', () => {
  it('renames a layout with the usual rules', () => {
    const a = saveAs('Alpha');
    saveAs('Beta');
    vi.setSystemTime(new Date('2026-03-02T12:00:00Z'));
    expect(layouts().renameLayout(a, ' Gamma ')).toEqual({ ok: true });
    expect(layouts().layouts[0]).toMatchObject({ name: 'Gamma', updatedAt: Date.parse('2026-03-02T12:00:00Z') });
    expect(layouts().renameLayout(a, 'GAMMA').ok).toBe(true);
    expect(layouts().renameLayout(a, 'beta')).toMatchObject({ ok: false });
    expect(layouts().renameLayout(a, '')).toMatchObject({ ok: false });
    expect(layouts().renameLayout('missing', 'Delta')).toMatchObject({ ok: false });
  });

  it('duplicates a layout next to the original without changing the active layout', () => {
    const a = saveAs('Alpha');
    const b = saveAs('Beta');
    const copy = layouts().duplicateLayout(a);
    expect(copy.ok).toBe(true);
    if (!copy.ok) return;
    expect(layouts().layouts.map((layout) => layout.name)).toEqual(['Alpha', 'Alpha copy', 'Beta']);
    expect(layouts().activeLayoutId).toBe(b);
    const [original, duplicate] = layouts().layouts;
    expect(duplicate.id).toBe(copy.id);
    expect(duplicate.snapshot).toEqual(original.snapshot);
    expect(duplicate.snapshot).not.toBe(original.snapshot);
    expect(layouts().duplicateLayout('missing')).toMatchObject({ ok: false });
  });

  it('deletes a layout, detaching it when it was active', () => {
    const a = saveAs('Alpha');
    const b = saveAs('Beta');
    expect(layouts().deleteLayout(a)).toEqual({ ok: true });
    expect(layouts().activeLayoutId).toBe(b);
    const before = captureSnapshot();
    expect(layouts().deleteLayout(b)).toEqual({ ok: true });
    expect(layouts()).toMatchObject({ layouts: [], activeLayoutId: null });
    expect(captureSnapshot()).toEqual(before);
    expect(layouts().deleteLayout(b)).toMatchObject({ ok: false });
  });
});

describe('dirty detection', () => {
  it('is false without an active layout and right after saving', () => {
    expect(isLayoutDirty()).toBe(false);
    chart().setChartType('area');
    expect(isLayoutDirty()).toBe(false);
    saveAs('Mine');
    expect(isLayoutDirty()).toBe(false);
  });

  it('turns true for every layout-relevant change and false again when reverted', () => {
    saveAs('Mine');
    const edits: [string, () => void, () => void][] = [
      ['symbol', () => chart().setSymbol('ETHUSDT'), () => chart().setSymbol('BTCUSDT')],
      ['interval', () => chart().setInterval('1h'), () => chart().setInterval('1D')],
      ['chart type', () => chart().setChartType('line'), () => chart().setChartType('candles')],
      ['volume', () => chart().toggleVolume(), () => chart().toggleVolume()],
      ['magnet', () => chart().toggleMagnet(), () => chart().toggleMagnet()],
      ['drawing visibility', () => chart().toggleDrawingsVisible(), () => chart().toggleDrawingsVisible()],
      ['drawings', () => chart().setDrawings('BTCUSDT', [line('a')]), () => chart().clearDrawings('BTCUSDT')],
      [
        'indicator parameters',
        () => chart().updateIndicator(chart().indicators[0].id, { params: { period: 9 } }),
        () => chart().updateIndicator(chart().indicators[0].id, { params: { period: 20 } }),
      ],
    ];
    for (const [label, change, revert] of edits) {
      change();
      expect(isLayoutDirty(), `${label} changed`).toBe(true);
      revert();
      expect(isLayoutDirty(), `${label} reverted`).toBe(false);
    }
  });

  it('ignores state that is not part of a layout', () => {
    chart().setDrawings('BTCUSDT', [line('a')]);
    saveAs('Mine');
    chart().setActiveTool('fib');
    chart().selectDrawing('a');
    chart().setActiveTool('cursor');
    chart().applyRangePreset('1Y');
    chart().selectDrawing(null);
    chart().setDrawingStyle({ lineStyle: 'dashed' });
    expect(chart().interval).toBe('1D');
    expect(chart().drawingStyle.lineStyle).toBe('dashed');
    expect(isLayoutDirty()).toBe(false);
  });

  it('is cleared by saving and by loading', () => {
    const id = saveAs('Mine');
    chart().setChartType('area');
    expect(isLayoutDirty()).toBe(true);
    layouts().saveActiveLayout();
    expect(isLayoutDirty()).toBe(false);
    chart().setChartType('bars');
    layouts().loadLayout(id);
    expect(chart().chartType).toBe('area');
    expect(isLayoutDirty()).toBe(false);
  });

  it('compares structurally, not by reference or key order', () => {
    chart().setDrawings('BTCUSDT', [line('a')]);
    const snapshot = captureSnapshot();
    const reordered = cloneJson(snapshot);
    reordered.indicators = reordered.indicators.map((instance) => ({
      visible: instance.visible,
      colors: instance.colors,
      params: Object.fromEntries(Object.entries(instance.params).reverse()),
      type: instance.type,
      id: instance.id,
    }));
    expect(snapshotsEqual(snapshot, reordered)).toBe(true);
    reordered.drawingsBySymbol.BTCUSDT[0].points[1].price += 1;
    expect(snapshotsEqual(snapshot, reordered)).toBe(false);
  });

  it('does not report a saved layout as edited because a drawing sits at a price of negative zero', () => {
    // Rounding a small negative price to the tick grid yields -0, which JSON stores as 0.
    const level: Drawing = { id: 'zero', type: 'hline', points: [{ time: 1_000, price: -0 }], color: '#4f8ff7', lineWidth: 2, lineStyle: 'solid' };
    chart().setDrawings('BTCUSDT', [level]);
    expect(Object.is(chart().drawingsBySymbol.BTCUSDT[0].points[0].price, -0)).toBe(true);
    const id = saveAs('Zero line');
    expect(isLayoutDirty()).toBe(false);
    expect(snapshotsEqual(snapshotOfChart(), selectActiveLayout(layouts())!.snapshot)).toBe(true);
    chart().toggleMagnet();
    expect(isLayoutDirty()).toBe(true);
    layouts().loadLayout(id);
    expect(isLayoutDirty()).toBe(false);
  });

  it('memoises: unrelated chart updates do not trigger a structural comparison', () => {
    const check = createDirtyCheck();
    const saved = captureSnapshot();
    const indicators = chart().indicators;
    let reads = 0;
    const watched = new Proxy(indicators, {
      get(target, key, receiver) {
        if (key === 'length') reads += 1;
        return Reflect.get(target, key, receiver) as unknown;
      },
    });
    const state = { ...captureSnapshot(), indicators: watched };
    saved.indicators = cloneJson(indicators);

    expect(check(state, saved)).toBe(false);
    const afterFirst = reads;
    expect(afterFirst).toBeGreaterThan(0);

    // Same field identities (an unrelated update produces a new state object, same fields).
    expect(check({ ...state }, saved)).toBe(false);
    expect(check({ ...state }, saved)).toBe(false);
    expect(reads).toBe(afterFirst);

    // A layout-relevant field changed (the last one compared, so every field is re-examined).
    expect(check({ ...state, drawingsVisible: !state.drawingsVisible }, saved)).toBe(true);
    expect(reads).toBeGreaterThan(afterFirst);

    // A different saved snapshot (same chart fields) also invalidates the memo.
    expect(check({ ...state }, saved)).toBe(false);
    const primed = reads;
    expect(check({ ...state }, saved)).toBe(false);
    expect(reads).toBe(primed);
    expect(check({ ...state }, { ...saved })).toBe(false);
    expect(reads).toBeGreaterThan(primed);
  });

  it('useLayoutDirty re-renders only when the answer flips', () => {
    let renders = 0;
    let latest = false;
    function Probe() {
      latest = useLayoutDirty();
      renders += 1;
      return null;
    }
    render(<Probe />);
    expect(latest).toBe(false);
    act(() => {
      saveAs('Mine');
    });
    const baseline = renders;

    act(() => {
      chart().setActiveTool('rect');
      chart().setActiveTool('cursor');
      chart().applyRangePreset('1Y');
    });
    expect(renders).toBe(baseline);
    expect(latest).toBe(false);

    act(() => {
      chart().setChartType('area');
    });
    expect(latest).toBe(true);
    expect(renders).toBe(baseline + 1);

    act(() => {
      chart().toggleVolume();
      chart().toggleMagnet();
    });
    expect(renders).toBe(baseline + 1);

    act(() => {
      layouts().saveActiveLayout();
    });
    expect(latest).toBe(false);

    act(() => {
      chart().setChartType('line');
    });
    expect(latest).toBe(true);
    act(() => {
      layouts().detachLayout();
    });
    expect(latest).toBe(false);
  });
});

describe('sanitizeLayouts', () => {
  it('returns no layouts for garbage', () => {
    for (const raw of [undefined, null, 1, 'x', [], {}, { layouts: {} }]) {
      expect(sanitizeLayouts(raw)).toEqual({ layouts: [], activeLayoutId: null });
    }
  });

  it('drops entries without a snapshot and repairs the rest', () => {
    const snapshot = captureSnapshot();
    const result = sanitizeLayouts({
      layouts: [
        { id: 'a', name: 'Alpha', createdAt: 10, updatedAt: 5, snapshot },
        { id: 'a', name: 'alpha', createdAt: 'yesterday', snapshot: { symbol: 'NOPE', interval: '1W' } },
        { id: 'c', name: 'No snapshot' },
        { id: 'd', name: 'Bad snapshot', snapshot: [] },
        'junk',
      ],
      activeLayoutId: 'c',
    });
    expect(result.layouts.map((layout) => layout.name)).toEqual(['Alpha', 'alpha 2']);
    expect(result.layouts[0]).toMatchObject({ id: 'a', createdAt: 10, updatedAt: 10 });
    expect(result.layouts[0].snapshot).toEqual(snapshot);
    expect(result.layouts[1].id).not.toBe('a');
    expect(result.layouts[1]).toMatchObject({ createdAt: 0, updatedAt: 0 });
    expect(result.layouts[1].snapshot).toMatchObject({ symbol: 'BTCUSDT', interval: '1W', chartType: 'candles', drawingsBySymbol: {} });
    expect(result.activeLayoutId).toBeNull();
  });

  it('keeps a valid active id and caps the list', () => {
    const snapshot = captureSnapshot();
    const many = Array.from({ length: 40 }, (_, i) => ({ id: `l${i}`, name: `Layout ${i}`, createdAt: i, updatedAt: i, snapshot }));
    const result = sanitizeLayouts({ layouts: many, activeLayoutId: 'l3' });
    expect(result.layouts).toHaveLength(MAX_LAYOUTS);
    expect(result.activeLayoutId).toBe('l3');
    expect(sanitizeLayouts({ layouts: many, activeLayoutId: 'l35' }).activeLayoutId).toBeNull();
  });
});
