import {
  MAX_NAME_LENGTH,
  asBoolean,
  asFiniteNumber,
  asString,
  clamp,
  cloneJson,
  copyName,
  deepEqual,
  isRecord,
  moveItem,
  normalizeName,
  oneOf,
  repairName,
  validateName,
} from './validate';

describe('narrowing helpers', () => {
  it('recognises plain records only', () => {
    expect(isRecord({})).toBe(true);
    expect(isRecord({ a: 1 })).toBe(true);
    for (const value of [null, undefined, [], 'x', 1, true]) expect(isRecord(value)).toBe(false);
  });

  it('falls back for values of the wrong type', () => {
    expect(asString('a', 'z')).toBe('a');
    expect(asString(1, 'z')).toBe('z');
    expect(asBoolean(false, true)).toBe(false);
    expect(asBoolean('false', true)).toBe(true);
    expect(asFiniteNumber(3, 0)).toBe(3);
    for (const value of [Number.NaN, Infinity, -Infinity, '3', null]) expect(asFiniteNumber(value, 7)).toBe(7);
    expect(oneOf('b', ['a', 'b'] as const, 'a')).toBe('b');
    expect(oneOf('c', ['a', 'b'] as const, 'a')).toBe('a');
    expect(oneOf(2, ['a', 'b'] as const, 'a')).toBe('a');
  });

  it('clamps, treating non-finite input as the minimum', () => {
    expect(clamp(5, 1, 10)).toBe(5);
    expect(clamp(-5, 1, 10)).toBe(1);
    expect(clamp(50, 1, 10)).toBe(10);
    expect(clamp(Number.NaN, 1, 10)).toBe(1);
  });
});

describe('names', () => {
  it('normalises whitespace', () => {
    expect(normalizeName('  a   b\t c ')).toBe('a b c');
  });

  it('validates length and uniqueness', () => {
    expect(validateName(' Tech ', [], 'Watchlist')).toEqual({ ok: true, name: 'Tech' });
    expect(validateName('', [], 'Watchlist')).toEqual({ ok: false, error: 'Watchlist name is required.' });
    expect(validateName(undefined, [], 'Layout')).toEqual({ ok: false, error: 'Layout name is required.' });
    expect(validateName('a'.repeat(MAX_NAME_LENGTH), [], 'Layout')).toMatchObject({ ok: true });
    expect(validateName('a'.repeat(MAX_NAME_LENGTH + 1), [], 'Layout')).toMatchObject({ ok: false });
    expect(validateName('tech', ['TECH'], 'Watchlist')).toEqual({ ok: false, error: 'A watchlist named "tech" already exists.' });
  });

  it('counts characters, not UTF-16 units', () => {
    expect(validateName('\u{1F680}'.repeat(MAX_NAME_LENGTH), [], 'Layout')).toMatchObject({ ok: true });
  });

  it('derives copy names that are unique and fit the limit', () => {
    expect(copyName('Tech', ['Tech'])).toBe('Tech copy');
    expect(copyName('Tech', ['Tech', 'tech COPY'])).toBe('Tech copy 2');
    expect(copyName('Tech', ['Tech', 'Tech copy', 'Tech copy 2'])).toBe('Tech copy 3');
    const long = copyName('x'.repeat(MAX_NAME_LENGTH), []);
    expect(long).toHaveLength(MAX_NAME_LENGTH);
    expect(long.endsWith(' copy')).toBe(true);
  });

  it('repairs stored names', () => {
    expect(repairName('  Mine ', [], 'Layout')).toBe('Mine');
    expect(repairName(null, [], 'Layout')).toBe('Layout');
    expect(repairName('', ['layout'], 'Layout')).toBe('Layout 2');
    expect(repairName('Mine', ['mine', 'Mine 2'], 'Layout')).toBe('Mine 3');
    expect(repairName('y'.repeat(60), [], 'Layout')).toBe('y'.repeat(MAX_NAME_LENGTH));
    const repaired = repairName('y'.repeat(60), ['y'.repeat(MAX_NAME_LENGTH)], 'Layout');
    expect(repaired).toHaveLength(MAX_NAME_LENGTH);
    expect(repaired.endsWith(' 2')).toBe(true);
  });
});

describe('moveItem', () => {
  it('moves an element and clamps the target', () => {
    expect(moveItem(['a', 'b', 'c'], 0, 2)).toEqual(['b', 'c', 'a']);
    expect(moveItem(['a', 'b', 'c'], 2, 0)).toEqual(['c', 'a', 'b']);
    expect(moveItem(['a', 'b', 'c'], 0, 50)).toEqual(['b', 'c', 'a']);
    expect(moveItem(['a', 'b', 'c'], 2, -4)).toEqual(['c', 'a', 'b']);
  });

  it('returns the same array for no-ops and invalid input', () => {
    const items = ['a', 'b', 'c'];
    expect(moveItem(items, 1, 1)).toBe(items);
    expect(moveItem(items, -1, 0)).toBe(items);
    expect(moveItem(items, 3, 0)).toBe(items);
    expect(moveItem(items, 0.5, 1)).toBe(items);
    expect(moveItem(items, 0, Number.NaN)).toBe(items);
    expect(items).toEqual(['a', 'b', 'c']);
  });
});

describe('deepEqual and cloneJson', () => {
  it('compares structurally', () => {
    expect(deepEqual({ a: [1, { b: 2 }], c: 'x' }, { c: 'x', a: [1, { b: 2 }] })).toBe(true);
    expect(deepEqual({ a: [1, 2] }, { a: [2, 1] })).toBe(false);
    expect(deepEqual({ a: 1 }, { a: 1, b: 2 })).toBe(false);
    expect(deepEqual([1], { 0: 1 })).toBe(false);
    expect(deepEqual(null, {})).toBe(false);
    expect(deepEqual(Number.NaN, Number.NaN)).toBe(true);
    expect(deepEqual(1, '1')).toBe(false);
  });

  it('treats -0 and 0 as equal, like a JSON round trip does', () => {
    expect(deepEqual(-0, 0)).toBe(true);
    expect(deepEqual(0, -0)).toBe(true);
    const point = { time: 5, price: -0 };
    expect(deepEqual(point, cloneJson(point))).toBe(true);
    expect(deepEqual([{ a: -0 }], [{ a: 0 }])).toBe(true);
  });

  it('treats undefined properties as absent', () => {
    expect(deepEqual({ a: 1, b: undefined }, { a: 1 })).toBe(true);
    expect(deepEqual({ a: 1 }, { a: 1, b: undefined })).toBe(true);
    expect(deepEqual({ a: undefined }, { b: undefined })).toBe(true);
    expect(deepEqual({ a: 1, b: undefined }, { a: 1, c: 2 })).toBe(false);
  });

  it('clones without sharing references, and the clone compares equal', () => {
    const original = { list: [{ n: 1 }], flag: true, skip: undefined };
    const copy = cloneJson(original);
    expect(copy).toEqual({ list: [{ n: 1 }], flag: true });
    expect(copy.list).not.toBe(original.list);
    expect(copy.list[0]).not.toBe(original.list[0]);
    expect(deepEqual(original, copy)).toBe(true);
  });
});
