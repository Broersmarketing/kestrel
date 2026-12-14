/**
 * Pure helpers behind NumberField: parsing what the user typed, clamping, stepping and formatting.
 */

const MAX_DECIMALS = 10;

/**
 * Parses user-typed text into a number.
 * - Whitespace and ',' thousands separators are ignored: `'1,234.5'` -> 1234.5.
 * - The typographic minus '−' is accepted; a leading '+' is allowed.
 * - Returns null for empty text and for anything that is not a plain decimal number
 *   (`'abc'`, `'1.2.3'`, `'-'`, `'1e5'`).
 */
export function parseNumber(text: string): number | null {
  const cleaned = text.replace(/[\s,]/g, '').replace(/−/g, '-');
  if (cleaned === '') return null;
  if (!/^[+-]?(\d+\.?\d*|\.\d+)$/.test(cleaned)) return null;
  const value = Number(cleaned);
  return Number.isFinite(value) ? value : null;
}

/** Number of digits after the decimal point in `value` (0 for integers), capped at 10. */
export function countDecimals(value: number): number {
  if (!Number.isFinite(value) || Number.isInteger(value)) return 0;
  const text = value.toString();
  const exponent = text.indexOf('e-');
  if (exponent !== -1) return Math.min(MAX_DECIMALS, Number(text.slice(exponent + 2)));
  const dot = text.indexOf('.');
  return dot === -1 ? 0 : Math.min(MAX_DECIMALS, text.length - dot - 1);
}

/** Rounds to `decimals` places without binary floating-point artefacts (0.1 + 0.2 -> 0.3). */
export function roundTo(value: number, decimals: number): number {
  const places = Math.min(MAX_DECIMALS, Math.max(0, Math.round(decimals)));
  const rounded = Number(`${Math.round(Number(`${value}e${places}`))}e-${places}`);
  return Number.isFinite(rounded) ? rounded : value;
}

/** Limits `value` to `[min, max]`. Either bound may be undefined. */
export function clampNumber(value: number, min?: number, max?: number): number {
  let out = value;
  if (min !== undefined && out < min) out = min;
  if (max !== undefined && out > max) out = max;
  return out;
}

/** Constraints shared by the NumberField helpers. */
export interface NumberConstraints {
  min?: number;
  max?: number;
  /** Decimal places kept after rounding. Undefined keeps what the user typed. */
  precision?: number;
}

/** Rounds to `precision` (when given) and clamps to `[min, max]`. Null stays null. */
export function normalizeNumber(value: number | null, constraints: NumberConstraints): number | null {
  if (value === null || !Number.isFinite(value)) return null;
  const rounded = constraints.precision === undefined ? value : roundTo(value, constraints.precision);
  return clampNumber(rounded, constraints.min, constraints.max);
}

/**
 * Moves `value` by `direction * step * multiplier`, then rounds away floating-point noise and
 * clamps. An empty value (null) steps from 0, or from `min` when 0 is below it.
 */
export function stepNumber(
  value: number | null,
  direction: 1 | -1,
  step: number,
  constraints: NumberConstraints,
  multiplier = 1,
): number {
  const { min, max, precision } = constraints;
  const safeStep = Number.isFinite(step) && step > 0 ? step : 1;
  if (value === null) {
    const start = clampNumber(0, min, max);
    if (start !== 0) return start;
  }
  const base = value ?? 0;
  const decimals = Math.max(precision ?? 0, countDecimals(safeStep), countDecimals(base));
  const next = roundTo(base + direction * safeStep * multiplier, decimals);
  return clampNumber(next, min, max);
}

/**
 * Text shown in the field for `value`: fixed to `precision` decimals when given, otherwise the
 * shortest exact representation (no exponent). `grouping` adds ',' thousands separators.
 * Null renders as an empty string.
 */
export function formatNumber(value: number | null, precision?: number, grouping = false): string {
  if (value === null || !Number.isFinite(value)) return '';
  const digits = precision === undefined ? countDecimals(value) : Math.min(MAX_DECIMALS, Math.max(0, Math.round(precision)));
  const text = (precision === undefined ? value : roundTo(value, digits)).toFixed(digits);
  if (!grouping) return text;
  const negative = text.startsWith('-');
  const [whole, fraction] = (negative ? text.slice(1) : text).split('.');
  const grouped = whole.replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  return (negative ? '-' : '') + grouped + (fraction !== undefined ? `.${fraction}` : '');
}
