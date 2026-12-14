/**
 * Parameter plumbing shared by every indicator: reusable parameter definitions, coercion of
 * untrusted values (saved layouts, form inputs) and typed readers.
 */
import type { IndicatorDef, IndicatorParamDef, IndicatorParamValue, PriceSource } from './types';
import { isPriceSource } from './source';

/** Largest look-back any period parameter accepts. */
export const MAX_PERIOD = 500;

/**
 * An IndicatorDef plus an optional cross-parameter rule. `normalize` receives parameters that are
 * already individually valid and returns a set that is also valid in combination.
 */
export interface IndicatorModule extends IndicatorDef {
  normalize?(params: Record<string, IndicatorParamValue>): Record<string, IndicatorParamValue>;
}

/** An integer look-back parameter in 1..MAX_PERIOD. */
export function periodParam(key: string, label: string, defaultValue: number, min = 1): IndicatorParamDef {
  return { key, label, kind: 'int', default: defaultValue, min, max: MAX_PERIOD, step: 1 };
}

/** The standard price-source parameter (key 'source', default 'close'). */
export function sourceParam(): IndicatorParamDef {
  return { key: 'source', label: 'Source', kind: 'source', default: 'close' };
}

/** A finite number from a number or a numeric string; `null` for anything else. */
function toFiniteNumber(value: unknown): number | null {
  if (typeof value === 'number') return Number.isFinite(value) ? value : null;
  if (typeof value === 'string') {
    const trimmed = value.trim();
    if (trimmed === '') return null;
    const parsed = Number(trimmed);
    return Number.isFinite(parsed) ? parsed : null;
  }
  return null;
}

function sanitizeOne(def: IndicatorParamDef, value: unknown): IndicatorParamValue {
  if (def.kind === 'source') {
    if (isPriceSource(value)) return value;
    if (typeof value === 'string') {
      const lowered = value.trim().toLowerCase();
      if (isPriceSource(lowered)) return lowered;
    }
    return def.default;
  }
  let n = toFiniteNumber(value);
  if (n === null) return def.default;
  if (def.kind === 'int') n = Math.round(n);
  if (def.min !== undefined && n < def.min) n = def.min;
  if (def.max !== undefined && n > def.max) n = def.max;
  return n + 0;
}

/**
 * Returns a complete, valid parameter record for the given definitions:
 *  - missing keys get their default; unknown keys are dropped;
 *  - numbers (or numeric strings) are coerced, ints rounded half-up, then clamped to min/max;
 *  - NaN, Infinity, empty strings and non-numeric values fall back to the default;
 *  - sources must be a known PriceSource (matched case-insensitively), else the default.
 * `raw` may be anything, including null or a non-object.
 */
export function sanitizeAgainst(
  defs: readonly IndicatorParamDef[],
  raw: unknown,
): Record<string, IndicatorParamValue> {
  const input: Record<string, unknown> =
    typeof raw === 'object' && raw !== null ? (raw as Record<string, unknown>) : {};
  const out: Record<string, IndicatorParamValue> = {};
  for (const def of defs) {
    out[def.key] = sanitizeOne(def, Object.hasOwn(input, def.key) ? input[def.key] : undefined);
  }
  return out;
}

/** Reads a numeric parameter from an already sanitised record (NaN if it is not a number). */
export function numberParam(params: Record<string, IndicatorParamValue>, key: string): number {
  const value = params[key];
  return typeof value === 'number' ? value : NaN;
}

/** Reads the price source from an already sanitised record ('close' if absent or invalid). */
export function priceSourceParam(params: Record<string, IndicatorParamValue>, key = 'source'): PriceSource {
  const value = params[key];
  return isPriceSource(value) ? value : 'close';
}
