import { useCallback, useSyncExternalStore } from 'react';
import { getDataStatus, subscribeDataStatus } from '../../data';
import type { DataStatus } from '../../data';
import type { DataSourceId } from '../../types';

/**
 * Hook: whether a market-data source is currently reachable, and since when. Without `source` it
 * answers for all sources together (failing if any source that was asked is failing).
 */
export function useDataStatus(source?: DataSourceId): DataStatus {
  const read = useCallback(() => getDataStatus(source), [source]);
  return useSyncExternalStore(subscribeDataStatus, read, read);
}
