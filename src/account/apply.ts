/**
 * Puts an account's preferences to work in this browser's workspace.
 *
 *  - The look (theme and direction colours) is applied whenever a profile arrives.
 *  - The starting chart and the "My markets" watchlist change what someone is working on, so they
 *    are applied only when asked: after the sign-up questions, when preferences are saved, and
 *    the first time an account is used in a browser.
 */
import { useChartStore, useUiStore, useWatchlistStore } from '../store';
import { getSymbol } from '../data';
import { MARKETS } from './preferences';
import type { MarketId, Preferences } from './preferences';

/** The watchlist built from the markets someone follows. */
export const MY_MARKETS_LIST = 'My markets';
/** Symbols taken from each market for that list. */
const PICKS_PER_MARKET = 5;

function known(symbol: string): boolean {
  try {
    return getSymbol(symbol) !== undefined;
  } catch {
    return false;
  }
}

/** The symbols of the "My markets" list for a choice of markets: each market's picks that exist, in market order. */
export function marketSymbols(markets: readonly MarketId[]): string[] {
  const out: string[] = [];
  for (const market of MARKETS) {
    if (!markets.includes(market.id)) continue;
    for (const symbol of market.picks.filter(known).slice(0, PICKS_PER_MARKET)) {
      if (!out.includes(symbol)) out.push(symbol);
    }
  }
  return out;
}

/** Theme and direction colours. */
export function applyLook(preferences: Preferences): void {
  const ui = useUiStore.getState();
  ui.setTheme(preferences.theme);
  ui.setPalette(preferences.palette);
}

/**
 * The starting chart. A symbol this browser does not know (a listing found abroad on another
 * device) is skipped: the chart keeps its symbol and takes the interval and chart type.
 */
export function applyChartDefaults(preferences: Preferences): void {
  const chart = useChartStore.getState();
  if (known(preferences.chart.symbol)) chart.setSymbol(preferences.chart.symbol);
  chart.setInterval(preferences.chart.interval);
  chart.setChartType(preferences.chart.chartType);
}

/**
 * Builds the "My markets" watchlist from the chosen markets and makes it the active list. An
 * existing list of that name is refilled. With no market chosen nothing happens: an existing list
 * is left as it is.
 */
export function applyMarkets(preferences: Preferences): void {
  const symbols = marketSymbols(preferences.markets);
  if (symbols.length === 0) return;
  const store = useWatchlistStore.getState();
  const existing = store.lists.find((list) => list.name.trim().toLowerCase() === MY_MARKETS_LIST.toLowerCase());
  let id: string;
  if (existing) {
    id = existing.id;
    if (existing.symbols.length === symbols.length && existing.symbols.every((symbol, index) => symbol === symbols[index])) {
      store.setActiveList(id);
      return;
    }
    for (const symbol of existing.symbols) store.removeSymbol(id, symbol);
  } else {
    const created = store.createList(MY_MARKETS_LIST);
    if (!created.ok) return; // the most lists a browser keeps: the choice stays in the profile
    id = created.id;
  }
  for (const symbol of symbols) useWatchlistStore.getState().addSymbol(id, symbol);
  useWatchlistStore.getState().setActiveList(id);
}

/** Everything: look, starting chart and the "My markets" list. */
export function applyPreferences(preferences: Preferences): void {
  applyLook(preferences);
  applyChartDefaults(preferences);
  applyMarkets(preferences);
}

/** This browser's current look and chart as preferences: what a new account starts from. */
export function currentPreferences(): Preferences {
  const ui = useUiStore.getState();
  const chart = useChartStore.getState();
  return {
    theme: ui.theme,
    palette: ui.palette,
    markets: [],
    chart: { symbol: chart.symbol, interval: chart.interval, chartType: chart.chartType },
  };
}
