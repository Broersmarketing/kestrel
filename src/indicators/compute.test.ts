import type { Candle } from '../types';
import type { IndicatorInstance, IndicatorType } from './types';
import {
  INDICATOR_DEFS,
  computeIndicator,
  defaultParams,
  findIndicatorDef,
  getIndicatorDef,
  isIndicatorType,
  sanitizeParams,
} from './index';
import { fromCloses, instanceOf, randomWalk } from './testUtils';

const ALL_TYPES: IndicatorType[] = ['sma', 'ema', 'wma', 'bb', 'vwap', 'rsi', 'macd', 'stoch', 'atr'];

describe('registry', () => {
  it('lists every indicator once, overlays before panes', () => {
    expect(INDICATOR_DEFS.map((d) => d.type)).toEqual(ALL_TYPES);
    expect(INDICATOR_DEFS.map((d) => d.placement)).toEqual([
      'overlay', 'overlay', 'overlay', 'overlay', 'overlay', 'pane', 'pane', 'pane', 'pane',
    ]);
  });

  it('has complete, consistent metadata', () => {
    for (const def of INDICATOR_DEFS) {
      expect(def.name.length).toBeGreaterThan(0);
      expect(def.shortName.length).toBeGreaterThan(0);
      expect(def.description.length).toBeGreaterThan(10);
      expect(def.colorSlots.length).toBeGreaterThan(0);
      expect(new Set(def.params.map((p) => p.key)).size).toBe(def.params.length);
      for (const param of def.params) {
        if (param.kind === 'source') {
          expect(param.default).toBe('close');
        } else {
          expect(typeof param.default).toBe('number');
          expect(param.min).toBeLessThanOrEqual(param.default as number);
          expect(param.max).toBeGreaterThanOrEqual(param.default as number);
        }
      }
      const result = def.compute(randomWalk(80, 1), defaultParams(def.type));
      expect(new Set(result.plots.map((p) => p.key)).size).toBe(result.plots.length);
      for (const plot of result.plots) {
        expect(plot.colorSlot).toBeGreaterThanOrEqual(0);
        expect(plot.colorSlot).toBeLessThan(def.colorSlots.length);
      }
      for (const fill of result.fills ?? []) {
        expect(result.plots.some((p) => p.key === fill.from)).toBe(true);
        expect(result.plots.some((p) => p.key === fill.to)).toBe(true);
        expect(fill.colorSlot).toBeLessThan(def.colorSlots.length);
      }
      if (def.placement === 'overlay') expect(result.guides).toBeUndefined();
    }
  });

  it('never claims live or real-time prices in its copy', () => {
    for (const def of INDICATOR_DEFS) {
      expect(`${def.name} ${def.description}`).not.toMatch(/\b(live|real-time|realtime|real)\b/i);
    }
  });

  it('looks definitions up by type', () => {
    expect(getIndicatorDef('rsi').shortName).toBe('RSI');
    expect(findIndicatorDef('macd')?.type).toBe('macd');
    expect(findIndicatorDef('nope')).toBeUndefined();
    expect(findIndicatorDef(42)).toBeUndefined();
    expect(() => getIndicatorDef('nope' as IndicatorType)).toThrow(RangeError);
    expect(isIndicatorType('stoch')).toBe(true);
    expect(isIndicatorType('toString')).toBe(false);
    expect(isIndicatorType(null)).toBe(false);
  });

  it('definitions tolerate raw, unsanitised parameters when called directly', () => {
    const candles = randomWalk(60, 1);
    for (const def of INDICATOR_DEFS) {
      const result = def.compute(candles, { period: NaN, fast: 0, slow: -3, kPeriod: 1e9, source: 'bogus' as never });
      for (const plot of result.plots) {
        expect(plot.values).toHaveLength(60);
        for (const v of plot.values) expect(v === null || Number.isFinite(v)).toBe(true);
      }
    }
  });
});

describe('sanitizeParams', () => {
  it('fills defaults for missing, null or non-object input', () => {
    expect(sanitizeParams('sma', {})).toEqual({ period: 20, source: 'close' });
    expect(sanitizeParams('ema', null)).toEqual({ period: 20, source: 'close' });
    expect(sanitizeParams('wma', undefined)).toEqual({ period: 20, source: 'close' });
    expect(sanitizeParams('bb', 'oops')).toEqual({ period: 20, stdDev: 2, source: 'close' });
    expect(sanitizeParams('rsi', [])).toEqual({ period: 14, source: 'close' });
    expect(sanitizeParams('macd', {})).toEqual({ fast: 12, slow: 26, signal: 9, source: 'close' });
    expect(sanitizeParams('stoch', {})).toEqual({ kPeriod: 14, kSmooth: 3, dPeriod: 3 });
    expect(sanitizeParams('atr', {})).toEqual({ period: 14 });
    expect(sanitizeParams('vwap', { period: 5 })).toEqual({});
    expect(defaultParams('bb')).toEqual({ period: 20, stdDev: 2, source: 'close' });
  });

  it('rounds integer parameters and leaves floats alone', () => {
    expect(sanitizeParams('sma', { period: 9.5 }).period).toBe(10);
    expect(sanitizeParams('sma', { period: 9.49 }).period).toBe(9);
    expect(sanitizeParams('bb', { stdDev: 2.25 }).stdDev).toBe(2.25);
  });

  it('clamps to min and max', () => {
    expect(sanitizeParams('sma', { period: 0 }).period).toBe(1);
    expect(sanitizeParams('sma', { period: -40 }).period).toBe(1);
    expect(sanitizeParams('sma', { period: 100000 }).period).toBe(500);
    expect(sanitizeParams('bb', { stdDev: 0 }).stdDev).toBe(0.1);
    expect(sanitizeParams('bb', { stdDev: 99 }).stdDev).toBe(10);
    expect(sanitizeParams('stoch', { kSmooth: 0, dPeriod: 1000 })).toEqual({ kPeriod: 14, kSmooth: 1, dPeriod: 100 });
  });

  it('rejects NaN, infinities and non-numeric values in favour of the default', () => {
    expect(sanitizeParams('rsi', { period: NaN }).period).toBe(14);
    expect(sanitizeParams('rsi', { period: Infinity }).period).toBe(14);
    expect(sanitizeParams('rsi', { period: -Infinity }).period).toBe(14);
    expect(sanitizeParams('rsi', { period: 'abc' }).period).toBe(14);
    expect(sanitizeParams('rsi', { period: '' }).period).toBe(14);
    expect(sanitizeParams('rsi', { period: null }).period).toBe(14);
    expect(sanitizeParams('rsi', { period: true }).period).toBe(14);
    expect(sanitizeParams('rsi', { period: {} }).period).toBe(14);
    expect(sanitizeParams('rsi', { period: 'close' }).period).toBe(14);
  });

  it('coerces numeric strings', () => {
    expect(sanitizeParams('rsi', { period: '21' }).period).toBe(21);
    expect(sanitizeParams('rsi', { period: ' 7.6 ' }).period).toBe(8);
    expect(sanitizeParams('bb', { stdDev: '1.5' }).stdDev).toBe(1.5);
  });

  it('validates the source', () => {
    expect(sanitizeParams('sma', { source: 'hlc3' }).source).toBe('hlc3');
    expect(sanitizeParams('sma', { source: 'OHLC4' }).source).toBe('ohlc4');
    expect(sanitizeParams('sma', { source: 'volume' }).source).toBe('close');
    expect(sanitizeParams('sma', { source: 5 }).source).toBe('close');
    expect(sanitizeParams('sma', { source: null }).source).toBe('close');
  });

  it('drops unknown keys and ignores inherited ones', () => {
    expect(sanitizeParams('atr', { period: 10, bogus: 1, source: 'open' })).toEqual({ period: 10 });
    const inherited = Object.create({ period: 99 }) as Record<string, unknown>;
    expect(sanitizeParams('atr', inherited)).toEqual({ period: 14 });
  });

  it('keeps MACD fast below slow', () => {
    // reversed -> swapped
    expect(sanitizeParams('macd', { fast: 26, slow: 12 })).toMatchObject({ fast: 12, slow: 26 });
    // equal -> slow lengthened by one
    expect(sanitizeParams('macd', { fast: 20, slow: 20 })).toMatchObject({ fast: 20, slow: 21 });
    // both at the top: fast clamps to 499, slow to 500
    expect(sanitizeParams('macd', { fast: 9999, slow: 9999 })).toMatchObject({ fast: 499, slow: 500 });
    // both at the bottom: fast clamps to 1, slow to 2
    expect(sanitizeParams('macd', { fast: -5, slow: -5 })).toMatchObject({ fast: 1, slow: 2 });
    // fast 499 = slow 499 -> slow 500 (still within bounds)
    expect(sanitizeParams('macd', { fast: 499, slow: 499 })).toMatchObject({ fast: 499, slow: 500 });
    // reversed at the extremes
    expect(sanitizeParams('macd', { fast: 499, slow: 2 })).toMatchObject({ fast: 2, slow: 499 });
    for (const [fast, slow] of [[1, 1], [3, 2], [250, 250], [500, 1], [77, 78]]) {
      const p = sanitizeParams('macd', { fast, slow });
      expect(p.fast as number).toBeLessThan(p.slow as number);
      expect(p.fast as number).toBeGreaterThanOrEqual(1);
      expect(p.slow as number).toBeLessThanOrEqual(500);
    }
  });

  it('is idempotent and does not mutate its input', () => {
    const raw = Object.freeze({ fast: 30, slow: 10, signal: 4.4, source: 'HL2', extra: 1 });
    const once = sanitizeParams('macd', raw);
    expect(once).toEqual({ fast: 10, slow: 30, signal: 4, source: 'hl2' });
    expect(sanitizeParams('macd', once)).toEqual(once);
    expect(raw).toEqual({ fast: 30, slow: 10, signal: 4.4, source: 'HL2', extra: 1 });
  });

  it('returns {} for an unknown type', () => {
    expect(sanitizeParams('nope' as IndicatorType, { period: 5 })).toEqual({});
  });
});

describe('computeIndicator: contract', () => {
  const lengths = [0, 1, 2, 5, 13, 14, 15, 26, 34, 35, 300];

  it.each(ALL_TYPES)('%s is aligned to the candles and free of NaN for every input length', (type) => {
    for (const n of lengths) {
      const result = computeIndicator(instanceOf(type), randomWalk(n, 21));
      expect(result.plots.length).toBeGreaterThan(0);
      for (const plot of result.plots) {
        expect(plot.values).toHaveLength(n);
        for (const v of plot.values) expect(v === null || Number.isFinite(v)).toBe(true);
      }
    }
  });

  it.each(ALL_TYPES)('%s handles flat prices and zero volume', (type) => {
    const candles = fromCloses(Array(120).fill(50)).map((c) => ({ ...c, volume: 0 }));
    const result = computeIndicator(instanceOf(type), candles);
    for (const plot of result.plots) {
      expect(plot.values).toHaveLength(120);
      expect(plot.values[119]).not.toBeNull();
      for (const v of plot.values) expect(v === null || Number.isFinite(v)).toBe(true);
    }
  });

  it.each(ALL_TYPES)('%s keeps nulls contiguous at the start (warm-up only)', (type) => {
    const result = computeIndicator(instanceOf(type), randomWalk(200, 5));
    for (const plot of result.plots) {
      const firstValue = plot.values.findIndex((v) => v !== null);
      expect(firstValue).toBeGreaterThanOrEqual(0);
      expect(plot.values.slice(firstValue).every((v) => v !== null)).toBe(true);
    }
  });

  it('does not mutate the candles or the instance', () => {
    const candles = randomWalk(100, 2);
    const snapshot = JSON.stringify(candles);
    const instance = Object.freeze(instanceOf('macd', Object.freeze({ fast: 30, slow: 10 }) as never));
    Object.freeze(candles);
    candles.forEach((c) => Object.freeze(c));
    for (const type of ALL_TYPES) computeIndicator(instanceOf(type), candles);
    computeIndicator(instance, candles);
    expect(JSON.stringify(candles)).toBe(snapshot);
    expect(instance.params).toEqual({ fast: 30, slow: 10 });
  });

  it('is deterministic and returns fresh arrays', () => {
    const candles = randomWalk(100, 2);
    const a = computeIndicator(instanceOf('bb'), candles);
    const b = computeIndicator(instanceOf('bb'), candles);
    expect(a).toEqual(b);
    expect(a.plots[0].values).not.toBe(b.plots[0].values);
  });

  it('sanitises corrupt parameters instead of failing', () => {
    const candles = randomWalk(100, 2);
    const corrupt = { ...instanceOf('sma'), params: { period: 'NaN', source: 'nothing' } } as unknown as IndicatorInstance;
    expect(computeIndicator(corrupt, candles)).toEqual(computeIndicator(instanceOf('sma'), candles));
    const missing = { ...instanceOf('rsi'), params: undefined } as unknown as IndicatorInstance;
    expect(computeIndicator(missing, candles)).toEqual(computeIndicator(instanceOf('rsi'), candles));
  });

  it('never throws on malformed input', () => {
    const candles = randomWalk(10, 2);
    expect(computeIndicator({ ...instanceOf('sma'), type: 'nope' as IndicatorType }, candles)).toEqual({ plots: [] });
    expect(computeIndicator(null as unknown as IndicatorInstance, candles)).toEqual({ plots: [] });
    expect(computeIndicator(instanceOf('sma'), null as unknown as Candle[]).plots[0].values).toEqual([]);
    const holes = [candles[0], null, candles[2]] as unknown as Candle[];
    for (const type of ALL_TYPES) {
      const result = computeIndicator(instanceOf(type, { period: 2 }), holes);
      expect(result.plots.length).toBeGreaterThan(0);
      for (const plot of result.plots) expect(plot.values).toEqual([null, null, null]);
    }
  });

  it('turns non-finite prices into nulls, never NaN', () => {
    const candles = randomWalk(60, 2);
    candles[30] = { ...candles[30], close: NaN, high: Infinity, low: -Infinity };
    for (const type of ALL_TYPES) {
      for (const plot of computeIndicator(instanceOf(type, { period: 5 }), candles).plots) {
        expect(plot.values).toHaveLength(60);
        for (const v of plot.values) expect(v === null || Number.isFinite(v)).toBe(true);
      }
    }
  });
});

describe('computeIndicator: performance', () => {
  it('computes all nine indicators over 5000 bars in well under 20 ms', () => {
    const candles = randomWalk(5000, 99, 300_000);
    const instances = ALL_TYPES.map((type) => instanceOf(type));
    const runAll = (): number => {
      const start = performance.now();
      for (const instance of instances) computeIndicator(instance, candles);
      return performance.now() - start;
    };
    // Warm the JIT, then take the median of several rounds so one GC pause cannot fail the test.
    for (let i = 0; i < 5; i++) runAll();
    const timings = Array.from({ length: 9 }, runAll).sort((a, b) => a - b);
    expect(timings[4]).toBeLessThan(20);
  });
});
