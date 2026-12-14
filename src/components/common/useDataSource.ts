import { useCallback, useSyncExternalStore } from 'react';
import { getDataSource, isStreamLive, subscribeDataSources } from '../../data';
import type { StreamSource } from '../../data';
import type { DataSourceInfo } from '../../types';

/**
 * Hook: where `symbol`'s prices come from and how fresh they are, right now. The answer changes
 * while the app runs ("real-time" while its stream is delivering, "15 s refresh" or "3 s refresh"
 * while it is not), and the component re-renders when it does.
 */
export function useDataSource(symbol: string): DataSourceInfo {
  const read = useCallback(() => getDataSource(symbol), [symbol]);
  return useSyncExternalStore(subscribeDataSources, read, read);
}

/** Hook: whether the stream of `source` (default: Binance futures) is delivering. */
export function useStreamLive(source: StreamSource = 'binance'): boolean {
  const read = useCallback(() => isStreamLive(source), [source]);
  return useSyncExternalStore(subscribeDataSources, read, read);
}

const readStreamStates = (): string => `${isStreamLive('binance')}|${isStreamLive('binance-spot')}|${isStreamLive('yahoo')}`;

/**
 * Hook: the state of every stream (Binance futures and spot, Yahoo Finance) as one value that
 * changes whenever any of them does.
 * Components that describe several sources at once (`listDataSources`, `dataSourcesOf`) use it
 * to re-render, and recompute, when a source's description changes.
 */
export function useStreamStates(): string {
  return useSyncExternalStore(subscribeDataSources, readStreamStates, readStreamStates);
}
