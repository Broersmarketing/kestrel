/**
 * Display orders of a watchlist. Sorting is a view over the saved list: the custom order in the
 * store is never rewritten by choosing a sort.
 */

/** How the rows of the watchlist are ordered on screen. */
export type SortMode = 'custom' | 'symbol' | 'changeDesc' | 'changeAsc';

/** A sort choice as shown in the sort menu. */
export interface SortOption {
  value: SortMode;
  label: string;
}

/** Every sort mode, in menu order. */
export const SORT_OPTIONS: readonly SortOption[] = [
  { value: 'custom', label: 'Custom order' },
  { value: 'symbol', label: 'Symbol A–Z' },
  { value: 'changeDesc', label: 'Change % high–low' },
  { value: 'changeAsc', label: 'Change % low–high' },
];

/** Menu label of a sort mode. */
export function sortLabel(mode: SortMode): string {
  return SORT_OPTIONS.find((option) => option.value === mode)?.label ?? SORT_OPTIONS[0].label;
}

/** True for the modes that depend on quotes and therefore need re-sorting as prices move. */
export function isChangeSort(mode: SortMode): boolean {
  return mode === 'changeDesc' || mode === 'changeAsc';
}

/**
 * `symbols` in display order for `mode`. Always a new array; the input is not touched.
 *  - 'custom' keeps the saved order.
 *  - 'symbol' sorts tickers alphabetically.
 *  - the change modes sort by `changeOf(symbol)` (percent); symbols without a value go last.
 * Ties keep their saved relative order, so the result is stable from tick to tick.
 */
export function sortSymbols(
  symbols: readonly string[],
  mode: SortMode,
  changeOf: (symbol: string) => number | null | undefined,
): string[] {
  if (mode === 'custom') return symbols.slice();
  const indexed = symbols.map((symbol, index) => ({ symbol, index }));
  if (mode === 'symbol') {
    indexed.sort((a, b) => (a.symbol < b.symbol ? -1 : a.symbol > b.symbol ? 1 : a.index - b.index));
    return indexed.map((entry) => entry.symbol);
  }
  const sign = mode === 'changeDesc' ? -1 : 1;
  const keyed = indexed.map((entry) => {
    const raw = changeOf(entry.symbol);
    return { ...entry, change: typeof raw === 'number' && Number.isFinite(raw) ? raw : null };
  });
  keyed.sort((a, b) => {
    if (a.change === null || b.change === null) {
      if (a.change === b.change) return a.index - b.index;
      return a.change === null ? 1 : -1;
    }
    if (a.change === b.change) return a.index - b.index;
    return a.change < b.change ? sign * -1 : sign;
  });
  return keyed.map((entry) => entry.symbol);
}

/** True when two orders list the same symbols in the same sequence. */
export function sameOrder(a: readonly string[], b: readonly string[]): boolean {
  if (a === b) return true;
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i += 1) {
    if (a[i] !== b[i]) return false;
  }
  return true;
}
