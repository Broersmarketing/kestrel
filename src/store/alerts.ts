/**
 * The alert monitor: watches the latest quotes of every symbol with an active price alert and
 * fires each alert once when its condition is met.
 */
import type { PriceAlert } from './alertsStore';
import { alertFires, useAlertsStore } from './alertsStore';
import { getLatestQuote, subscribeQuotes } from './quotes';

/** Called once for every alert that fires, after it has been marked as triggered. */
export type AlertListener = (alert: PriceAlert, price: number) => void;

const listeners = new Set<AlertListener>();

/** Subscribes to fired alerts. Returns an unsubscribe function. */
export function onAlertTriggered(listener: AlertListener): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

function activeSymbols(alerts: readonly PriceAlert[]): string[] {
  const symbols = new Set<string>();
  for (const alert of alerts) if (alert.status === 'active') symbols.add(alert.symbol);
  return Array.from(symbols).sort();
}

/**
 * Starts the alert monitor and returns a function that stops it.
 *
 * It subscribes to quotes for the symbols of the active alerts (following the store as alerts are
 * added and removed) and checks every active alert whenever one of those quotes changes, and once
 * at start-up. Crossing conditions compare the new price with the one seen before it; for the
 * first check after creating or re-arming an alert, that is the price it was created at.
 */
export function startAlertMonitoring(): () => void {
  let subscribedKey = '';
  let unsubscribeQuotes: (() => void) | null = null;
  let checking = false;
  let stopped = false;
  /** Last price seen per alert id. */
  const previous = new Map<string, number>();

  const check = (): void => {
    if (stopped || checking) return;
    checking = true;
    try {
      const now = Date.now();
      const fired: { alert: PriceAlert; price: number }[] = [];
      for (const alert of useAlertsStore.getState().alerts) {
        if (alert.status !== 'active') {
          previous.delete(alert.id);
          continue;
        }
        const quote = getLatestQuote(alert.symbol);
        if (!quote || !Number.isFinite(quote.price)) continue;
        const before = previous.get(alert.id) ?? alert.basePrice;
        previous.set(alert.id, quote.price);
        if (alertFires(alert.condition, alert.price, before, quote.price)) fired.push({ alert, price: quote.price });
      }
      for (const { alert, price } of fired) {
        useAlertsStore.getState().markTriggered(alert.id, price, now);
        previous.delete(alert.id);
        for (const listener of listeners) {
          try {
            listener(alert, price);
          } catch (error) {
            console.error(error);
          }
        }
      }
    } finally {
      checking = false;
    }
  };

  const sync = (): void => {
    if (stopped) return;
    const symbols = activeSymbols(useAlertsStore.getState().alerts);
    const key = symbols.join('|');
    if (key === subscribedKey) return;
    subscribedKey = key;
    const old = unsubscribeQuotes;
    unsubscribeQuotes = symbols.length > 0 ? subscribeQuotes(symbols, check) : null;
    old?.();
  };

  const unsubscribeStore = useAlertsStore.subscribe((state, prior) => {
    if (state.alerts === prior.alerts) return;
    // Forget what was seen for alerts that are gone or were re-armed.
    const priorById = new Map(prior.alerts.map((alert) => [alert.id, alert]));
    for (const alert of state.alerts) {
      const before = priorById.get(alert.id);
      if (before && before.status === 'triggered' && alert.status === 'active') previous.delete(alert.id);
    }
    for (const id of Array.from(previous.keys())) {
      if (!state.alerts.some((alert) => alert.id === id)) previous.delete(id);
    }
    sync();
  });
  sync();
  check();

  return () => {
    if (stopped) return;
    stopped = true;
    unsubscribeStore();
    unsubscribeQuotes?.();
    unsubscribeQuotes = null;
  };
}
