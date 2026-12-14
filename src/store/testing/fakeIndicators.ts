/**
 * Test double for the indicator library (src/indicators), limited to the three functions the
 * stores depend on. Store tests replace that module with `fakeIndicatorsModule`:
 *
 *   vi.mock('../indicators', async () => (await import('./testing/fakeIndicators')).fakeIndicatorsModule);
 *
 * Not part of the public store API and never imported by application code.
 */
import type { IndicatorDef, IndicatorInstance, IndicatorParamValue, IndicatorType } from '../../indicators/types';

const COLORS = ['#4f8ff7', '#e08a1e', '#a66bd9', '#1fa99b'];

function def(type: IndicatorType, shortName: string, placement: 'overlay' | 'pane', colorSlots: string[], period: number): IndicatorDef {
  return {
    type,
    name: shortName,
    shortName,
    description: `${shortName} test double.`,
    placement,
    category: placement === 'overlay' ? 'Trend' : 'Momentum',
    params: [
      { key: 'period', label: 'Period', kind: 'int', default: period, min: 1, max: 500, step: 1 },
      { key: 'source', label: 'Source', kind: 'source', default: 'close' },
    ],
    colorSlots,
    compute: () => ({ plots: [] }),
  };
}

const DEFS: readonly IndicatorDef[] = [
  def('sma', 'SMA', 'overlay', ['Line'], 20),
  def('ema', 'EMA', 'overlay', ['Line'], 20),
  def('rsi', 'RSI', 'pane', ['RSI'], 14),
  def('macd', 'MACD', 'pane', ['MACD', 'Signal'], 12),
];

let counter = 0;

function getIndicatorDef(type: IndicatorType): IndicatorDef {
  const found = DEFS.find((entry) => entry.type === type);
  if (!found) throw new RangeError(`Unknown indicator type: ${String(type)}`);
  return found;
}

function sanitizeParams(type: IndicatorType, params: unknown): Record<string, IndicatorParamValue> {
  const found = DEFS.find((entry) => entry.type === type);
  if (!found) return {};
  const input = typeof params === 'object' && params !== null ? (params as Record<string, unknown>) : {};
  const out: Record<string, IndicatorParamValue> = {};
  for (const param of found.params) {
    const value = input[param.key];
    if (param.kind === 'source') {
      out[param.key] = value === 'open' || value === 'high' || value === 'low' || value === 'close' ? value : param.default;
    } else if (typeof value === 'number' && Number.isFinite(value)) {
      out[param.key] = Math.min(param.max ?? Infinity, Math.max(param.min ?? -Infinity, Math.round(value)));
    } else {
      out[param.key] = param.default;
    }
  }
  return out;
}

/** Stand-in for the exports of src/indicators that the stores use. */
export const fakeIndicatorsModule = {
  getIndicatorDef,
  sanitizeParams,
  createIndicatorInstance(type: IndicatorType, existing: readonly IndicatorInstance[] = []): IndicatorInstance {
    const found = getIndicatorDef(type);
    counter += 1;
    return {
      id: `ind_${counter}`,
      type: found.type,
      params: sanitizeParams(found.type, undefined),
      colors: found.colorSlots.map((_, slot) => COLORS[(existing.length + slot) % COLORS.length]),
      visible: true,
    };
  },
};
