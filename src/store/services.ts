/**
 * Background services that run for the lifetime of the app: keeping the document's theme in sync
 * with preferences, matching working orders against the latest quotes, and telling the data layer
 * which symbols saved state refers to.
 */
import type { Quote } from '../types';
import { startAlertMonitoring } from './alerts';
import { startKeepingSymbols } from './keptSymbols';
import { dropUnusedPictures } from './pictures';
import { getLatestQuote, subscribeQuotes } from './quotes';
import { applyTheme } from './theme';
import { selectTradedSymbols, useTradingStore } from './tradingStore';

/**
 * Starts the order-matching loop and returns a function that stops it.
 *
 * The loop subscribes to quotes for every symbol with a working order or an open position (the
 * subscription follows the account as orders and positions come and go) and asks the trading
 * store to evaluate working orders:
 *  - whenever one of those quotes changes (at most once a second, and not while the tab is
 *    hidden, because the quote ticker pauses then and catches up when the tab is shown again);
 *  - once at start-up, so orders restored from storage are evaluated without waiting for a
 *    price change.
 * It deliberately does NOT re-evaluate when an order is placed: the trading store has already
 * matched the new order against a fresh quote, and the quote this loop holds can be up to a
 * second older than the order. Matching against it could fill the order at a price (or in a
 * session) that had already passed when the order was placed.
 * Fills and rejections are emitted by the trading store (`onFill` / `onOrderEvent`).
 */
export function startOrderMatching(): () => void {
  let subscribedKey = '';
  let unsubscribeQuotes: (() => void) | null = null;
  let matching = false;
  let stopped = false;

  const match = (): void => {
    // Committing fills notifies store subscribers; the guard keeps a listener from re-entering.
    if (stopped || matching) return;
    matching = true;
    try {
      const state = useTradingStore.getState();
      const quotes: Record<string, Quote> = {};
      for (const symbol of selectTradedSymbols(state)) {
        const quote = getLatestQuote(symbol);
        if (quote) quotes[symbol] = quote;
      }
      state.processQuotes(quotes, Date.now());
    } finally {
      matching = false;
    }
  };

  const sync = (): void => {
    if (stopped) return;
    const symbols = selectTradedSymbols(useTradingStore.getState());
    const key = symbols.join('|');
    if (key === subscribedKey) return;
    subscribedKey = key;
    const previous = unsubscribeQuotes;
    // Subscribe to the new set before releasing the old one so shared symbols stay referenced.
    unsubscribeQuotes = symbols.length > 0 ? subscribeQuotes(symbols, match) : null;
    previous?.();
  };

  const unsubscribeStore = useTradingStore.subscribe(sync);
  sync();
  match();

  return () => {
    if (stopped) return;
    stopped = true;
    unsubscribeStore();
    unsubscribeQuotes?.();
    unsubscribeQuotes = null;
  };
}

let running: (() => void) | null = null;

/**
 * Starts every background service: theme application (`applyTheme`), order matching
 * (`startOrderMatching`), price alerts (`startAlertMonitoring`) and keeping the symbols found
 * abroad that saved state refers to (`startKeepingSymbols`). Also forgets the pictures that no
 * drawing shows any more, so that removed pictures stop taking up storage. Call once at start-up.
 *
 * Idempotent: while the services are running, further calls start nothing and return the same
 * stop function. Calling that function stops everything; afterwards `startServices` can start
 * them again (which makes it safe inside a React StrictMode effect).
 */
export function startServices(): () => void {
  if (running) return running;
  const stopTheme = applyTheme();
  const stopMatching = startOrderMatching();
  const stopAlerts = startAlertMonitoring();
  const stopKeeping = startKeepingSymbols();
  dropUnusedPictures();
  const stop = (): void => {
    if (running !== stop) return;
    running = null;
    stopKeeping();
    stopAlerts();
    stopMatching();
    stopTheme();
  };
  running = stop;
  return stop;
}
