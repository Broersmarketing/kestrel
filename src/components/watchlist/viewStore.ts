/**
 * View state of the watchlist panel that should outlive the panel itself: the shell unmounts the
 * panel when another sidebar tab or phone view is shown, and the chosen sort must still be there
 * on return. In memory only; a reload starts in custom order.
 */
import { create } from 'zustand';
import type { SortMode } from './sort';

interface WatchlistViewState {
  sortMode: SortMode;
  setSortMode: (mode: SortMode) => void;
}

/** Hook over the watchlist panel's view state. */
export const useWatchlistViewStore = create<WatchlistViewState>()((set) => ({
  sortMode: 'custom',
  setSortMode: (sortMode) => set({ sortMode }),
}));

/** Back to custom order. For tests and a full data reset. */
export function resetWatchlistView(): void {
  useWatchlistViewStore.setState({ sortMode: 'custom' });
}
