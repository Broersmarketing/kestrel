import { useEffect, useMemo, useRef, useState } from 'react';
import { getLatestQuote } from '../../store';
import { useEvent } from '../../ui';
import type { SortMode } from './sort';
import { isChangeSort, sameOrder, sortSymbols } from './sort';

/** How often a change-sorted list is re-ordered. Slower than the quote tick so rows do not jump every second. */
export const RESORT_INTERVAL_MS = 5000;

function changeOf(symbol: string): number | null {
  return getLatestQuote(symbol)?.changePct ?? null;
}

/**
 * The symbols of a list in display order.
 *
 * Change-based sorts read the latest quotes and are refreshed every
 * {@link RESORT_INTERVAL_MS}, not on every tick, and the returned array keeps its identity while
 * the order is unchanged, so the list re-renders only when rows actually move. `beforeResort` runs
 * right before a timed refresh; return false from it to skip that refresh (e.g. while a row menu
 * is open).
 */
export function useSortedSymbols(
  symbols: readonly string[],
  mode: SortMode,
  beforeResort?: () => boolean | void,
): readonly string[] {
  const [epoch, setEpoch] = useState(0);
  const previous = useRef<readonly string[]>(symbols);
  const live = isChangeSort(mode);
  const allowResort = useEvent((): boolean => beforeResort?.() !== false);

  useEffect(() => {
    if (!live) return;
    const timer = setInterval(() => {
      if (allowResort()) setEpoch((value) => value + 1);
    }, RESORT_INTERVAL_MS);
    return () => clearInterval(timer);
  }, [live, allowResort]);

  return useMemo(() => {
    const next = mode === 'custom' ? symbols : sortSymbols(symbols, mode, changeOf);
    if (sameOrder(previous.current, next)) return previous.current;
    previous.current = next;
    return next;
    // `epoch` is the timed refresh of the change-based sorts.
  }, [symbols, mode, epoch]);
}
