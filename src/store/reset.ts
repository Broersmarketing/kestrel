/**
 * "Erase everything" for the settings dialog.
 */
import { resetAlertsStore } from './alertsStore';
import { resetChartPrefsStore } from './chartPrefsStore';
import { resetChartStore } from './chartStore';
import { resetDrawingTemplatesStore } from './drawingTemplatesStore';
import { resetLayoutStore } from './layoutStore';
import { forgetKeptListings } from './market';
import { resetPictureStore } from './pictureStore';
import { clearPersistedData } from './storage';
import { resetToolsStore } from './toolsStore';
import { resetTradingStore } from './tradingStore';
import { resetUiStore } from './uiStore';
import { resetWatchlistStore } from './watchlistStore';

/**
 * Resets every store to its first-run defaults (seed watchlists, default chart with fresh default
 * indicators, no saved layouts, no pictures, a fresh paper-trading account, default interface preferences),
 * removes every `kestrel:*` key from storage and has the data layer forget the listings found
 * abroad that it kept in this browser. Open subscriptions (quotes, services, theme sync) keep
 * running and pick up the new state. Nothing is written back to storage until the next change, so
 * a reload right after this starts from a clean slate too.
 */
export function resetAllData(): void {
  resetWatchlistStore();
  resetChartStore();
  resetLayoutStore();
  resetTradingStore();
  resetUiStore();
  resetToolsStore();
  resetChartPrefsStore();
  resetAlertsStore();
  resetDrawingTemplatesStore();
  resetPictureStore();
  // Last: resetting the stores re-persists their defaults, which this then removes.
  clearPersistedData();
  // After the stores: while they still referred to a listing found abroad, it was kept for them.
  // Without this the data layer would write every kept listing back the next time it saves one.
  forgetKeptListings();
}
