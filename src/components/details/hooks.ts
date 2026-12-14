import { useCallback, useEffect, useState, useSyncExternalStore } from 'react';
import { fetchStats, getPerpInfo, getPerpMarketStats, subscribeMarketData } from '../../data';
import type { PerpInfo, PerpMarketStats, SymbolStats } from '../../types';

/** How often the slow statistics and the session countdown are refreshed. */
export const SLOW_REFRESH_MS = 60_000;

/**
 * Hook: the current time, refreshed about once a minute (and when the tab becomes visible again).
 * For countdowns that only need minute precision.
 */
export function useMinuteNow(): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const update = (): void => setNow(Date.now());
    const onVisibility = (): void => {
      if (!document.hidden) update();
    };
    const timer = setInterval(update, SLOW_REFRESH_MS);
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      clearInterval(timer);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, []);
  return now;
}

/** Loading state of the slow statistics of one symbol. */
export type StatsState = { status: 'loading' } | { status: 'ready'; stats: SymbolStats } | { status: 'error' };

interface StatsResult {
  symbol: string;
  stats: SymbolStats | null;
}

/**
 * Hook: the slow statistics (52-week range, volumes, performance, volatility) of `symbol`, loaded
 * from the data source. The state is 'loading' until the first answer and 'error' when the source
 * could not be reached and there are no earlier numbers to show. The numbers are refreshed once a
 * minute; `retry` loads again after an error.
 */
export function useSymbolStats(symbol: string): { state: StatsState; retry: () => void } {
  const [result, setResult] = useState<StatsResult | null>(null);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    let active = true;
    const load = (): void => {
      fetchStats(symbol, { signal: controller.signal }).then(
        (stats) => {
          if (active) setResult({ symbol, stats });
        },
        () => {
          // A failed refresh keeps the numbers already on screen.
          if (active) setResult((previous) => (previous?.symbol === symbol && previous.stats ? previous : { symbol, stats: null }));
        },
      );
    };
    load();
    const timer = setInterval(load, SLOW_REFRESH_MS);
    return () => {
      active = false;
      controller.abort();
      clearInterval(timer);
    };
  }, [symbol, attempt]);

  const retry = (): void => {
    setResult(null);
    setAttempt((value) => value + 1);
  };

  if (!result || result.symbol !== symbol) return { state: { status: 'loading' }, retry };
  if (!result.stats) return { state: { status: 'error' }, retry };
  return { state: { status: 'ready', stats: result.stats }, retry };
}

/** How often the funding figures are read again, which is what keeps them polled. */
const PERP_KEEP_ALIVE_MS = 2_000;

/**
 * Hook: mark price, index price and funding of the perpetual `symbol`, following the data layer.
 * Null while nothing has arrived yet, when the source cannot be reached before the first answer,
 * and for a symbol that is not a perpetual (nothing is requested then).
 */
export function usePerpInfo(symbol: string): PerpInfo | null {
  const read = useCallback((): PerpInfo | null => {
    try {
      return getPerpInfo(symbol);
    } catch {
      return null;
    }
  }, [symbol]);
  const info = useSyncExternalStore(subscribeMarketData, read, read);
  useEffect(() => {
    // The data layer only refreshes what was read recently.
    const timer = setInterval(read, PERP_KEEP_ALIVE_MS);
    return () => clearInterval(timer);
  }, [read]);
  return info;
}

/**
 * Hook: market activity of the perpetual `symbol` (turnover, open interest, long/short splits,
 * taker volume, funding history), following the data layer. Null until the first round of
 * requests has answered, and for a symbol that is not a perpetual (nothing is requested then).
 */
export function usePerpMarketStats(symbol: string): PerpMarketStats | null {
  const read = useCallback((): PerpMarketStats | null => {
    try {
      return getPerpMarketStats(symbol);
    } catch {
      return null;
    }
  }, [symbol]);
  const stats = useSyncExternalStore(subscribeMarketData, read, read);
  useEffect(() => {
    // The data layer only refreshes what was read recently.
    const timer = setInterval(read, PERP_KEEP_ALIVE_MS);
    return () => clearInterval(timer);
  }, [read]);
  return stats;
}
