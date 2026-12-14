/**
 * Price alerts: a level on a symbol that fires once when the latest real quote meets its
 * condition. Alerts are evaluated by `startAlertMonitoring` (src/store/alerts.ts) against the same
 * quotes the rest of the app shows, so an alert on a delayed symbol fires on delayed prices.
 *
 * Persisted under `kestrel:alerts`. A triggered alert stays listed (with the time and price it
 * fired at) until the user removes or re-arms it.
 */
import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import { uid } from '../lib/id';
import { findSymbol } from './market';
import type { MigrationSteps } from './migrate';
import { runMigrations } from './migrate';
import type { ActionResult } from './result';
import { fail, ok } from './result';
import { createSafeStorage, storageKey } from './storage';
import { asBoolean, isRecord, oneOf } from './validate';

/** When an alert fires, relative to its price level. */
export type AlertCondition = 'crossing' | 'crossing-up' | 'crossing-down' | 'above' | 'below';

/** Every condition, in the order the alert form offers them. */
export const ALERT_CONDITIONS: readonly AlertCondition[] = ['crossing', 'crossing-up', 'crossing-down', 'above', 'below'];

/** Labels for the alert form and list. */
export const ALERT_CONDITION_LABELS: Record<AlertCondition, string> = {
  crossing: 'Crossing',
  'crossing-up': 'Crossing up',
  'crossing-down': 'Crossing down',
  above: 'Greater than',
  below: 'Less than',
};

/** Most alerts kept at once (active and triggered together). */
export const MAX_ALERTS = 100;
/** Longest alert message, in characters. */
export const MAX_ALERT_MESSAGE = 140;

/** One price alert. */
export interface PriceAlert {
  id: string;
  symbol: string;
  condition: AlertCondition;
  price: number;
  /** Shown when the alert fires; empty for the default wording. */
  message: string;
  /** Also raise a desktop notification (when the browser allows it). */
  notify: boolean;
  /** Last price when the alert was created or re-armed: the "previous" price for its first check. */
  basePrice: number | null;
  createdAt: number;
  status: 'active' | 'triggered';
  triggeredAt: number | null;
  triggeredPrice: number | null;
}

/** Fields accepted by `addAlert`. */
export interface AlertDraft {
  symbol: string;
  condition: AlertCondition;
  price: number;
  message?: string;
  notify?: boolean;
  basePrice?: number | null;
}

interface AlertsData {
  alerts: PriceAlert[];
}

/** State and actions of `useAlertsStore`. */
export interface AlertsState extends AlertsData {
  /** Adds an active alert. Fails for an unknown symbol, a non-positive price or beyond MAX_ALERTS. */
  addAlert(draft: AlertDraft): ActionResult<{ id: string }>;
  removeAlert(id: string): void;
  /** Marks an active alert as triggered at `price`. */
  markTriggered(id: string, price: number, at: number): void;
  /** Makes a triggered alert active again, measured from `basePrice`. */
  rearmAlert(id: string, basePrice: number | null): void;
  /** Removes every triggered alert. */
  clearTriggered(): void;
}

/**
 * Whether a move from `previous` to `price` fires an alert with `condition` at `level`. With no
 * previous price only the level conditions ('above', 'below') can fire, so an alert never fires
 * on a cross it did not see.
 */
export function alertFires(condition: AlertCondition, level: number, previous: number | null, price: number): boolean {
  if (!Number.isFinite(price) || !Number.isFinite(level)) return false;
  if (condition === 'above') return price > level;
  if (condition === 'below') return price < level;
  if (previous === null || !Number.isFinite(previous)) return false;
  const up = previous < level && price >= level;
  const down = previous > level && price <= level;
  if (condition === 'crossing-up') return up;
  if (condition === 'crossing-down') return down;
  return up || down;
}

/** Short description of an alert, e.g. "AAPL crossing up 231.40". */
export function describeAlert(alert: Pick<PriceAlert, 'symbol' | 'condition'>, priceText: string): string {
  return `${alert.symbol} ${ALERT_CONDITION_LABELS[alert.condition].toLowerCase()} ${priceText}`;
}

const STORAGE_NAME = storageKey('alerts');
const VERSION = 1;
const MIGRATIONS: MigrationSteps = {};

function finiteOrNull(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) ? value : null;
}

function sanitizeAlert(raw: unknown): PriceAlert | null {
  if (!isRecord(raw)) return null;
  const symbol = findSymbol(raw.symbol)?.symbol;
  const price = finiteOrNull(raw.price);
  if (!symbol || price === null || price <= 0 || typeof raw.id !== 'string' || raw.id === '') return null;
  const status = oneOf(raw.status, ['active', 'triggered'] as const, 'active');
  return {
    id: raw.id,
    symbol,
    condition: oneOf(raw.condition, ALERT_CONDITIONS, 'crossing'),
    price,
    message: typeof raw.message === 'string' ? raw.message.slice(0, MAX_ALERT_MESSAGE) : '',
    notify: asBoolean(raw.notify, false),
    basePrice: finiteOrNull(raw.basePrice),
    createdAt: finiteOrNull(raw.createdAt) ?? 0,
    status,
    triggeredAt: status === 'triggered' ? finiteOrNull(raw.triggeredAt) : null,
    triggeredPrice: status === 'triggered' ? finiteOrNull(raw.triggeredPrice) : null,
  };
}

/** Repairs persisted alerts: invalid entries and repeated ids are dropped. */
export function sanitizeAlerts(raw: unknown): PriceAlert[] {
  const list = isRecord(raw) && Array.isArray(raw.alerts) ? raw.alerts : [];
  const out: PriceAlert[] = [];
  const seen = new Set<string>();
  for (const entry of list) {
    const alert = sanitizeAlert(entry);
    if (!alert || seen.has(alert.id)) continue;
    seen.add(alert.id);
    out.push(alert);
    if (out.length >= MAX_ALERTS) break;
  }
  return out;
}

/** Price alerts store. See `AlertsState`. */
export const useAlertsStore = create<AlertsState>()(
  persist(
    (set, get) => ({
      alerts: [],

      addAlert(draft) {
        const symbol = findSymbol(draft.symbol)?.symbol;
        if (!symbol) return fail(`${draft.symbol} is not in the symbol list.`);
        if (!Number.isFinite(draft.price) || draft.price <= 0) return fail('Enter a price above zero.');
        if (get().alerts.length >= MAX_ALERTS) return fail(`You can keep up to ${MAX_ALERTS} alerts. Remove some to add more.`);
        const alert: PriceAlert = {
          id: uid('alert-'),
          symbol,
          condition: ALERT_CONDITIONS.includes(draft.condition) ? draft.condition : 'crossing',
          price: draft.price,
          message: (draft.message ?? '').trim().slice(0, MAX_ALERT_MESSAGE),
          notify: Boolean(draft.notify),
          basePrice: finiteOrNull(draft.basePrice),
          createdAt: Date.now(),
          status: 'active',
          triggeredAt: null,
          triggeredPrice: null,
        };
        set({ alerts: [alert, ...get().alerts] });
        return ok({ id: alert.id });
      },
      removeAlert(id) {
        const next = get().alerts.filter((alert) => alert.id !== id);
        if (next.length !== get().alerts.length) set({ alerts: next });
      },
      markTriggered(id, price, at) {
        set({
          alerts: get().alerts.map((alert) =>
            alert.id === id && alert.status === 'active' ? { ...alert, status: 'triggered', triggeredAt: at, triggeredPrice: price } : alert,
          ),
        });
      },
      rearmAlert(id, basePrice) {
        set({
          alerts: get().alerts.map((alert) =>
            alert.id === id ? { ...alert, status: 'active', basePrice: finiteOrNull(basePrice), triggeredAt: null, triggeredPrice: null } : alert,
          ),
        });
      },
      clearTriggered() {
        const next = get().alerts.filter((alert) => alert.status !== 'triggered');
        if (next.length !== get().alerts.length) set({ alerts: next });
      },
    }),
    {
      name: STORAGE_NAME,
      version: VERSION,
      storage: createSafeStorage<AlertsData>(),
      partialize: (state): AlertsData => ({ alerts: state.alerts }),
      migrate: (persisted, version) => runMigrations(persisted, version, VERSION, MIGRATIONS) as AlertsData,
      merge: (persisted, current) => ({ ...current, alerts: sanitizeAlerts(persisted) }),
    },
  ),
);

/** Number of alerts still waiting to fire. */
export function selectActiveAlertCount(state: AlertsState): number {
  let count = 0;
  for (const alert of state.alerts) if (alert.status === 'active') count += 1;
  return count;
}

/** Back to no alerts. */
export function resetAlertsStore(): void {
  useAlertsStore.setState({ alerts: [] });
}
