/**
 * Watchlist operations shared by the row keyboard shortcuts and the row menu. They talk to the
 * stores directly and report through toasts, so they can run from any handler.
 */
import { useChartStore, useWatchlistStore } from '../../store';
import { toast } from '../../ui';

/** Charts `symbol`. Returns true on success; a failure is reported in a toast. */
export function chartSymbol(symbol: string): boolean {
  const result = useChartStore.getState().setSymbol(symbol);
  if (result.ok) return true;
  toast({ title: 'Could not open the chart', description: result.error, tone: 'danger' });
  return false;
}

/** Puts a removed symbol back at the position it had. Used by the Undo action. */
export function restoreSymbol(listId: string, symbol: string, index: number): void {
  const result = useWatchlistStore.getState().addSymbol(listId, symbol);
  if (!result.ok) {
    toast({ title: 'Could not undo', description: result.error, tone: 'danger' });
    return;
  }
  const state = useWatchlistStore.getState();
  const list = state.lists.find((entry) => entry.id === listId);
  if (list) state.moveSymbol(listId, list.symbols.length - 1, index);
}

/**
 * Removes `symbol` from a list and offers Undo in a toast. Returns false when the list or symbol
 * is not there any more.
 */
export function removeSymbolWithUndo(listId: string, symbol: string): boolean {
  const state = useWatchlistStore.getState();
  const list = state.lists.find((entry) => entry.id === listId);
  const index = list ? list.symbols.indexOf(symbol) : -1;
  if (!list || index === -1) return false;
  state.removeSymbol(listId, symbol);
  toast({
    title: `${symbol} removed from ${list.name}`,
    action: { label: 'Undo', onClick: () => restoreSymbol(listId, symbol, index) },
  });
  return true;
}

/** Adds `symbol` to another list and confirms (or explains the failure) in a toast. */
export function addSymbolToList(listId: string, symbol: string): void {
  const state = useWatchlistStore.getState();
  const list = state.lists.find((entry) => entry.id === listId);
  const result = state.addSymbol(listId, symbol);
  if (result.ok) toast({ title: `${symbol} added to ${list?.name ?? 'the list'}`, tone: 'success' });
  else toast({ title: `Could not add ${symbol}`, description: result.error, tone: 'danger' });
}
