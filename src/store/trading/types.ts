/**
 * Types for paper trading. Everything here is plain, serialisable data: the engine
 * (./engine.ts) is a set of pure functions over `TradingState`, and the trading store persists it.
 */
import type { Quote } from '../../types';

/** Direction of an order or fill. */
export type OrderSide = 'buy' | 'sell';

/** Supported order types. All orders are good-till-cancelled. */
export type OrderType = 'market' | 'limit' | 'stop';

/**
 * Lifecycle of an order:
 *  - 'working'   accepted and waiting for its fill condition (or for the session to open);
 *  - 'filled'    executed in full (there are no partial fills in paper trading);
 *  - 'cancelled' withdrawn by the user before it filled;
 *  - 'rejected'  refused for lack of buying power, at placement or when it was about to fill.
 */
export type OrderStatus = 'working' | 'filled' | 'cancelled' | 'rejected';

/** Every order side, in display order (for the ticket's buy / sell toggle and for validation). */
export const ORDER_SIDES: readonly OrderSide[] = ['buy', 'sell'];
/** Every order type, in display order. */
export const ORDER_TYPES: readonly OrderType[] = ['market', 'limit', 'stop'];
/** Every order status. */
export const ORDER_STATUSES: readonly OrderStatus[] = ['working', 'filled', 'cancelled', 'rejected'];

/** Display labels for order types. */
export const ORDER_TYPE_LABELS: Record<OrderType, string> = {
  market: 'Market',
  limit: 'Limit',
  stop: 'Stop',
};

/** What the order ticket submits. `qty` is always positive; `side` carries the direction. */
export interface OrderDraft {
  symbol: string;
  side: OrderSide;
  type: OrderType;
  qty: number;
  /** Required for 'limit' orders; ignored otherwise. */
  limitPrice?: number;
  /** Required for 'stop' orders; ignored otherwise. */
  stopPrice?: number;
}

/** An order as recorded by the engine. */
export interface Order {
  id: string;
  symbol: string;
  side: OrderSide;
  type: OrderType;
  /** Positive quantity, already rounded to the instrument's quantity precision. */
  qty: number;
  /** Present on limit orders; aligned to the instrument's tick. */
  limitPrice?: number;
  /** Present on stop orders; aligned to the instrument's tick. */
  stopPrice?: number;
  status: OrderStatus;
  /** Unix ms. */
  createdAt: number;
  /** Unix ms of the last status change. */
  updatedAt: number;
  /** Unix ms; present once filled. */
  filledAt?: number;
  /** Execution price; present once filled. */
  fillPrice?: number;
  /** User-presentable reason; present on rejected orders. */
  rejectReason?: string;
}

/** The net open position in one symbol. A symbol with no position has no entry. */
export interface Position {
  symbol: string;
  /** Signed: positive = long, negative = short. Never 0. */
  qty: number;
  /** Quantity-weighted average entry price of the open quantity. Unchanged by reductions. */
  avgPrice: number;
  /** Unix ms the position was opened (reset when a fill flips it through zero). */
  openedAt: number;
  /**
   * Cash actually paid (long, positive) or received (short, negative) for the open quantity,
   * exact to the cent. This is the ledger of record for profit and loss: it differs from
   * `qty * avgPrice` only by sub-cent rounding, and using it keeps the books balanced exactly
   * (cash = startingCash + realizedPnl - sum of position costs).
   */
  cost: number;
}

/** One execution. */
export interface Fill {
  id: string;
  orderId: string;
  symbol: string;
  side: OrderSide;
  qty: number;
  price: number;
  /** Unix ms. */
  time: number;
  /** Profit or loss booked by this fill; 0 when it only opened or increased a position. */
  realizedPnl: number;
}

/** Cash ledger of the paper account, in USD. */
export interface Account {
  /** Cash the account started with (100,000). */
  startingCash: number;
  /** Current cash. Rises above equity while short positions are open. */
  cash: number;
  /** Total realised profit and loss since the account was created or last reset. */
  realizedPnl: number;
}

/** Complete, serialisable state of the paper account. */
export interface TradingState {
  account: Account;
  /** Open positions keyed by symbol. */
  positions: Record<string, Position>;
  /** Every recorded order, oldest first (working orders and history together). */
  orders: Order[];
  /** Executions, oldest first. */
  fills: Fill[];
  /** Monotonic counter the engine derives order and fill ids from. */
  seq: number;
}

/** Latest quote per symbol. Symbols without a quote are simply absent. */
export type QuoteMap = Readonly<Record<string, Quote | undefined>>;

/** Form field a validation error belongs to; 'order' is for problems with the order as a whole. */
export type OrderField = 'symbol' | 'side' | 'type' | 'qty' | 'limitPrice' | 'stopPrice' | 'order';

/** A refused order draft. `message` is ready to display next to `field`. */
export interface OrderError {
  ok: false;
  field: OrderField;
  message: string;
}

/** A price the engine moved onto the instrument's tick grid instead of rejecting the order. */
export interface PriceAdjustment {
  field: 'limitPrice' | 'stopPrice';
  /** The price as entered. */
  from: number;
  /** The aligned price the order will use. */
  to: number;
}

/** A draft that passed validation, normalised (canonical symbol, rounded quantity and prices). */
export interface OrderValidation {
  ok: true;
  draft: OrderDraft;
  /** Prices that were rounded to the tick grid; empty when nothing changed. */
  adjustments: PriceAdjustment[];
}

/** What a validated draft would do to the account if it were placed right now. */
export interface OrderPreview extends OrderValidation {
  /**
   * Price used for the estimate: the price the order would execute at if it fills at once (the
   * quote side for market orders, marketable limits and triggered stops in an open session),
   * otherwise its limit / stop price (or the current quote side for a market order that waits).
   */
  estimatedPrice: number;
  /** qty * estimatedPrice, rounded to cents. */
  estimatedValue: number;
  /** Quantity that would open or add exposure (0 for an order that only reduces a position). */
  increasesExposureBy: number;
  /** Buying power available to this order (after any position it closes is released). */
  buyingPower: number;
}

/** Valuation of one position at a quote. */
export interface PositionPnl {
  /** Price used to value the position: bid for longs, ask for shorts, last price as fallback. */
  mark: number;
  /** Signed market value, qty * mark, rounded to cents. */
  marketValue: number;
  /** marketValue - cost, rounded to cents. */
  unrealizedPnl: number;
  /** Unrealised P&L as a percentage of the absolute cost (0 when the cost is 0). */
  unrealizedPct: number;
}

/**
 * Account-level figures at the given quotes. There is deliberately no day P&L: the account model
 * keeps no start-of-session equity snapshot, and instruments trade on different sessions, so a
 * single "day" figure would not be well defined.
 */
export interface AccountSummary {
  /** cash + sum of position market values. */
  equity: number;
  cash: number;
  /** max(0, equity - grossExposure). */
  buyingPower: number;
  /** Sum of |position market value|. */
  grossExposure: number;
  unrealizedPnl: number;
  realizedPnl: number;
  /** (equity - startingCash) / startingCash * 100. */
  returnPct: number;
}

/** A fill to apply to the ledger (see `applyFill`). */
export interface Execution {
  orderId: string;
  symbol: string;
  side: OrderSide;
  qty: number;
  price: number;
  time: number;
}

/** Outcome of `placeOrder`. */
export type PlaceOrderResult =
  | {
      ok: true;
      state: TradingState;
      /** The order as it stands after placement: 'working', or 'filled' if it executed at once. */
      order: Order;
      /** The fill produced at placement, if any (at most one). */
      fills: Fill[];
      adjustments: PriceAdjustment[];
    }
  | (OrderError & {
      /** Unchanged for validation errors; contains the rejected order for buying-power refusals. */
      state: TradingState;
      /** The recorded 'rejected' order, when the refusal was a buying-power rejection. */
      order?: Order;
    });

/** Outcome of `cancelOrder`. */
export type CancelOrderResult =
  | { ok: true; state: TradingState; order: Order }
  | { ok: false; state: TradingState; message: string };

/** Outcome of `processQuotes`. */
export interface ProcessQuotesResult {
  /** The SAME object as the input when nothing filled or was rejected. */
  state: TradingState;
  fills: Fill[];
  /** Orders rejected at fill time for lack of buying power. */
  rejected: Order[];
}
