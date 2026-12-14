/**
 * Test helper: puts every store, the toast queue and storage back to first-run state. Never
 * imported by application code.
 */
import { resetChartStore, resetLayoutStore, resetTradingStore, resetUiStore, resetWatchlistStore } from '../../../store';
import { dismissToast } from '../../../ui';
import { resetShellStore } from '../shellStore';

/** Resets all application state between tests. */
export function resetApp(): void {
  dismissToast();
  resetShellStore();
  resetUiStore();
  resetLayoutStore();
  resetChartStore();
  resetTradingStore();
  resetWatchlistStore();
  localStorage.clear();
}
