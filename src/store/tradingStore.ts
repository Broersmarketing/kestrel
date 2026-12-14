/**
 * The paper-trading account as a store. All rules live in the pure engine (./trading/engine.ts);
 * this file supplies what the engine needs from the outside world (instrument metadata, delayed
 * quotes, the clock), commits the resulting state, and emits fill / order events for toasts.
 *
 * Persisted under `kestrel:trading`.
 */
import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import type { Quote } from '../types';
import { createEmitter } from './emitter';
import { findSymbol, quoteOrNull, resolveStoredSymbol } from './market';
import type { MigrationSteps } from './migrate';
import { runMigrations } from './migrate';
import type { ActionResult } from './result';
import { fail, ok } from './result';
import { createSafeStorage, storageKey } from './storage';
import * as engine from './trading/engine';
import { sanitizeTradingState } from './trading/sanitize';
import type {
  Fill,
  Order,
  OrderDraft,
  OrderError,
  OrderPreview,
  OrderSide,
  Position,
  PriceAdjustment,
  QuoteMap,
  TradingState,
} from './trading/types';
import { isRecord } from './validate';

const STORAGE_NAME = storageKey('trading');
const VERSION = 1;
/** Shape changes between persisted versions, keyed by the version they upgrade from. None yet. */
const MIGRATIONS: MigrationSteps = {};

/** Something that happened to an order, for user feedback. */
export interface OrderEvent {
  /**
   * - 'placed'    the order was accepted and is waiting (not emitted for orders that fill at once);
   * - 'cancelled' the user cancelled it;
   * - 'rejected'  it was refused for lack of buying power, at placement or at fill.
   */
  kind: 'placed' | 'cancelled' | 'rejected';
  order: Order;
}

/** Outcome of the store's `placeOrder` / `closePosition`. */
export type PlaceOrderOutcome =
  | {
      ok: true;
      /** 'working', or 'filled' when it executed immediately. */
      order: Order;
      /** The immediate fill, if any. */
      fills: Fill[];
      /** Prices that were rounded to the instrument's tick; tell the user when not empty. */
      adjustments: PriceAdjustment[];
    }
  | (OrderError & {
      /** The recorded 'rejected' order when the refusal was a buying-power rejection. */
      order?: Order;
    });

/** State and actions of `useTradingStore`. */
export interface TradingStoreState extends TradingState {
  /**
   * Validates and places an order at the current quote. Validation problems are
   * returned as `{ ok: false, field, message }` and record nothing; a buying-power refusal is
   * also returned that way but records a 'rejected' order. Emits `onFill` / `onOrderEvent`.
   */
  placeOrder(draft: OrderDraft): PlaceOrderOutcome;
  /** Runs every check `placeOrder` would, without placing anything. For live ticket validation. */
  previewOrder(draft: OrderDraft): OrderPreview | OrderError;
  /** Cancels a working order. Fails when it is unknown or no longer working. */
  cancelOrder(orderId: string): ActionResult;
  /** Cancels every working order (only those for `symbol` when given). Returns how many were cancelled. */
  cancelAllOrders(symbol?: string): number;
  /**
   * Places a market order for the opposite of the whole position in `symbol`. It fills at once
   * when the session is open and otherwise waits as a working order. Fails (field 'symbol') when
   * there is no position, and (field 'order') when working market orders on the closing side
   * already cover the whole position: a second closing order queued while the session is closed
   * would otherwise fill right after the first and open the opposite position.
   */
  closePosition(symbol: string): PlaceOrderOutcome;
  /**
   * Starts over: fresh cash, no positions, orders or fills. The id counter (`seq`) keeps
   * counting, so order and fill ids issued after a reset never repeat ids issued before it
   * (a toast or list row keyed by an old id cannot collide with a new one).
   */
  resetAccount(): void;
  /**
   * Evaluates working orders against `quotes` (the matching service calls this on every quote
   * change). Commits and emits events only when something filled or was rejected.
   */
  processQuotes(quotes: QuoteMap, now?: number): { fills: Fill[]; rejected: Order[] };
}

const fillEvents = createEmitter<Fill>();
const orderEvents = createEmitter<OrderEvent>();

/** Subscribes to executions (immediate fills and fills of working orders). Returns an unsubscribe function. */
export function onFill(listener: (fill: Fill) => void): () => void {
  return fillEvents.subscribe(listener);
}

/** Subscribes to order events: accepted-and-waiting, cancelled, rejected. Returns an unsubscribe function. */
export function onOrderEvent(listener: (event: OrderEvent) => void): () => void {
  return orderEvents.subscribe(listener);
}

/** The engine's view of the store (without the actions). */
export function toTradingState(state: TradingState): TradingState {
  return { account: state.account, positions: state.positions, orders: state.orders, fills: state.fills, seq: state.seq };
}

/** Resolves a stored symbol; unknown and non-tradable instruments are rejected (null). */
function resolveTradable(raw: unknown): string | null {
  const symbol = resolveStoredSymbol(raw);
  if (symbol === null) return null;
  const info = findSymbol(symbol);
  return info && !info.tradable ? null : symbol;
}

/** Decimals allowed in a quantity of `symbol`; undefined when the instrument cannot be looked up. */
function qtyPrecisionOf(symbol: string): number | undefined {
  return findSymbol(symbol)?.qtyPrecision;
}

function quotesFor(symbols: Iterable<string>, now: number): Record<string, Quote> {
  const quotes: Record<string, Quote> = {};
  for (const symbol of symbols) {
    const quote = quoteOrNull(symbol, now);
    if (quote) quotes[symbol] = quote;
  }
  return quotes;
}

function memoize<I, O>(compute: (input: I) => O): (input: I) => O {
  let lastInput: I | undefined;
  let lastOutput: O | undefined;
  let primed = false;
  return (input) => {
    if (!primed || input !== lastInput) {
      lastOutput = compute(input);
      lastInput = input;
      primed = true;
    }
    return lastOutput as O;
  };
}

const workingOf = memoize((orders: Order[]) => orders.filter((order) => order.status === 'working'));
const historyOf = memoize((orders: Order[]) =>
  orders
    .filter((order) => order.status !== 'working')
    .reverse()
    // Stable sort: orders that left the working state at the same moment stay newest-created first.
    .sort((a, b) => b.updatedAt - a.updatedAt),
);
const positionsOf = memoize((positions: Record<string, Position>) =>
  Object.values(positions).sort((a, b) => a.symbol.localeCompare(b.symbol)),
);
const recentFillsOf = memoize((fills: Fill[]) => fills.slice().reverse());

/** Working orders, oldest first. Memoised: stable reference until `orders` changes. */
export function selectWorkingOrders(state: Pick<TradingState, 'orders'>): Order[] {
  return workingOf(state.orders);
}

/**
 * Filled, cancelled and rejected orders, most recently finished first: ordered by `updatedAt`
 * (the moment the order filled, was cancelled or was rejected), so a limit order that rested for
 * a day and fills now is at the top, not buried at its placement time. Orders that finished at
 * the same moment are listed newest-created first. Memoised.
 */
export function selectOrderHistory(state: Pick<TradingState, 'orders'>): Order[] {
  return historyOf(state.orders);
}

/** Open positions sorted by symbol. Memoised: stable reference until `positions` changes. */
export function selectPositions(state: Pick<TradingState, 'positions'>): Position[] {
  return positionsOf(state.positions);
}

/** Fills, newest first. Memoised. */
export function selectFills(state: Pick<TradingState, 'fills'>): Fill[] {
  return recentFillsOf(state.fills);
}

let lastTraded: { orders: Order[]; positions: Record<string, Position>; symbols: string[] } | null = null;

/**
 * Symbols that need quotes for order matching: every symbol with a working order or an open
 * position, sorted, without repeats. Memoised on `orders` and `positions`.
 */
export function selectTradedSymbols(state: Pick<TradingState, 'orders' | 'positions'>): string[] {
  if (lastTraded && lastTraded.orders === state.orders && lastTraded.positions === state.positions) {
    return lastTraded.symbols;
  }
  const symbols = new Set(Object.keys(state.positions));
  for (const order of state.orders) {
    if (order.status === 'working') symbols.add(order.symbol);
  }
  const sorted = Array.from(symbols).sort();
  const previous = lastTraded?.symbols;
  const same = previous !== undefined && previous.length === sorted.length && previous.every((symbol, i) => symbol === sorted[i]);
  lastTraded = { orders: state.orders, positions: state.positions, symbols: same ? previous : sorted };
  return lastTraded.symbols;
}

/** Trading store hook. See `TradingStoreState` for fields and actions. */
export const useTradingStore = create<TradingStoreState>()(
  persist(
    (set, get) => {
      const commit = (next: TradingState): void => {
        set(toTradingState(next));
      };

      const place = (draft: OrderDraft): PlaceOrderOutcome => {
        if (!isRecord(draft)) return { ok: false, field: 'order', message: 'The order is incomplete.' };
        const now = Date.now();
        const state = toTradingState(get());
        const symbol = findSymbol(draft.symbol);
        const symbols = new Set(Object.keys(state.positions));
        if (symbol) symbols.add(symbol.symbol);
        const result = engine.placeOrder(state, draft, { symbol, quotes: quotesFor(symbols, now), now });
        if (result.state !== state) commit(result.state);
        if (!result.ok) {
          if (result.order) orderEvents.emit({ kind: 'rejected', order: result.order });
          const error: PlaceOrderOutcome = { ok: false, field: result.field, message: result.message };
          if (result.order) error.order = result.order;
          return error;
        }
        for (const fill of result.fills) fillEvents.emit(fill);
        if (result.order.status === 'working') orderEvents.emit({ kind: 'placed', order: result.order });
        return { ok: true, order: result.order, fills: result.fills, adjustments: result.adjustments };
      };

      return {
        ...engine.createInitialState(),

        placeOrder: place,

        previewOrder(draft) {
          if (!isRecord(draft)) return { ok: false, field: 'order', message: 'The order is incomplete.' };
          const state = toTradingState(get());
          const symbol = findSymbol(draft.symbol);
          const symbols = new Set(Object.keys(state.positions));
          if (symbol) symbols.add(symbol.symbol);
          return engine.previewOrder(state, draft, { symbol, quotes: quotesFor(symbols, Date.now()) });
        },

        cancelOrder(orderId) {
          const result = engine.cancelOrder(toTradingState(get()), orderId, Date.now());
          if (!result.ok) return fail(result.message);
          commit(result.state);
          orderEvents.emit({ kind: 'cancelled', order: result.order });
          return ok();
        },

        cancelAllOrders(symbol) {
          const canonical = symbol === undefined ? undefined : (findSymbol(symbol)?.symbol ?? symbol);
          const result = engine.cancelAllOrders(toTradingState(get()), Date.now(), canonical);
          if (result.cancelled.length === 0) return 0;
          commit(result.state);
          for (const order of result.cancelled) orderEvents.emit({ kind: 'cancelled', order });
          return result.cancelled.length;
        },

        closePosition(symbol) {
          const canonical = findSymbol(symbol)?.symbol ?? symbol;
          const { positions, orders } = get();
          const position =
            typeof canonical === 'string' && Object.hasOwn(positions, canonical) ? positions[canonical] : undefined;
          if (!position) {
            return { ok: false, field: 'symbol', message: `There is no open position in ${String(canonical)}.` };
          }
          const side: OrderSide = position.qty > 0 ? 'sell' : 'buy';
          const qty = Math.abs(position.qty);
          // Market orders only wait while the session is closed. If the ones already queued on the
          // closing side cover the position, another would fill right behind them and flip it.
          let queued = 0;
          for (const order of orders) {
            if (order.status === 'working' && order.type === 'market' && order.symbol === position.symbol && order.side === side) {
              queued = engine.roundQty(queued + order.qty);
            }
          }
          if (queued >= qty) {
            return {
              ok: false,
              field: 'order',
              message: `A closing order for ${position.symbol} is already waiting to fill.`,
            };
          }
          return place({ symbol: position.symbol, side, type: 'market', qty });
        },

        resetAccount() {
          commit({ ...engine.createInitialState(), seq: get().seq });
        },

        processQuotes(quotes, now = Date.now()) {
          const state = toTradingState(get());
          const hasWorking = state.orders.some((order) => order.status === 'working');
          if (!hasWorking) return { fills: [], rejected: [] };
          const result = engine.processQuotes(state, quotes, now);
          if (result.state !== state) commit(result.state);
          for (const fill of result.fills) fillEvents.emit(fill);
          for (const order of result.rejected) orderEvents.emit({ kind: 'rejected', order });
          return { fills: result.fills, rejected: result.rejected };
        },
      };
    },
    {
      name: STORAGE_NAME,
      version: VERSION,
      storage: createSafeStorage<TradingState>(),
      partialize: (state): TradingState => toTradingState(state),
      migrate: (persisted, version) => runMigrations(persisted, version, VERSION, MIGRATIONS) as TradingState,
      merge: (persisted, current) =>
        persisted === undefined || persisted === null
          ? current
          : { ...current, ...sanitizeTradingState(persisted, resolveTradable, qtyPrecisionOf) },
    },
  ),
);

/** Resets the account to a fresh one without emitting events. Used by `resetAllData` and by tests. */
export function resetTradingStore(): void {
  useTradingStore.setState(engine.createInitialState());
}
