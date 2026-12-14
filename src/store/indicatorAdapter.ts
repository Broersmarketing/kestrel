/**
 * The stores' only doorway to the indicator library. Wraps the three registry functions the
 * stores rely on (`createIndicatorInstance`, `sanitizeParams`, `getIndicatorDef`) so that an
 * unknown type or a failure inside the library yields "nothing" instead of an exception.
 */
import { createIndicatorInstance, getIndicatorDef, sanitizeParams } from '../indicators';
import type { IndicatorDef, IndicatorInstance, IndicatorParamValue, IndicatorType } from '../indicators/types';

/** The definition for `type`, or undefined when it is not a registered indicator type. Never throws. */
export function indicatorDef(type: unknown): IndicatorDef | undefined {
  if (typeof type !== 'string' || type === '') return undefined;
  try {
    const def: IndicatorDef | undefined = getIndicatorDef(type as IndicatorType);
    return def && def.type === type ? def : undefined;
  } catch {
    return undefined;
  }
}

/** Type guard for indicator types read from untrusted data. */
export function isKnownIndicatorType(type: unknown): type is IndicatorType {
  return indicatorDef(type) !== undefined;
}

/**
 * A new instance of `type` with default parameters and an id not used by `existing`, or null
 * when the type is unknown or the library fails.
 */
export function newIndicator(type: unknown, existing: readonly IndicatorInstance[]): IndicatorInstance | null {
  if (!isKnownIndicatorType(type)) return null;
  try {
    return createIndicatorInstance(type, [...existing]);
  } catch {
    return null;
  }
}

/**
 * A complete, valid parameter record for `type` built from untrusted `params` (missing keys get
 * defaults, out-of-range values are clamped). Returns `{}` for an unknown type or on failure.
 */
export function cleanParams(type: IndicatorType, params: unknown): Record<string, IndicatorParamValue> {
  try {
    const source: Record<string, IndicatorParamValue> =
      typeof params === 'object' && params !== null && !Array.isArray(params)
        ? (params as Record<string, IndicatorParamValue>)
        : {};
    return sanitizeParams(type, source);
  } catch {
    return {};
  }
}

/**
 * A new instance of `type` with one integer parameter overridden: the first integer parameter in
 * the definition (the look-back period for every moving average and oscillator). Used to build
 * the default "EMA 20 / EMA 50 / RSI 14" set without hard-coding parameter keys.
 */
export function newIndicatorWithPeriod(
  type: IndicatorType,
  period: number,
  existing: readonly IndicatorInstance[],
): IndicatorInstance | null {
  const instance = newIndicator(type, existing);
  if (!instance) return null;
  const key = indicatorDef(type)?.params.find((param) => param.kind === 'int')?.key;
  if (key === undefined) return instance;
  return { ...instance, params: cleanParams(type, { ...instance.params, [key]: period }) };
}
