import { clampNumber, countDecimals, formatNumber, normalizeNumber, parseNumber, roundTo, stepNumber } from './numberMath';

describe('parseNumber', () => {
  it('parses plain and grouped numbers', () => {
    expect(parseNumber('42')).toBe(42);
    expect(parseNumber('1,234.5')).toBe(1234.5);
    expect(parseNumber(' 12 345 ')).toBe(12345);
    expect(parseNumber('.5')).toBe(0.5);
    expect(parseNumber('5.')).toBe(5);
    expect(parseNumber('+3')).toBe(3);
  });

  it('accepts both minus signs', () => {
    expect(parseNumber('-1.5')).toBe(-1.5);
    expect(parseNumber('−1.5')).toBe(-1.5);
  });

  it('returns null for empty or malformed text', () => {
    for (const text of ['', '   ', 'abc', '1.2.3', '-', '.', '1e5', '12px', '--1']) {
      expect(parseNumber(text)).toBeNull();
    }
  });
});

describe('rounding helpers', () => {
  it('counts decimals', () => {
    expect(countDecimals(1)).toBe(0);
    expect(countDecimals(0.05)).toBe(2);
    expect(countDecimals(1e-7)).toBe(7);
  });

  it('rounds without floating-point artefacts', () => {
    expect(roundTo(0.1 + 0.2, 2)).toBe(0.3);
    expect(roundTo(1.005, 2)).toBe(1.01);
    expect(roundTo(12.3456, 0)).toBe(12);
  });

  it('clamps to optional bounds', () => {
    expect(clampNumber(5, 1, 3)).toBe(3);
    expect(clampNumber(-5, 1, 3)).toBe(1);
    expect(clampNumber(5)).toBe(5);
    expect(clampNumber(5, undefined, 4)).toBe(4);
  });

  it('normalizes by rounding then clamping', () => {
    expect(normalizeNumber(12.3456, { precision: 2 })).toBe(12.35);
    expect(normalizeNumber(0, { min: 1 })).toBe(1);
    expect(normalizeNumber(null, { min: 1 })).toBeNull();
    expect(normalizeNumber(99.999, { precision: 2, max: 50 })).toBe(50);
  });
});

describe('stepNumber', () => {
  it('steps up and down without drift', () => {
    expect(stepNumber(0.1, 1, 0.2, {})).toBe(0.3);
    expect(stepNumber(1, -1, 0.05, { precision: 2 })).toBe(0.95);
    expect(stepNumber(10, 1, 1, {}, 10)).toBe(20);
  });

  it('clamps at the bounds', () => {
    expect(stepNumber(9.5, 1, 1, { max: 10 })).toBe(10);
    expect(stepNumber(1, -1, 5, { min: 0 })).toBe(0);
  });

  it('starts an empty value from zero or from min', () => {
    expect(stepNumber(null, 1, 1, {})).toBe(1);
    expect(stepNumber(null, -1, 1, {})).toBe(-1);
    expect(stepNumber(null, 1, 1, { min: 5 })).toBe(5);
  });

  it('falls back to a step of 1 for invalid steps', () => {
    expect(stepNumber(1, 1, 0, {})).toBe(2);
    expect(stepNumber(1, 1, Number.NaN, {})).toBe(2);
  });
});

describe('formatNumber', () => {
  it('pads to the precision', () => {
    expect(formatNumber(1.5, 2)).toBe('1.50');
    expect(formatNumber(3, 0)).toBe('3');
  });

  it('keeps the typed decimals when no precision is set', () => {
    expect(formatNumber(1.25)).toBe('1.25');
    expect(formatNumber(100)).toBe('100');
  });

  it('adds thousands separators on request', () => {
    expect(formatNumber(1234567.891, 2, true)).toBe('1,234,567.89');
    expect(formatNumber(-1234, 0, true)).toBe('-1,234');
    expect(formatNumber(999, 0, true)).toBe('999');
  });

  it('renders null as empty text', () => {
    expect(formatNumber(null, 2)).toBe('');
  });
});
