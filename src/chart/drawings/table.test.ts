import { tableCells, tableFits, tableText } from './table';
import { MAX_TABLE_COLUMNS, MAX_TABLE_ROWS } from './types';

describe('table text', () => {
  it('reads rows from lines and cells from tabs, padded to a rectangle', () => {
    expect(tableCells('Level\tPrice\nEntry\nStop\t1.2\tx')).toEqual([
      ['Level', 'Price', ''],
      ['Entry', '', ''],
      ['Stop', '1.2', 'x'],
    ]);
    expect(tableCells('')).toEqual([['']]);
  });

  it('caps rows and columns', () => {
    const big = Array.from({ length: 30 }, () => Array.from({ length: 12 }, () => 'a').join('\t')).join('\n');
    const cells = tableCells(big);
    expect(cells).toHaveLength(MAX_TABLE_ROWS);
    expect(cells[0]).toHaveLength(MAX_TABLE_COLUMNS);
  });

  it('writes cells back, flattening tabs and line breaks inside a cell', () => {
    const cells = [
      ['a\tb', 'c'],
      ['d\ne', ''],
    ];
    expect(tableText(cells)).toBe('a b\tc\nd e\t');
    expect(tableCells(tableText(cells))).toEqual([
      ['a b', 'c'],
      ['d e', ''],
    ]);
  });

  it('knows when a table no longer fits in a drawing', () => {
    expect(tableFits([['a', 'b']])).toBe(true);
    expect(tableFits(Array.from({ length: 10 }, () => Array.from({ length: 6 }, () => 'x'.repeat(20))))).toBe(false);
  });
});
