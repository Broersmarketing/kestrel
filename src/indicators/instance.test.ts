import type { IndicatorInstance, IndicatorType } from './types';
import { SERIES_COLORS } from '../palette';
import { INDICATOR_DEFS, createIndicatorInstance, formatIndicatorLabel, pickSeriesColors } from './index';
import { instanceOf } from './testUtils';

describe('createIndicatorInstance', () => {
  it('creates a visible instance with default parameters', () => {
    const instance = createIndicatorInstance('bb', []);
    expect(instance.type).toBe('bb');
    expect(instance.visible).toBe(true);
    expect(instance.params).toEqual({ period: 20, stdDev: 2, source: 'close' });
    expect(instance.id).toMatch(/^ind_[a-z0-9]+$/);
  });

  it('gives one palette colour per colour slot, distinct within the instance', () => {
    for (const def of INDICATOR_DEFS) {
      const instance = createIndicatorInstance(def.type, []);
      expect(instance.colors).toHaveLength(def.colorSlots.length);
      expect(new Set(instance.colors).size).toBe(instance.colors.length);
      for (const color of instance.colors) expect(SERIES_COLORS).toContain(color);
    }
    expect(createIndicatorInstance('sma', []).colors).toEqual([SERIES_COLORS[0]]);
    expect(createIndicatorInstance('macd', []).colors).toEqual([SERIES_COLORS[0], SERIES_COLORS[1]]);
  });

  it('avoids colours already used by existing instances', () => {
    const list: IndicatorInstance[] = [];
    list.push(createIndicatorInstance('sma', list)); // blue
    list.push(createIndicatorInstance('ema', list)); // amber
    list.push(createIndicatorInstance('bb', list)); //  violet, teal
    expect(list.map((i) => i.colors)).toEqual([
      [SERIES_COLORS[0]],
      [SERIES_COLORS[1]],
      [SERIES_COLORS[2], SERIES_COLORS[3]],
    ]);
    const macd = createIndicatorInstance('macd', list);
    expect(macd.colors).toEqual([SERIES_COLORS[4], SERIES_COLORS[5]]);
  });

  it('reuses a freed colour and ignores case and non-palette colours', () => {
    const existing = [
      { ...instanceOf('sma'), colors: [SERIES_COLORS[0].toUpperCase()] },
      { ...instanceOf('ema'), colors: ['#000000', 'rebeccapurple'] },
      { ...instanceOf('wma'), colors: [SERIES_COLORS[2]] },
    ];
    // blue and violet are taken, amber (index 1) is the first free colour
    expect(createIndicatorInstance('rsi', existing).colors).toEqual([SERIES_COLORS[1]]);
  });

  it('falls back to the least-used colour once the palette is exhausted', () => {
    const everyColourOnce = SERIES_COLORS.map((color, i) => ({ ...instanceOf('sma'), id: `a${i}`, colors: [color] }));
    // all used once -> first palette colour again
    expect(createIndicatorInstance('sma', everyColourOnce).colors).toEqual([SERIES_COLORS[0]]);
    // blue and amber used twice -> violet and teal are now the rarest
    const extra = [
      ...everyColourOnce,
      { ...instanceOf('sma'), id: 'b0', colors: [SERIES_COLORS[0]] },
      { ...instanceOf('sma'), id: 'b1', colors: [SERIES_COLORS[1]] },
    ];
    expect(createIndicatorInstance('macd', extra).colors).toEqual([SERIES_COLORS[2], SERIES_COLORS[3]]);
  });

  it('keeps multi-slot colours distinct even when only one colour is unused', () => {
    const existing = SERIES_COLORS.slice(1).flatMap((color, i) => [
      { ...instanceOf('sma'), id: `x${i}`, colors: [color] },
      { ...instanceOf('sma'), id: `y${i}`, colors: [color] },
    ]);
    const colors = createIndicatorInstance('stoch', existing).colors;
    expect(colors[0]).toBe(SERIES_COLORS[0]);
    expect(colors[1]).not.toBe(colors[0]);
  });

  it('generates unique ids and does not mutate the existing list', () => {
    const existing: readonly IndicatorInstance[] = Object.freeze([instanceOf('sma')]);
    const ids = new Set<string>();
    for (let i = 0; i < 500; i++) ids.add(createIndicatorInstance('ema', existing).id);
    expect(ids.size).toBe(500);
    expect(existing).toHaveLength(1);
  });

  it('never reuses an id that is already present', () => {
    const first = createIndicatorInstance('sma', []);
    const spy = vi.spyOn(crypto, 'randomUUID');
    const colliding = `${first.id.slice(4)}00000000-0000-0000-0000-000000000000` as ReturnType<typeof crypto.randomUUID>;
    spy.mockReturnValueOnce(colliding);
    const second = createIndicatorInstance('sma', [first]);
    // one call produced the colliding id, a second call replaced it
    expect(spy).toHaveBeenCalledTimes(2);
    spy.mockRestore();
    expect(second.id).not.toBe(first.id);
  });

  it('defaults the existing list to empty and rejects an unknown type', () => {
    expect(createIndicatorInstance('atr').colors).toEqual([SERIES_COLORS[0]]);
    expect(() => createIndicatorInstance('nope' as IndicatorType, [])).toThrow(RangeError);
  });
});

describe('pickSeriesColors', () => {
  it('cycles through the palette when more colours are requested than exist', () => {
    const colors = pickSeriesColors(SERIES_COLORS.length + 2);
    expect(colors.slice(0, SERIES_COLORS.length)).toEqual([...SERIES_COLORS]);
    expect(colors.slice(SERIES_COLORS.length)).toEqual([SERIES_COLORS[0], SERIES_COLORS[1]]);
    expect(pickSeriesColors(0)).toEqual([]);
    expect(pickSeriesColors(-1)).toEqual([]);
  });

  it('tolerates instances with a missing colour list', () => {
    const broken = [{ ...instanceOf('sma'), colors: undefined }] as unknown as IndicatorInstance[];
    expect(pickSeriesColors(1, broken)).toEqual([SERIES_COLORS[0]]);
  });
});

describe('formatIndicatorLabel', () => {
  it('shows the short name and numeric parameters', () => {
    expect(formatIndicatorLabel(createIndicatorInstance('sma'))).toBe('SMA 20');
    expect(formatIndicatorLabel(createIndicatorInstance('ema'))).toBe('EMA 20');
    expect(formatIndicatorLabel(createIndicatorInstance('wma'))).toBe('WMA 20');
    expect(formatIndicatorLabel(createIndicatorInstance('bb'))).toBe('BB 20 2');
    expect(formatIndicatorLabel(createIndicatorInstance('vwap'))).toBe('VWAP');
    expect(formatIndicatorLabel(createIndicatorInstance('rsi'))).toBe('RSI 14');
    expect(formatIndicatorLabel(createIndicatorInstance('macd'))).toBe('MACD 12 26 9');
    expect(formatIndicatorLabel(createIndicatorInstance('stoch'))).toBe('Stoch 14 3 3');
    expect(formatIndicatorLabel(createIndicatorInstance('atr'))).toBe('ATR 14');
  });

  it('appends the source only when it is not the close', () => {
    expect(formatIndicatorLabel(instanceOf('ema', { period: 50, source: 'close' }))).toBe('EMA 50');
    expect(formatIndicatorLabel(instanceOf('ema', { period: 50, source: 'hl2' }))).toBe('EMA 50 HL2');
    expect(formatIndicatorLabel(instanceOf('bb', { period: 10, stdDev: 2.5, source: 'open' }))).toBe('BB 10 2.5 Open');
    expect(formatIndicatorLabel(instanceOf('macd', { source: 'ohlc4' }))).toBe('MACD 12 26 9 OHLC4');
  });

  it('shows the sanitised values the calculation uses', () => {
    expect(formatIndicatorLabel(instanceOf('macd', { fast: 26, slow: 12, signal: 9 }))).toBe('MACD 12 26 9');
    expect(formatIndicatorLabel(instanceOf('sma', { period: 100000 }))).toBe('SMA 500');
    expect(formatIndicatorLabel(instanceOf('bb', { stdDev: 1.23456 }))).toBe('BB 20 1.23');
    expect(formatIndicatorLabel({ ...instanceOf('rsi'), params: {} })).toBe('RSI 14');
  });

  it('returns the raw type for an unknown indicator', () => {
    expect(formatIndicatorLabel({ ...instanceOf('sma'), type: 'custom' as IndicatorType })).toBe('custom');
  });
});
