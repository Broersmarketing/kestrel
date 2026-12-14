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

/**
 * Hook: whether Binance's stream is delivering. Components that describe several sources at once
 * (`listDataSources`, `dataSourcesOf`) call this so they re-render, and recompute, when it changes.
 */
export function useStreamLive(): boolean {
  return useSyncExternalStore(subscribeDataSources, isStreamLive, isStreamLive);
}
