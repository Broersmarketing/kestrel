import type { Drawing } from '../chart/drawings/types';
import type { IndicatorType } from '../indicators/types';
import type { Interval, RangePreset } from '../types';
import {
  DRAWING_HISTORY_LIMIT,
  resetChartStore,
  sanitizeChartData,
  selectDrawings,
  selectSelectedDrawing,
  snapshotOf,
  useChartStore,
} from './chartStore';
import { rangePresetDef, rangePresetWindow } from './range';
import { DEFAULT_DRAWING_STYLE, MAX_DRAWINGS_PER_SYMBOL, MAX_INDICATORS } from './sanitize';
import { fakeMarket } from './testing/fakeData';

vi.mock('../data', async () => (await import('./testing/fakeData')).fakeDataModule);
vi.mock('../indicators', async () => (await import('./testing/fakeIndicators')).fakeIndicatorsModule);

const store = () => useChartStore.getState();

let drawingCounter = 0;
function line(overrides: Partial<Drawing> = {}): Drawing {
  drawingCounter += 1;
  return {
    id: `d${drawingCounter}`,
    type: 'trendline',
    points: [
      { time: 1_000, price: 10 },
      { time: 2_000, price: 20 },
    ],
    color: '#4f8ff7',
    lineWidth: 2,
    lineStyle: 'solid',
    ...overrides,
  };
}

beforeEach(() => {
  localStorage.clear();
  fakeMarket.reset();
  resetChartStore();
});

describe('defaults', () => {
  it('starts on BTCUSDT daily candles with EMA 20, EMA 50 and RSI 14', () => {
    const state = store();
    expect(state).toMatchObject({
      symbol: 'BTCUSDT',
      interval: '1D',
      chartType: 'candles',
      showVolume: true,
      magnet: false,
      drawingsVisible: true,
      drawingsBySymbol: {},
      drawingStyle: DEFAULT_DRAWING_STYLE,
      recentSymbols: ['BTCUSDT'],
      activeTool: 'cursor',
      selectedDrawingId: null,
      rangeRequest: null,
      activeRangePreset: null,
      canUndo: false,
      canRedo: false,
    });
    expect(state.indicators.map((instance) => [instance.type, instance.params.period])).toEqual([
      ['ema', 20],
      ['ema', 50],
      ['rsi', 14],
    ]);
    expect(new Set(state.indicators.map((instance) => instance.id)).size).toBe(3);
  });

  it('creates fresh default indicators on every reset', () => {
    const before = store().indicators.map((instance) => instance.id);
    resetChartStore();
    const after = store().indicators.map((instance) => instance.id);
    expect(after.some((id) => before.includes(id))).toBe(false);
  });
});

describe('setSymbol', () => {
  it('charts a known symbol canonically and records it as most recent', () => {
    expect(store().setSymbol(' ethusdt ')).toEqual({ ok: true });
    expect(store().symbol).toBe('ETHUSDT');
    expect(store().recentSymbols).toEqual(['ETHUSDT', 'BTCUSDT']);
  });

  it('rejects unknown symbols and leaves the chart alone', () => {
    expect(store().setSymbol('NOPE')).toEqual({ ok: false, error: '"NOPE" is not a known symbol.' });
    expect(store().setSymbol('')).toEqual({ ok: false, error: 'Choose a symbol.' });
    expect(store().symbol).toBe('BTCUSDT');
  });

  it('clears the selection and disarms the tool', () => {
    const drawing = line();
    store().setDrawings('BTCUSDT', [drawing]);
    store().selectDrawing(drawing.id);
    store().setActiveTool('cursor');
    store().setSymbol('ETHUSDT');
    expect(store().selectedDrawingId).toBeNull();

    store().setActiveTool('fib');
    store().setSymbol('SOLUSDT');
    expect(store().activeTool).toBe('cursor');
  });

  it('keeps a most-recently-used list of 8 without repeats', () => {
    for (const symbol of ['ETHUSDT', 'SOLUSDT', 'ADAUSDT', 'XRPUSDT', 'LTCUSDT', 'BTC-PERP', 'ETH-PERP', 'SOL-PERP', 'XRP-PERP']) store().setSymbol(symbol);
    expect(store().recentSymbols).toEqual(['XRP-PERP', 'SOL-PERP', 'ETH-PERP', 'BTC-PERP', 'LTCUSDT', 'XRPUSDT', 'ADAUSDT', 'SOLUSDT']);
    store().setSymbol('BTC-PERP');
    expect(store().recentSymbols).toEqual(['BTC-PERP', 'XRP-PERP', 'SOL-PERP', 'ETH-PERP', 'LTCUSDT', 'XRPUSDT', 'ADAUSDT', 'SOLUSDT']);
  });

  it('re-issues the range request for the new symbol while a preset is active', () => {
    store().applyRangePreset('1M');
    const first = store().rangeRequest;
    store().clearRangeRequest(first?.nonce);
    store().setSymbol('ETHUSDT');
    expect(store().activeRangePreset).toBe('1M');
    expect(store().rangeRequest?.preset).toBe('1M');
    expect(store().rangeRequest?.nonce).toBeGreaterThan(first?.nonce ?? 0);
  });

  it('is a no-op when the symbol is already charted', () => {
    const before = store();
    expect(store().setSymbol('btcusdt')).toEqual({ ok: true });
    expect(store()).toBe(before);
  });
});

describe('interval and range presets', () => {
  it('sets a valid interval and ignores an invalid one', () => {
    store().setInterval('15m');
    expect(store().interval).toBe('15m');
    store().setInterval('2h' as Interval);
    expect(store().interval).toBe('15m');
  });

  it('applies a preset: interval, active preset and a fresh request', () => {
    store().applyRangePreset('5D');
    expect(store()).toMatchObject({ interval: '15m', activeRangePreset: '5D' });
    const first = store().rangeRequest;
    expect(first?.preset).toBe('5D');

    store().applyRangePreset('5D');
    expect(store().rangeRequest?.nonce).toBeGreaterThan(first?.nonce ?? 0);
  });

  it('uses the interval from RANGE_PRESETS for every preset', () => {
    const expected: Record<RangePreset, Interval> = {
      '1D': '5m',
      '5D': '15m',
      '1M': '1h',
      '3M': '4h',
      '6M': '1D',
      YTD: '1D',
      '1Y': '1D',
      '5Y': '1W',
      ALL: '1W',
    };
    for (const [preset, interval] of Object.entries(expected) as [RangePreset, Interval][]) {
      store().applyRangePreset(preset);
      expect(store().interval).toBe(interval);
      expect(store().activeRangePreset).toBe(preset);
    }
  });

  it('ignores an unknown preset', () => {
    store().applyRangePreset('2W' as RangePreset);
    expect(store().rangeRequest).toBeNull();
    expect(store().interval).toBe('1D');
  });

  it('clears the active preset and the pending request when the user picks an interval', () => {
    store().applyRangePreset('1Y');
    store().setInterval('1D');
    expect(store()).toMatchObject({ interval: '1D', activeRangePreset: null, rangeRequest: null });
  });

  it('lets the chart consume a request by nonce', () => {
    store().applyRangePreset('1M');
    const nonce = store().rangeRequest?.nonce ?? -1;
    store().clearRangeRequest(nonce - 1);
    expect(store().rangeRequest).not.toBeNull();
    store().clearRangeRequest(nonce);
    expect(store().rangeRequest).toBeNull();
    expect(store().activeRangePreset).toBe('1M');

    store().applyRangePreset('1M');
    store().clearRangeRequest();
    expect(store().rangeRequest).toBeNull();
    store().clearActiveRangePreset();
    expect(store().activeRangePreset).toBeNull();
    expect(store().interval).toBe('1h');
  });

  it('computes preset windows', () => {
    const now = Date.UTC(2026, 5, 15, 12);
    expect(rangePresetWindow('1D', now)).toEqual({ from: now - 86_400_000, to: now });
    expect(rangePresetWindow('1Y', now)).toEqual({ from: now - 365 * 86_400_000, to: now });
    expect(rangePresetWindow('YTD', now)).toEqual({ from: Date.UTC(2026, 0, 1), to: now });
    expect(rangePresetWindow('ALL', now)).toEqual({ from: null, to: now });
    expect(rangePresetDef('3M')?.interval).toBe('4h');
    expect(rangePresetDef('nope')).toBeUndefined();
  });
});

describe('view options and tools', () => {
  it('changes the chart type, ignoring unknown types', () => {
    store().setChartType('area');
    expect(store().chartType).toBe('area');
    store().setChartType('renko' as never);
    expect(store().chartType).toBe('area');
  });

  it('toggles volume, magnet and drawing visibility', () => {
    store().toggleVolume();
    store().toggleMagnet();
    store().toggleDrawingsVisible();
    expect(store()).toMatchObject({ showVolume: false, magnet: true, drawingsVisible: false });
    store().toggleVolume();
    expect(store().showVolume).toBe(true);
  });

  it('arms a tool, clearing the selection, and ignores unknown tools', () => {
    const drawing = line();
    store().setDrawings('BTCUSDT', [drawing]);
    store().selectDrawing(drawing.id);
    store().setActiveTool('rect');
    expect(store()).toMatchObject({ activeTool: 'rect', selectedDrawingId: null });
    store().setActiveTool('laser' as never);
    expect(store().activeTool).toBe('rect');
    store().setActiveTool('cursor');
    expect(store().activeTool).toBe('cursor');
  });

  it('selects and deselects drawings', () => {
    const drawing = line();
    store().setDrawings('BTCUSDT', [drawing]);
    store().selectDrawing(drawing.id);
    expect(selectSelectedDrawing(store())).toBe(drawing);
    store().selectDrawing(null);
    expect(selectSelectedDrawing(store())).toBeNull();
    store().selectDrawing('ghost');
    expect(selectSelectedDrawing(store())).toBeNull();
  });
});

describe('indicators', () => {
  it('adds an indicator with a unique id', () => {
    const result = store().addIndicator('macd');
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(store().indicators).toHaveLength(4);
    expect(store().indicators[3]).toMatchObject({ id: result.id, type: 'macd', visible: true });
    expect(store().indicators[3].colors).toHaveLength(2);
  });

  it('rejects an unknown indicator type', () => {
    expect(store().addIndicator('ichimoku' as IndicatorType)).toEqual({ ok: false, error: 'That indicator is not available.' });
    expect(store().indicators).toHaveLength(3);
  });

  it('allows at most 12 indicators', () => {
    for (let i = store().indicators.length; i < MAX_INDICATORS; i += 1) expect(store().addIndicator('sma').ok).toBe(true);
    expect(store().indicators).toHaveLength(MAX_INDICATORS);
    const overflow = store().addIndicator('sma');
    expect(overflow).toMatchObject({ ok: false, error: expect.stringContaining('up to 12') });
    expect(store().indicators).toHaveLength(MAX_INDICATORS);
    expect(new Set(store().indicators.map((instance) => instance.id)).size).toBe(MAX_INDICATORS);
  });

  it('sanitises parameter updates through the indicator library', () => {
    const [ema] = store().indicators;
    expect(store().updateIndicator(ema.id, { params: { period: 9_999 } })).toEqual({ ok: true });
    expect(store().indicators[0].params).toEqual({ period: 500, source: 'close' });

    store().updateIndicator(ema.id, { params: { period: Number.NaN, source: 'bogus' as never, extra: 3 } });
    expect(store().indicators[0].params).toEqual({ period: 20, source: 'close' });

    store().updateIndicator(ema.id, { params: { source: 'high' } });
    expect(store().indicators[0].params).toEqual({ period: 20, source: 'high' });
  });

  it('updates colours slot by slot and visibility', () => {
    const [ema] = store().indicators;
    const original = ema.colors[0];
    store().updateIndicator(ema.id, { colors: ['#e5645a', '#ffffff'] });
    expect(store().indicators[0].colors).toEqual(['#e5645a']);
    store().updateIndicator(ema.id, { colors: ['javascript:alert(1)'] });
    expect(store().indicators[0].colors).toEqual(['#e5645a']);
    store().updateIndicator(ema.id, { colors: [] });
    expect(store().indicators[0].colors).toEqual(['#e5645a']);
    expect(original).not.toBe('#e5645a');

    store().updateIndicator(ema.id, { visible: false });
    expect(store().indicators[0].visible).toBe(false);
  });

  it('does not touch state for a patch that changes nothing, and reports unknown ids', () => {
    const [ema] = store().indicators;
    const before = store().indicators;
    expect(store().updateIndicator(ema.id, { params: { period: 20 } })).toEqual({ ok: true });
    expect(store().updateIndicator(ema.id, {})).toEqual({ ok: true });
    expect(store().indicators).toBe(before);
    expect(store().updateIndicator('missing', { visible: false })).toMatchObject({ ok: false });
  });

  it('treats a patch that is not an object as an empty patch instead of throwing', () => {
    const [ema] = store().indicators;
    const before = store().indicators;
    for (const patch of [null, undefined, 'visible', 7, []]) {
      expect(store().updateIndicator(ema.id, patch as never)).toEqual({ ok: true });
    }
    expect(store().indicators).toBe(before);
  });

  it('removes, toggles and reorders indicators', () => {
    const [ema20, ema50, rsi] = store().indicators;
    store().toggleIndicatorVisible(ema50.id);
    expect(store().indicators[1].visible).toBe(false);
    store().toggleIndicatorVisible(ema50.id);
    expect(store().indicators[1].visible).toBe(true);

    store().moveIndicator(rsi.id, 0);
    expect(store().indicators.map((instance) => instance.id)).toEqual([rsi.id, ema20.id, ema50.id]);
    store().moveIndicator(rsi.id, 99);
    expect(store().indicators.map((instance) => instance.id)).toEqual([ema20.id, ema50.id, rsi.id]);

    const before = store().indicators;
    store().moveIndicator('missing', 0);
    store().moveIndicator(rsi.id, 2);
    store().toggleIndicatorVisible('missing');
    store().removeIndicator('missing');
    expect(store().indicators).toBe(before);

    store().removeIndicator(ema20.id);
    expect(store().indicators.map((instance) => instance.id)).toEqual([ema50.id, rsi.id]);
  });
});

describe('drawings', () => {
  it('stores drawings per symbol and exposes the current symbol\'s list', () => {
    const a = line();
    const b = line({ type: 'hline', points: [{ time: 5, price: 6 }] });
    expect(store().setDrawings('btcusdt', [a])).toEqual({ ok: true });
    expect(store().setDrawings('ETHUSDT', [b])).toEqual({ ok: true });
    expect(store().drawingsBySymbol).toEqual({ BTCUSDT: [a], ETHUSDT: [b] });
    expect(selectDrawings(store())).toEqual([a]);
    store().setSymbol('SOLUSDT');
    expect(selectDrawings(store())).toBe(selectDrawings(store()));
    expect(selectDrawings(store())).toEqual([]);
  });

  it('rejects drawings for an unknown symbol', () => {
    expect(store().setDrawings('NOPE', [line()])).toMatchObject({ ok: false });
    expect(store().drawingsBySymbol).toEqual({});
    expect(store().canUndo).toBe(false);
  });

  it('treats an identical list as a no-op with no undo step', () => {
    const a = line();
    store().setDrawings('BTCUSDT', [a]);
    const before = store();
    store().setDrawings('BTCUSDT', [a]);
    expect(store()).toBe(before);
  });

  it('removes the symbol key when its last drawing goes', () => {
    const a = line();
    store().setDrawings('BTCUSDT', [a]);
    store().setDrawings('BTCUSDT', []);
    expect(store().drawingsBySymbol).toEqual({});
    expect('BTCUSDT' in store().drawingsBySymbol).toBe(false);
  });

  it('keeps at most 200 drawings per symbol and says so', () => {
    const many = Array.from({ length: MAX_DRAWINGS_PER_SYMBOL }, () => line());
    expect(store().setDrawings('BTCUSDT', many)).toEqual({ ok: true });
    const extra = line();
    const overflow = store().setDrawings('BTCUSDT', [...many, extra]);
    expect(overflow).toMatchObject({ ok: false, error: expect.stringContaining('200 drawings') });
    expect(store().drawingsBySymbol.BTCUSDT).toHaveLength(MAX_DRAWINGS_PER_SYMBOL);
    expect(store().drawingsBySymbol.BTCUSDT.includes(extra)).toBe(false);
  });

  it('validates drawings it has not seen before and keeps the identity of clean ones', () => {
    const clean = line();
    const sloppy = { ...line(), lineWidth: 40, locked: false, stray: true } as unknown as Drawing;
    const broken = { ...line(), points: [{ time: 1, price: Number.NaN }] } as Drawing;
    const untyped = { ...line(), type: 'spiral' } as unknown as Drawing;
    const repeat = { ...line(), id: clean.id };
    expect(store().setDrawings('BTCUSDT', [clean, sloppy, broken, untyped, repeat, null as unknown as Drawing])).toEqual({ ok: true });

    const stored = store().drawingsBySymbol.BTCUSDT;
    expect(stored.map((drawing) => drawing.id)).toEqual([clean.id, sloppy.id]);
    // The drawing layer's object survives when nothing had to be repaired...
    expect(stored[0]).toBe(clean);
    // ...and a repaired one is a canonical copy: clamped width, no stray or false-valued keys.
    expect(stored[1]).toEqual({ ...line({ id: sloppy.id }), lineWidth: 4 });
    expect('locked' in stored[1]).toBe(false);

    // What is stored is exactly what a reload would produce, so a saved layout never looks edited.
    expect(sanitizeChartData(JSON.parse(JSON.stringify(store())), store()).drawingsBySymbol).toEqual(store().drawingsBySymbol);

    // Stored objects are trusted on the next call: same objects in, no new undo step.
    const before = store();
    store().setDrawings('BTCUSDT', stored.slice());
    expect(store()).toBe(before);
  });

  it('stores nothing when every reported drawing is invalid', () => {
    expect(store().setDrawings('BTCUSDT', [{ id: '' } as unknown as Drawing])).toEqual({ ok: true });
    expect(store().drawingsBySymbol).toEqual({});
    expect(store().canUndo).toBe(false);
  });

  it('patches a drawing with validation', () => {
    const a = line();
    store().setDrawings('BTCUSDT', [a]);
    expect(store().updateDrawing('BTCUSDT', a.id, { lineWidth: 99, color: '#e08a1e', locked: true })).toEqual({ ok: true });
    expect(store().drawingsBySymbol.BTCUSDT[0]).toMatchObject({ id: a.id, type: 'trendline', lineWidth: 4, color: '#e08a1e', locked: true });

    store().updateDrawing('BTCUSDT', a.id, { locked: false });
    expect('locked' in store().drawingsBySymbol.BTCUSDT[0]).toBe(false);

    expect(store().updateDrawing('BTCUSDT', a.id, { points: [{ time: 1, price: 2 }] })).toMatchObject({ ok: false });
    expect(store().updateDrawing('BTCUSDT', a.id, { points: [{ time: 1, price: Number.NaN }, { time: 2, price: 3 }] })).toMatchObject({ ok: false });
    expect(store().updateDrawing('BTCUSDT', 'ghost', { lineWidth: 1 })).toMatchObject({ ok: false });
    expect(store().updateDrawing('ETHUSDT', a.id, { lineWidth: 1 })).toMatchObject({ ok: false });
  });

  it('cannot change a drawing\'s id or type through a patch', () => {
    const a = line();
    store().setDrawings('BTCUSDT', [a]);
    store().updateDrawing('BTCUSDT', a.id, { id: 'hijack', type: 'hline', lineStyle: 'dashed' } as never);
    expect(store().drawingsBySymbol.BTCUSDT[0]).toMatchObject({ id: a.id, type: 'trendline', lineStyle: 'dashed' });
  });

  it('removes one drawing or all drawings of a symbol, clearing the selection', () => {
    const a = line();
    const b = line();
    store().setDrawings('BTCUSDT', [a, b]);
    store().selectDrawing(a.id);
    store().removeDrawing('BTCUSDT', a.id);
    expect(store().drawingsBySymbol.BTCUSDT).toEqual([b]);
    expect(store().selectedDrawingId).toBeNull();

    store().selectDrawing(b.id);
    store().clearDrawings('BTCUSDT');
    expect(store().drawingsBySymbol).toEqual({});
    expect(store().selectedDrawingId).toBeNull();

    const before = store();
    store().removeDrawing('BTCUSDT', 'ghost');
    store().clearDrawings('BTCUSDT');
    store().clearDrawings('NOPE');
    expect(store()).toBe(before);
  });

  it('drops the selection when the chart reports a list without the selected drawing', () => {
    const a = line();
    const b = line();
    store().setDrawings('BTCUSDT', [a, b]);
    store().selectDrawing(a.id);
    store().setDrawings('BTCUSDT', [b]);
    expect(store().selectedDrawingId).toBeNull();
  });

  it('sets the default style, validating it', () => {
    store().setDrawingStyle({ color: '#e5645a', lineWidth: 0, lineStyle: 'dotted' });
    expect(store().drawingStyle).toEqual({ color: '#e5645a', lineWidth: 1, lineStyle: 'dotted' });
    store().setDrawingStyle({ color: 'url(evil)', lineStyle: 'wavy' as never, lineWidth: Number.NaN });
    expect(store().drawingStyle).toEqual({ color: '#e5645a', lineWidth: 1, lineStyle: 'dotted' });
    expect(store().canUndo).toBe(false);
  });

  it('also restyles the selected drawing, as an undoable edit', () => {
    const a = line();
    const b = line();
    store().setDrawings('BTCUSDT', [a, b]);
    store().selectDrawing(b.id);
    store().setDrawingStyle({ color: '#1fa99b', lineWidth: 3 });
    expect(store().drawingsBySymbol.BTCUSDT[1]).toMatchObject({ id: b.id, color: '#1fa99b', lineWidth: 3, lineStyle: 'solid' });
    expect(store().drawingsBySymbol.BTCUSDT[0]).toBe(a);
    expect(store().drawingStyle).toMatchObject({ color: '#1fa99b', lineWidth: 3 });

    store().undoDrawings();
    expect(store().drawingsBySymbol.BTCUSDT[1]).toBe(b);
    expect(store().drawingStyle.color).toBe('#1fa99b');
  });
});

describe('adding and stacking drawings', () => {
  it('adds a drawing on top under a new id and selects it', () => {
    const a = line();
    store().setDrawings('BTCUSDT', [a]);
    const result = store().addDrawing('BTCUSDT', line({ id: 'mine' }));
    expect(result.ok).toBe(true);
    const list = selectDrawings(store());
    expect(list).toHaveLength(2);
    expect(list[0]).toBe(a);
    expect(list[1].id).not.toBe('mine');
    expect(store().selectedDrawingId).toBe(list[1].id);
    expect(result.ok && result.id).toBe(list[1].id);
    store().undoDrawings();
    expect(selectDrawings(store())).toEqual([a]);
  });

  it('does not select it when it is added to a symbol that is not charted', () => {
    store().addDrawing('ETHUSDT', line());
    expect(store().drawingsBySymbol.ETHUSDT).toHaveLength(1);
    expect(store().selectedDrawingId).toBeNull();
  });

  it('refuses an unknown symbol, an invalid drawing and a full chart', () => {
    expect(store().addDrawing('NOPE', line())).toMatchObject({ ok: false });
    expect(store().addDrawing('BTCUSDT', line({ points: [] }))).toMatchObject({ ok: false });
    store().setDrawings('BTCUSDT', Array.from({ length: MAX_DRAWINGS_PER_SYMBOL }, () => line()));
    expect(store().addDrawing('BTCUSDT', line())).toMatchObject({ ok: false });
    expect(selectDrawings(store())).toHaveLength(MAX_DRAWINGS_PER_SYMBOL);
  });

  it('moves a drawing in the stacking order, as one undo step', () => {
    const [a, b, c] = [line({ id: 'a' }), line({ id: 'b' }), line({ id: 'c' })];
    store().setDrawings('BTCUSDT', [a, b, c]);
    store().moveDrawing('BTCUSDT', 'a', 'front');
    expect(selectDrawings(store()).map((d) => d.id)).toEqual(['b', 'c', 'a']);
    store().moveDrawing('BTCUSDT', 'a', 'backward');
    expect(selectDrawings(store()).map((d) => d.id)).toEqual(['b', 'a', 'c']);
    store().undoDrawings();
    expect(selectDrawings(store()).map((d) => d.id)).toEqual(['b', 'c', 'a']);
  });

  it('passes a drawing that is hidden on the charted interval, and does nothing at the end of the stack', () => {
    const [a, b, c] = [line({ id: 'a' }), line({ id: 'b', hidden: true }), line({ id: 'c', intervals: ['5m'] })];
    store().setDrawings('BTCUSDT', [a, b, c]);
    store().setInterval('1D');
    const before = store();
    store().moveDrawing('BTCUSDT', 'a', 'forward');
    expect(store()).toBe(before);
    store().moveDrawing('BTCUSDT', 'zzz', 'front');
    expect(store()).toBe(before);
  });

  it('keeps hidden drawings and the intervals of a drawing when it is patched', () => {
    store().setDrawings('BTCUSDT', [line({ id: 'a', type: 'hray', points: [{ time: 5, price: 6 }] })]);
    store().updateDrawing('BTCUSDT', 'a', { hidden: true, intervals: ['5m', '1D'], text: 'Target', textAlign: 'center' });
    expect(selectDrawings(store())[0]).toMatchObject({ hidden: true, intervals: ['5m', '1D'], text: 'Target', textAlign: 'center' });
    store().updateDrawing('BTCUSDT', 'a', { hidden: undefined, intervals: undefined, text: '' });
    const clean = selectDrawings(store())[0];
    expect(clean).not.toHaveProperty('hidden');
    expect(clean).not.toHaveProperty('intervals');
    expect(clean).not.toHaveProperty('text');
  });
});

describe('undo and redo', () => {
  it('walks back and forth through drawing edits', () => {
    const a = line();
    const b = line();
    store().setDrawings('BTCUSDT', [a]);
    store().setDrawings('BTCUSDT', [a, b]);
    store().removeDrawing('BTCUSDT', a.id);
    expect(store()).toMatchObject({ canUndo: true, canRedo: false });

    expect(store().undoDrawings()).toEqual({ ok: true, symbols: ['BTCUSDT'] });
    expect(store().drawingsBySymbol.BTCUSDT).toEqual([a, b]);
    expect(store().canRedo).toBe(true);

    store().undoDrawings();
    store().undoDrawings();
    expect(store().drawingsBySymbol).toEqual({});
    expect(store()).toMatchObject({ canUndo: false, canRedo: true });
    expect(store().undoDrawings()).toEqual({ ok: false, error: 'There is nothing to undo.' });

    expect(store().redoDrawings()).toEqual({ ok: true, symbols: ['BTCUSDT'] });
    store().redoDrawings();
    store().redoDrawings();
    expect(store().drawingsBySymbol.BTCUSDT).toEqual([b]);
    expect(store()).toMatchObject({ canUndo: true, canRedo: false });
    expect(store().redoDrawings()).toEqual({ ok: false, error: 'There is nothing to redo.' });
  });

  it('discards the redo branch after a new edit', () => {
    const a = line();
    const b = line();
    store().setDrawings('BTCUSDT', [a]);
    store().undoDrawings();
    store().setDrawings('BTCUSDT', [b]);
    expect(store().canRedo).toBe(false);
    expect(store().redoDrawings().ok).toBe(false);
  });

  it('covers every drawing mutation and reports the symbol that changed', () => {
    const a = line();
    store().setDrawings('ETHUSDT', [a]);
    store().updateDrawing('ETHUSDT', a.id, { lineWidth: 4 });
    store().clearDrawings('ETHUSDT');

    expect(store().undoDrawings()).toEqual({ ok: true, symbols: ['ETHUSDT'] });
    expect(store().drawingsBySymbol.ETHUSDT[0].lineWidth).toBe(4);
    store().undoDrawings();
    expect(store().drawingsBySymbol.ETHUSDT[0]).toBe(a);
    store().undoDrawings();
    expect(store().drawingsBySymbol).toEqual({});
  });

  it('drops the selection when undo removes the selected drawing', () => {
    const a = line();
    store().setDrawings('BTCUSDT', [a]);
    store().selectDrawing(a.id);
    store().undoDrawings();
    expect(store().selectedDrawingId).toBeNull();
  });

  it('keeps at most 50 steps', () => {
    const drawings: Drawing[] = [];
    for (let i = 0; i < DRAWING_HISTORY_LIMIT + 10; i += 1) {
      drawings.push(line());
      store().setDrawings('BTCUSDT', [...drawings]);
    }
    let undone = 0;
    while (store().undoDrawings().ok) undone += 1;
    expect(undone).toBe(DRAWING_HISTORY_LIMIT);
    expect(store().drawingsBySymbol.BTCUSDT).toHaveLength(10);
    expect(store().canUndo).toBe(false);
  });

  it('does not record non-drawing changes', () => {
    store().setSymbol('ETHUSDT');
    store().toggleVolume();
    store().addIndicator('sma');
    store().setDrawingStyle({ lineWidth: 3 });
    expect(store().canUndo).toBe(false);
  });
});

describe('applySnapshot', () => {
  it('replaces layout state in one update and resets ephemeral state', () => {
    const a = line();
    store().setDrawings('BTCUSDT', [a]);
    store().selectDrawing(a.id);
    store().setActiveTool('cursor');
    store().applyRangePreset('1M');

    let updates = 0;
    const unsubscribe = useChartStore.subscribe(() => {
      updates += 1;
    });
    const b = line();
    store().applySnapshot({
      symbol: 'ETHUSDT',
      interval: '4h',
      chartType: 'line',
      showVolume: false,
      magnet: true,
      indicators: [],
      drawingsBySymbol: { ETHUSDT: [b] },
      drawingsVisible: false,
    });
    unsubscribe();

    expect(updates).toBe(1);
    expect(store()).toMatchObject({
      symbol: 'ETHUSDT',
      interval: '4h',
      chartType: 'line',
      showVolume: false,
      magnet: true,
      indicators: [],
      drawingsVisible: false,
      selectedDrawingId: null,
      activeTool: 'cursor',
      rangeRequest: null,
      activeRangePreset: null,
      canUndo: false,
      canRedo: false,
      recentSymbols: ['ETHUSDT', 'BTCUSDT'],
    });
    expect(store().drawingsBySymbol).toEqual({ ETHUSDT: [b] });
    expect(store().undoDrawings().ok).toBe(false);
  });

  it('re-validates the snapshot, keeping current values for invalid fields', () => {
    store().applySnapshot({
      symbol: 'NOPE',
      interval: 'bad',
      chartType: 'line',
      showVolume: 'yes',
      magnet: true,
      indicators: [{ id: 'x', type: 'ichimoku' }, { id: 'y', type: 'sma', params: { period: -4 } }],
      drawingsBySymbol: { NOPE: [line()], BTCUSDT: [{ id: 'broken' }, line({ id: 'ok' })] },
      drawingsVisible: true,
    } as never);
    expect(store()).toMatchObject({ symbol: 'BTCUSDT', interval: '1D', chartType: 'line', showVolume: true, magnet: true });
    expect(store().indicators).toEqual([
      { id: 'y', type: 'sma', params: { period: 1, source: 'close' }, colors: [expect.any(String)], visible: true },
    ]);
    expect(Object.keys(store().drawingsBySymbol)).toEqual(['BTCUSDT']);
    expect(store().drawingsBySymbol.BTCUSDT.map((drawing) => drawing.id)).toEqual(['ok']);
  });
});

describe('sanitizeChartData', () => {
  const fallback = () => ({ ...snapshotOf(store()), drawingStyle: store().drawingStyle, recentSymbols: store().recentSymbols });

  it('returns the fallback values for garbage', () => {
    for (const raw of [undefined, null, 5, 'text', []]) {
      expect(sanitizeChartData(raw, fallback())).toEqual(fallback());
    }
  });

  it('falls back field by field', () => {
    const result = sanitizeChartData(
      {
        symbol: 'ethusdt',
        interval: 'nope',
        chartType: 'bars',
        showVolume: 0,
        magnet: true,
        indicators: 'none',
        drawingsBySymbol: [],
        drawingsVisible: false,
        drawingStyle: { color: 42, lineWidth: 3.6, lineStyle: 'dashed' },
        recentSymbols: ['solusdt', 'NOPE', 'SOLUSDT', 3, 'btcusdt'],
      },
      fallback(),
    );
    expect(result).toMatchObject({
      symbol: 'ETHUSDT',
      interval: '1D',
      chartType: 'bars',
      showVolume: true,
      magnet: true,
      drawingsBySymbol: {},
      drawingsVisible: false,
      drawingStyle: { color: DEFAULT_DRAWING_STYLE.color, lineWidth: 4, lineStyle: 'dashed' },
      recentSymbols: ['ETHUSDT', 'SOLUSDT', 'BTCUSDT'],
    });
    expect(result.indicators).toBe(store().indicators);
  });

  it('keeps an explicitly empty indicator list', () => {
    expect(sanitizeChartData({ indicators: [] }, fallback()).indicators).toEqual([]);
  });

  it('drops unknown indicator types, repairs duplicate ids and caps the list', () => {
    const stored = [
      { id: 'a', type: 'ema', params: { period: 10 }, colors: ['#123456'], visible: false },
      { id: 'a', type: 'rsi', params: {}, colors: ['not a colour'] },
      { id: 'b', type: 'ichimoku' },
      null,
      ...Array.from({ length: 20 }, (_, i) => ({ id: `s${i}`, type: 'sma' })),
    ];
    const { indicators } = sanitizeChartData({ indicators: stored }, fallback());
    expect(indicators).toHaveLength(MAX_INDICATORS);
    expect(indicators[0]).toEqual({ id: 'a', type: 'ema', params: { period: 10, source: 'close' }, colors: ['#123456'], visible: false });
    expect(indicators[1]).toMatchObject({ type: 'rsi', params: { period: 14, source: 'close' }, visible: true });
    expect(indicators[1].id).not.toBe('a');
    expect(indicators[1].colors[0]).toMatch(/^#/);
    expect(indicators.some((instance) => (instance.type as string) === 'ichimoku')).toBe(false);
    expect(new Set(indicators.map((instance) => instance.id)).size).toBe(MAX_INDICATORS);
  });

  it('validates drawings: bad entries, duplicate ids, unknown symbols and oversized lists', () => {
    const good = line({ id: 'g1' });
    const result = sanitizeChartData(
      {
        drawingsBySymbol: {
          btcusdt: [
            good,
            { ...good },
            { id: 'no-type', points: [] },
            { id: 'bad-type', type: 'blob', points: good.points },
            { id: 'short', type: 'rect', points: [{ time: 1, price: 1 }] },
            { id: 'nan', type: 'hline', points: [{ time: 1, price: null }] },
            { id: 'extra', type: 'vline', points: [{ time: 1, price: 2 }, { time: 3, price: 4 }], lineWidth: 9, lineStyle: 'zigzag', color: 7, locked: 'yes' },
          ],
          NOPE: [good],
          ETHUSDT: 'not a list',
          SOLUSDT: Array.from({ length: 250 }, (_, i) => line({ id: `n${i}` })),
        },
      },
      fallback(),
    );
    expect(Object.keys(result.drawingsBySymbol).sort()).toEqual(['BTCUSDT', 'SOLUSDT']);
    expect(result.drawingsBySymbol.BTCUSDT).toEqual([
      good,
      { id: 'extra', type: 'vline', points: [{ time: 1, price: 2 }], lineWidth: 4, lineStyle: 'solid', color: DEFAULT_DRAWING_STYLE.color },
    ]);
    expect(result.drawingsBySymbol.SOLUSDT).toHaveLength(MAX_DRAWINGS_PER_SYMBOL);
  });
});
