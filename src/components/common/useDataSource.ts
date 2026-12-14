import { useCallback, useSyncExternalStore } from 'react';
import { getDataSource, isStreamLive, subscribeDataSources } from '../../data';
import type { DataSourceInfo } from '../../types';

/**
 * Hook: where `symbol`'s prices come from and how fresh they are, right now. Binance's answer
 * changes while the app runs ("real-time" while its stream is delivering, "3 s refresh" while it
 * is not), and the component re-renders when it does.
 */
export function useDataSource(symbol: string): DataSourceInfo {
  const read = useCallback(() => getDataSource(symbol), [symbol]);
  return useSyncExternalStore(subscribeDataSources, read, read);
}

/** Hook: whether the Binance stream of `source` (default: futures) is delivering. */
export function useStreamLive(source: 'binance' | 'binance-spot' = 'binance'): boolean {
  const read = useCallback(() => isStreamLive(source), [source]);
  return useSyncExternalStore(subscribeDataSources, read, read);
}

const readStreamStates = (): string => `${isStreamLive('binance')}|${isStreamLive('binance-spot')}`;

/**
 * Hook: the state of both Binance streams as one value that changes whenever either does.
 * Components that describe several sources at once (`listDataSources`, `dataSourcesOf`) use it
 * to re-render, and recompute, when a source's description changes.
 */
export function useStreamStates(): string {
  return useSyncExternalStore(subscribeDataSources, readStreamStates, readStreamStates);
}
