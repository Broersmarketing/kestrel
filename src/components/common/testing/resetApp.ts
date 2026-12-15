/**
 * Test helper: puts every store, the toast queue and storage back to first-run state. Never
 * imported by application code.
 */
import { resetAccountStore } from '../../../account/accountStore';
import { resetChartStore, resetLayoutStore, resetToolsStore, resetTradingStore, resetUiStore, resetWatchlistStore } from '../../../store';
import { dismissToast } from '../../../ui';
import { resetShellStore } from '../shellStore';

/** Resets all application state between tests. */
export function resetApp(): void {
  dismissToast();
  resetShellStore();
  resetUiStore();
  resetToolsStore();
  resetLayoutStore();
  resetChartStore();
  resetTradingStore();
  resetWatchlistStore();
  localStorage.clear();
  resetAccountStore();
}
