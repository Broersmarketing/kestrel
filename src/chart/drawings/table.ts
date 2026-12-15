/**
 * The text of a table drawing: rows are lines, cells are separated by tabs. Pure helpers shared
 * by the painter and the editor.
 */
import { MAX_DRAWING_TEXT, MAX_TABLE_COLUMNS, MAX_TABLE_ROWS } from './types';

/**
 * The cells of a table text as a rectangle: at least one row and one column, at most
 * MAX_TABLE_ROWS by MAX_TABLE_COLUMNS, every row padded to the widest one.
 */
export function tableCells(text: string): string[][] {
  const rows = text
    .split('\n')
    .slice(0, MAX_TABLE_ROWS)
    .map((line) => line.split('\t').slice(0, MAX_TABLE_COLUMNS));
  const columns = Math.max(1, ...rows.map((row) => row.length));
  return rows.map((row) => Array.from({ length: columns }, (_, column) => row[column] ?? ''));
}

/** The text for a rectangle of cells. Tabs and line breaks inside a cell become spaces. */
export function tableText(cells: readonly (readonly string[])[]): string {
  return cells.map((row) => row.map((cell) => cell.replace(/[\t\n\r]+/g, ' ')).join('\t')).join('\n');
}

/** True when the cells fit in a drawing's text. */
export function tableFits(cells: readonly (readonly string[])[]): boolean {
  return tableText(cells).length <= MAX_DRAWING_TEXT;
}
