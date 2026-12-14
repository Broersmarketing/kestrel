/**
 * The paper-trading engine: pure functions over `TradingState`.
 *
 * Nothing in this file reads the clock, a store, storage or the data layer. Quotes, instrument
 * metadata and the current time are always passed in, and every function returns new state
 * instead of mutating its input, so the whole engine is deterministic and unit-testable.
 *
 * RULES OF PAPER TRADING (the user-facing wording lives in ./rules.ts as TRADING_RULES)
 *  - The engine works with bid and ask. The current data source has no order book, so both equal
 *    the last price and the user-facing wording simply says "the price".
 *  - Currency: every amount is in the instrument's quote currency and is treated 1:1 as the
 *    account currency, USD. This is a deliberate simplification; no FX conversion is applied.
 *  - No fees, commissions, borrow costs or interest.
 *  - Market orders: a buy fills at the ask, a sell at the bid.
 *  - Limit orders: a buy fills when ask <= limitPrice, at min(limitPrice, ask); a sell fills when
 *    bid >= limitPrice, at max(limitPrice, bid). A marketable limit therefore fills at the quote.
 *  - Stop orders: a buy triggers when ask >= stopPrice and fills at the ask; a sell triggers when
 *    bid <= stopPrice and fills at the bid (the fill can be worse than the stop price).
 *  - Sessions: orders fill only while `quote.marketOpen` is true. Orders placed while the session
 *    is closed stay working and are evaluated when it opens.
 *  - Orders are good-till-cancelled and fill in full; there are no partial fills.
 *  - Positions are netted per symbol. A buy against a short reduces it; an order that crosses
 *    zero closes the old position and opens the remainder at the fill price.
 *  - avgPrice is the quantity-weighted average of the open quantity and does not change when a
 *    position is reduced. Realised P&L is booked on reductions only.
 *  - Cash changes by -qty * price for buys and +qty * price for sells.
 *  - Marks: longs are valued at the bid, shorts at the ask, falling back to the last price when
 *    that side of the quote is unusable. A position with no quote at all is carried at cost.
 *  - equity = cash + sum(qty * mark); grossExposure = sum(|qty| * mark);
 *    buyingPower = max(0, equity - grossExposure). There is no leverage.
 *  - Buying power: an order is rejected when the part of it that INCREASES exposure costs more
 *    than buying power. The check runs at placement (at the estimated price) and again at fill
 *    (at the fill price). Orders that only reduce or close a position are always allowed. For an
 *    order that crosses zero, the exposure released by the closing part counts as available.
 *    Working orders do not reserve buying power; the check at fill is what protects the account.
 *  - Estimated price at placement: the fill price when the order executes at once (a market
 *    order, a marketable limit or an already-triggered stop in an open session); otherwise the
 *    order's own limit / stop price, or the current quote for a market order that has to wait
 *    for the session to open.
 *  - Working-order limit: at most MAX_WORKING_ORDERS orders can be WAITING at once. The limit
 *    only refuses orders that would have to wait; an order that executes at once is accepted even
 *    when the limit is reached, so a position can always be closed at market.
 *
 * FLOAT HYGIENE
 *  - Money (cash, realised P&L, position cost, market values) is rounded to cents after every
 *    operation, so values such as 0.30000000000000004 never appear.
 *  - Quantities are validated against the instrument's qtyPrecision at placement and position
 *    sizes are re-rounded after every fill, so a closed position is exactly 0 and is removed
 *    rather than lingering as a 1e-12 residue.
 *  - The ledger is exact: cash === startingCash + realizedPnl - sum(position.cost) at all times,
 *    hence equity === startingCash + realizedPnl + unrealizedPnl to the cent.
 */
import type { Quote, SymbolInfo } from '../../types';
import { formatMoney, formatQty } from '../../lib/format';
import { MAX_FILL_HISTORY, MAX_ORDER_HISTORY, MAX_ORDER_QTY, MAX_WORKING_ORDERS, STARTING_CASH } from './rules';
import type {
  AccountSummary,
  CancelOrderResult,
  Execution,
  Fill,
  Order,
  OrderDraft,
  OrderError,
  OrderField,
  OrderPreview,
  OrderSide,
  OrderValidation,
  PlaceOrderResult,
  Position,
  PositionPnl,
  PriceAdjustment,
  ProcessQuotesResult,
  QuoteMap,
  TradingState,
} from './types';
import { ORDER_SIDES, ORDER_TYPES } from './types';

/** Decimals kept on quantities. Finer than any instrument's qtyPrecision, so it only removes float noise. */
const QTY_DECIMALS = 8;
/** Decimals kept on average prices (weighted averages are not tick-aligned). */
const AVG_PRICE_DECIMALS = 8;
/** Half a cent: the tolerance when comparing a required amount with buying power. */
const MONEY_EPSILON = 0.005;

/* ---------- Rounding ---------- */

/**
 * `Math.round` for a scaled value, except that a fraction within a few ulps BELOW one half counts
 * as the half it stands for and rounds up. A decimal half rarely has an exact binary form:
 * 1.005 * 100 is 100.49999999999999, which a plain `Math.round` would round down. The tolerance
 * is four ulps of the scaled value, far below anything a real price or amount could differ by,
 * and it is switched off for magnitudes (above about 1e12) where it would no longer be tiny.
 */
function roundHalfUp(scaled: number): number {
  const floor = Math.floor(scaled);
  const shortOfHalf = 0.5 - (scaled - floor);
  const tolerance = Math.abs(scaled) * 4 * Number.EPSILON;
  if (shortOfHalf > 0 && shortOfHalf <= tolerance && tolerance < 1e-3) return floor + 1;
  return Math.round(scaled);
}

/**
 * Rounds half away from zero to `decimals` places and never returns -0. Decimal halves round
 * away from zero even when their binary form falls just short of the half (1.005 -> 1.01,
 * 2.675 -> 2.68). Non-finite input is returned unchanged; `decimals` is clamped to 0..12.
 */
export function roundTo(value: number, decimals: number): number {
  if (!Number.isFinite(value)) return value;
  const places = Math.min(12, Math.max(0, Math.round(decimals)));
  const factor = 10 ** places;
  const rounded = (Math.sign(value) * roundHalfUp(Math.abs(value) * factor)) / factor;
  return rounded + 0;
}

/** Rounds a money amount to cents. */
export function roundMoney(value: number): number {
  return roundTo(value, 2);
}

/** Removes float noise from a quantity (rounds to 8 decimals, finer than any qtyPrecision). */
export function roundQty(value: number): number {
  return roundTo(value, QTY_DECIMALS);
}

/**
 * Moves `price` onto the instrument's tick grid (nearest tick, half up, also for halves whose
 * binary form falls just short: 1.005 on a 0.01 grid gives 1.01). An unusable `minTick` falls
 * back to 10^-pricePrecision. The result carries no float noise (0.1 * 3 gives 0.3).
 */
export function alignToTick(price: number, symbol: Pick<SymbolInfo, 'minTick' | 'pricePrecision'>): number {
  const precision = Number.isFinite(symbol.pricePrecision) ? Math.min(10, Math.max(0, symbol.pricePrecision)) : 2;
  const tick = Number.isFinite(symbol.minTick) && symbol.minTick > 0 ? symbol.minTick : 10 ** -precision;
  return roundTo(roundHalfUp(price / tick) * tick, 10);
}

function isPositive(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value) && value > 0;
}

/* ---------- State ---------- */

/** A fresh account: `startingCash` in cash (default 100,000), no positions, orders or fills. */
export function createInitialState(startingCash: number = STARTING_CASH): TradingState {
  const cash = isPositive(startingCash) ? roundMoney(startingCash) : STARTING_CASH;
  return { account: { startingCash: cash, cash, realizedPnl: 0 }, positions: {}, orders: [], fills: [], seq: 0 };
}

/** Working orders, oldest first. */
export function workingOrders(state: Pick<TradingState, 'orders'>): Order[] {
  return state.orders.filter((order) => order.status === 'working');
}

/**
 * Enforces the history caps: keeps the newest MAX_FILL_HISTORY fills and at most
 * MAX_ORDER_HISTORY orders, dropping the oldest NON-working orders first (working orders are
 * never dropped). Returns the same object when nothing needs trimming.
 */
export function trimHistory(state: TradingState): TradingState {
  let { orders, fills } = state;
  if (fills.length > MAX_FILL_HISTORY) fills = fills.slice(fills.length - MAX_FILL_HISTORY);
  if (orders.length > MAX_ORDER_HISTORY) {
    let excess = orders.length - MAX_ORDER_HISTORY;
    orders = orders.filter((order) => {
      if (excess > 0 && order.status !== 'working') {
        excess -= 1;
        return false;
      }
      return true;
    });
  }
  if (orders === state.orders && fills === state.fills) return state;
  return { ...state, orders, fills };
}

function replaceOrder(orders: readonly Order[], next: Order): Order[] {
  return orders.map((order) => (order.id === next.id ? next : order));
}

/* ---------- Quotes and valuation ---------- */

/** The price a `side` order would trade at: ask for buys, bid for sells, last price as fallback. */
function sidePrice(side: OrderSide, quote: Quote): number | null {
  const preferred = side === 'buy' ? quote.ask : quote.bid;
  if (isPositive(preferred)) return preferred;
  return isPositive(quote.price) ? quote.price : null;
}

/**
 * The price a working order fills at against `quote`, or null if it does not fill now. Returns
 * null whenever the session is closed or the quote has no usable price. See the file header for
 * the trigger rules per order type.
 */
export function matchPrice(
  order: Pick<Order, 'side' | 'type' | 'limitPrice' | 'stopPrice'>,
  quote: Quote,
): number | null {
  if (!quote.marketOpen) return null;
  const price = sidePrice(order.side, quote);
  if (price === null) return null;
  if (order.type === 'market') return price;
  if (order.type === 'limit') {
    const limit = order.limitPrice;
    if (!isPositive(limit)) return null;
    if (order.side === 'buy') return price <= limit ? Math.min(limit, price) : null;
    return price >= limit ? Math.max(limit, price) : null;
  }
  const stop = order.stopPrice;
  if (!isPositive(stop)) return null;
  if (order.side === 'buy') return price >= stop ? price : null;
  return price <= stop ? price : null;
}

/**
 * Values a position. Longs are marked at the bid and shorts at the ask (the price it would cost
 * to close), falling back to the last price. With no usable quote the position is carried at
 * cost: mark = avgPrice and unrealised P&L = 0.
 */
export function positionPnl(position: Position, quote: Quote | null | undefined): PositionPnl {
  const mark = quote ? sidePrice(position.qty > 0 ? 'sell' : 'buy', quote) : null;
  if (mark === null) {
    return { mark: position.avgPrice, marketValue: position.cost, unrealizedPnl: 0, unrealizedPct: 0 };
  }
  const marketValue = roundMoney(position.qty * mark);
  const unrealizedPnl = roundMoney(marketValue - position.cost);
  const basis = Math.abs(position.cost);
  return { mark, marketValue, unrealizedPnl, unrealizedPct: basis > 0 ? (unrealizedPnl / basis) * 100 : 0 };
}

/**
 * Account figures at the given quotes (see `AccountSummary`). Positions whose symbol has no
 * quote are carried at cost. Only `account` and `positions` are read. `dayPnl` is intentionally
 * not provided: it is not well defined for this account model.
 */
export function accountSummary(state: Pick<TradingState, 'account' | 'positions'>, quotes: QuoteMap): AccountSummary {
  let marketValue = 0;
  let grossExposure = 0;
  let unrealizedPnl = 0;
  for (const position of Object.values(state.positions)) {
    const pnl = positionPnl(position, quotes[position.symbol]);
    marketValue = roundMoney(marketValue + pnl.marketValue);
    grossExposure = roundMoney(grossExposure + Math.abs(pnl.marketValue));
    unrealizedPnl = roundMoney(unrealizedPnl + pnl.unrealizedPnl);
  }
  const { cash, realizedPnl, startingCash } = state.account;
  const equity = roundMoney(cash + marketValue);
  return {
    equity,
    cash,
    buyingPower: Math.max(0, roundMoney(equity - grossExposure)),
    grossExposure,
    unrealizedPnl,
    realizedPnl,
    returnPct: startingCash > 0 ? ((equity - startingCash) / startingCash) * 100 : 0,
  };
}

/**
 * How much of an order adds exposure, given the current signed position: the whole quantity when
 * the position is flat or on the same side, only the part beyond the position when it is on the
 * opposite side, and 0 for an order that merely reduces or closes.
 */
export function exposureIncrease(positionQty: number, side: OrderSide, qty: number): number {
  const signed = side === 'buy' ? qty : -qty;
  if (positionQty === 0 || Math.sign(positionQty) === Math.sign(signed)) return qty;
  return Math.max(0, roundQty(qty - Math.abs(positionQty)));
}

interface ExposureCheck {
  increase: number;
  required: number;
  available: number;
  sufficient: boolean;
}

function checkExposure(
  state: TradingState,
  order: Pick<Order, 'symbol' | 'side' | 'qty'>,
  price: number,
  quotes: QuoteMap,
): ExposureCheck {
  const position = state.positions[order.symbol];
  const increase = exposureIncrease(position?.qty ?? 0, order.side, order.qty);
  const summary = accountSummary(state, quotes);
  let available = summary.buyingPower;
  if (position && increase > 0 && increase < order.qty) {
    // The order crosses zero: the exposure of the position it closes is released first.
    const released = Math.abs(positionPnl(position, quotes[order.symbol]).marketValue);
    available = Math.max(0, roundMoney(summary.equity - (summary.grossExposure - released)));
  }
  const required = roundMoney(increase * price);
  return { increase, required, available, sufficient: required <= available + MONEY_EPSILON };
}

function insufficientMessage(check: ExposureCheck): string {
  return `Not enough buying power: this order needs ${formatMoney(check.required)} but only ${formatMoney(check.available)} is available.`;
}

/* ---------- Validation ---------- */

function orderError(field: OrderField, message: string): OrderError {
  return { ok: false, field, message };
}

function validatePrice(
  value: unknown,
  field: 'limitPrice' | 'stopPrice',
  label: string,
  symbol: SymbolInfo,
): { price: number; adjustment: PriceAdjustment | null } | OrderError {
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    return orderError(field, `Enter a ${label} price.`);
  }
  if (value <= 0) return orderError(field, `${label[0].toUpperCase()}${label.slice(1)} price must be greater than zero.`);
  const aligned = alignToTick(value, symbol);
  if (!(aligned > 0)) return orderError(field, `${label[0].toUpperCase()}${label.slice(1)} price is below the smallest price increment.`);
  const changed = Math.abs(aligned - value) > 1e-12 * Math.max(1, Math.abs(value));
  return { price: aligned, adjustment: changed ? { field, from: value, to: aligned } : null };
}

/**
 * Checks an order draft against the instrument and the account's working-order count. Problems
 * are RETURNED as `{ ok: false, field, message }`, never thrown:
 *  - unknown symbol, or a non-tradable one ("Indices are view-only and cannot be paper-traded");
 *  - side / type not one of the supported values;
 *  - quantity missing, not finite, <= 0, with more decimals than the instrument's qtyPrecision,
 *    or absurdly large (> MAX_ORDER_QTY);
 *  - a limit order without a positive limit price, a stop order without a positive stop price;
 *  - already MAX_WORKING_ORDERS working orders (pass the current count as `workingCount`). This
 *    function cannot know whether the order would execute at once, so it applies the limit to
 *    every order; `previewOrder` / `placeOrder` apply it only to orders that would have to wait.
 * A price that is off the tick grid is NOT an error: it is rounded to the nearest tick and the
 * change is reported in `adjustments`. Prices irrelevant to the order type are dropped.
 * Buying power is not checked here; see `previewOrder` / `placeOrder`.
 */
export function validateOrder(
  draft: OrderDraft,
  symbol: SymbolInfo | undefined,
  workingCount = 0,
): OrderValidation | OrderError {
  if (!symbol) {
    const label = typeof draft.symbol === 'string' && draft.symbol.trim() ? `"${draft.symbol.trim()}" is not a known symbol.` : 'Choose a symbol.';
    return orderError('symbol', label);
  }
  if (!symbol.tradable) {
    return orderError(
      'symbol',
      symbol.assetClass === 'index'
        ? 'Indices are view-only and cannot be paper-traded.'
        : symbol.currency !== 'USD'
          ? `${symbol.symbol} is priced in ${symbol.currency}; the paper account counts prices as US dollars, so it cannot be paper-traded.`
          : `${symbol.symbol} cannot be paper-traded.`,
    );
  }
  if (!ORDER_SIDES.includes(draft.side)) return orderError('side', 'Choose buy or sell.');
  if (!ORDER_TYPES.includes(draft.type)) return orderError('type', 'Choose an order type.');

  const rawQty: unknown = draft.qty;
  if (typeof rawQty !== 'number' || !Number.isFinite(rawQty)) return orderError('qty', 'Enter a quantity.');
  if (rawQty <= 0) return orderError('qty', 'Quantity must be greater than zero.');
  if (rawQty > MAX_ORDER_QTY) {
    return orderError('qty', `Quantity is too large (the maximum is ${formatQty(MAX_ORDER_QTY)}).`);
  }
  const qtyPrecision = Number.isFinite(symbol.qtyPrecision) ? Math.min(QTY_DECIMALS, Math.max(0, Math.round(symbol.qtyPrecision))) : 0;
  const qty = roundTo(rawQty, qtyPrecision);
  if (Math.abs(qty - rawQty) > 1e-9 * Math.max(1, rawQty) || qty <= 0) {
    return orderError(
      'qty',
      qtyPrecision === 0
        ? `Quantity must be a whole number for ${symbol.symbol}.`
        : `Quantity can have at most ${qtyPrecision} decimal places for ${symbol.symbol}.`,
    );
  }

  const normalised: OrderDraft = { symbol: symbol.symbol, side: draft.side, type: draft.type, qty };
  const adjustments: PriceAdjustment[] = [];
  if (draft.type === 'limit') {
    const checked = validatePrice(draft.limitPrice, 'limitPrice', 'limit', symbol);
    if ('ok' in checked) return checked;
    normalised.limitPrice = checked.price;
    if (checked.adjustment) adjustments.push(checked.adjustment);
  } else if (draft.type === 'stop') {
    const checked = validatePrice(draft.stopPrice, 'stopPrice', 'stop', symbol);
    if ('ok' in checked) return checked;
    normalised.stopPrice = checked.price;
    if (checked.adjustment) adjustments.push(checked.adjustment);
  }

  if (workingCount >= MAX_WORKING_ORDERS) return workingLimitError();
  return { ok: true, draft: normalised, adjustments };
}

function workingLimitError(): OrderError {
  return orderError(
    'order',
    `You already have ${MAX_WORKING_ORDERS} working orders. Cancel one before placing another.`,
  );
}

/** Instrument metadata and quotes an order is assessed against. */
export interface OrderContext {
  /** The instrument for `draft.symbol`, or undefined when the symbol is unknown. */
  symbol: SymbolInfo | undefined;
  /** Quotes for the order's symbol AND every open position (needed to compute buying power). */
  quotes: QuoteMap;
}

type Assessment =
  | { kind: 'invalid'; error: OrderError }
  | { kind: 'insufficient'; validation: OrderValidation; error: OrderError }
  | { kind: 'ok'; preview: OrderPreview };

function assess(state: TradingState, draft: OrderDraft, ctx: OrderContext): Assessment {
  const validation = validateOrder(draft, ctx.symbol);
  if (!validation.ok) return { kind: 'invalid', error: validation };
  const order = validation.draft;
  const quote = ctx.quotes[order.symbol];
  // The price the order executes at if it fills right now; null when it has to wait.
  const immediatePrice = quote ? matchPrice(order, quote) : null;
  const waitingPrice =
    order.type === 'limit' ? order.limitPrice : order.type === 'stop' ? order.stopPrice : quote ? sidePrice(order.side, quote) : null;
  const estimatedPrice = immediatePrice ?? waitingPrice;
  if (!quote || !isPositive(estimatedPrice)) {
    return {
      kind: 'invalid',
      error: orderError('symbol', `No price is available for ${order.symbol} right now.`),
    };
  }
  if (immediatePrice === null && workingOrders(state).length >= MAX_WORKING_ORDERS) {
    return { kind: 'invalid', error: workingLimitError() };
  }
  const check = checkExposure(state, order, estimatedPrice, ctx.quotes);
  if (!check.sufficient) {
    return { kind: 'insufficient', validation, error: orderError('qty', insufficientMessage(check)) };
  }
  return {
    kind: 'ok',
    preview: {
      ...validation,
      estimatedPrice,
      estimatedValue: roundMoney(order.qty * estimatedPrice),
      increasesExposureBy: check.increase,
      buyingPower: check.available,
    },
  };
}

/**
 * Everything `placeOrder` would check, without changing anything: validation (`validateOrder`),
 * quote availability, the working-order limit (only for an order that would have to wait) and
 * buying power at the estimated price (the fill price when the order would execute at once,
 * otherwise its limit / stop price). Use it to validate the order ticket live. A buying-power
 * shortfall is reported on the 'qty' field, a reached working-order limit on 'order'.
 */
export function previewOrder(state: TradingState, draft: OrderDraft, ctx: OrderContext): OrderPreview | OrderError {
  const result = assess(state, draft, ctx);
  return result.kind === 'ok' ? result.preview : result.error;
}

/* ---------- Ledger ---------- */

/**
 * Applies one execution to cash and positions and appends the fill. It does not touch orders and
 * performs no checks (that is `placeOrder` / `processQuotes`' job); it is exported for tests and
 * for replaying fills.
 *  - Opening or adding: cost and quantity grow, avgPrice becomes the weighted average, no P&L.
 *  - Reducing: a proportional share of the position's cost is released (all of it on a full
 *    close, which removes the position) and realised P&L = cash received - cost released.
 *  - Crossing zero: the old position is closed in full and the remainder opens at the fill price
 *    with `openedAt = exec.time`.
 * Total cash movement is exactly -qty * price (buy) or +qty * price (sell), rounded to cents.
 */
export function applyFill(state: TradingState, exec: Execution): { state: TradingState; fill: Fill } {
  const previous = state.positions[exec.symbol];
  const heldQty = previous?.qty ?? 0;
  const signedQty = exec.side === 'buy' ? exec.qty : -exec.qty;
  const direction = Math.sign(signedQty);
  const cashDelta = roundMoney(-signedQty * exec.price);
  const positions = { ...state.positions };
  let realized = 0;

  if (!previous || heldQty === 0 || Math.sign(heldQty) === direction) {
    const heldAbs = Math.abs(heldQty);
    positions[exec.symbol] = {
      symbol: exec.symbol,
      qty: roundQty(heldQty + signedQty),
      avgPrice: previous
        ? roundTo((heldAbs * previous.avgPrice + exec.qty * exec.price) / (heldAbs + exec.qty), AVG_PRICE_DECIMALS)
        : exec.price,
      openedAt: previous?.openedAt ?? exec.time,
      cost: roundMoney((previous?.cost ?? 0) - cashDelta),
    };
  } else {
    const heldAbs = Math.abs(heldQty);
    const remaining = roundQty(heldQty + signedQty);
    if (remaining !== 0 && Math.sign(remaining) === direction) {
      // Crossed zero: close everything, open the remainder at the fill price.
      const openCost = roundMoney(remaining * exec.price);
      const closeCash = roundMoney(cashDelta + openCost);
      realized = roundMoney(closeCash - previous.cost);
      positions[exec.symbol] = { symbol: exec.symbol, qty: remaining, avgPrice: exec.price, openedAt: exec.time, cost: openCost };
    } else if (remaining === 0) {
      realized = roundMoney(cashDelta - previous.cost);
      delete positions[exec.symbol];
    } else {
      const released = roundMoney(previous.cost * (exec.qty / heldAbs));
      realized = roundMoney(cashDelta - released);
      positions[exec.symbol] = { ...previous, qty: remaining, cost: roundMoney(previous.cost - released) };
    }
  }

  const seq = state.seq + 1;
  const fill: Fill = {
    id: `fill-${seq}`,
    orderId: exec.orderId,
    symbol: exec.symbol,
    side: exec.side,
    qty: exec.qty,
    price: exec.price,
    time: exec.time,
    realizedPnl: realized,
  };
  return {
    fill,
    state: {
      ...state,
      seq,
      positions,
      fills: [...state.fills, fill],
      account: {
        ...state.account,
        cash: roundMoney(state.account.cash + cashDelta),
        realizedPnl: roundMoney(state.account.realizedPnl + realized),
      },
    },
  };
}

interface MatchOutcome {
  state: TradingState;
  fill?: Fill;
  rejected?: Order;
}

/** Tries to fill one working order against the quotes; re-checks buying power at the fill price. */
function tryFill(state: TradingState, order: Order, quotes: QuoteMap, now: number): MatchOutcome {
  const quote = quotes[order.symbol];
  if (!quote) return { state };
  const price = matchPrice(order, quote);
  if (price === null) return { state };

  const check = checkExposure(state, order, price, quotes);
  if (!check.sufficient) {
    const rejected: Order = { ...order, status: 'rejected', updatedAt: now, rejectReason: insufficientMessage(check) };
    return { state: { ...state, orders: replaceOrder(state.orders, rejected) }, rejected };
  }
  const applied = applyFill(state, {
    orderId: order.id,
    symbol: order.symbol,
    side: order.side,
    qty: order.qty,
    price,
    time: now,
  });
  const filled: Order = { ...order, status: 'filled', updatedAt: now, filledAt: now, fillPrice: price };
  return { state: { ...applied.state, orders: replaceOrder(applied.state.orders, filled) }, fill: applied.fill };
}

/* ---------- Orders ---------- */

/**
 * Places an order at time `now`.
 *  1. The draft is validated (`validateOrder`), a quote must exist, and an order that would have
 *     to wait is refused when MAX_WORKING_ORDERS orders are already working. On any of these
 *     errors nothing is recorded and the input state is returned unchanged.
 *  2. Buying power is checked at the estimated price. On a shortfall the order IS recorded, with
 *     status 'rejected' and a `rejectReason`, and the result is `{ ok: false, field: 'qty', order }`.
 *  3. Otherwise the order is recorded as 'working' and immediately matched against the quote:
 *     market orders, marketable limits and already-triggered stops fill at once if the session is
 *     open (the fill is returned in `fills`). Everything else stays working for `processQuotes`.
 * History caps are enforced on the returned state.
 */
export function placeOrder(
  state: TradingState,
  draft: OrderDraft,
  ctx: OrderContext & { now: number },
): PlaceOrderResult {
  const assessment = assess(state, draft, ctx);
  if (assessment.kind === 'invalid') return { ...assessment.error, state };

  const validated = assessment.kind === 'ok' ? assessment.preview.draft : assessment.validation.draft;
  const seq = state.seq + 1;
  const order: Order = {
    id: `ord-${seq}`,
    symbol: validated.symbol,
    side: validated.side,
    type: validated.type,
    qty: validated.qty,
    status: 'working',
    createdAt: ctx.now,
    updatedAt: ctx.now,
  };
  if (validated.limitPrice !== undefined) order.limitPrice = validated.limitPrice;
  if (validated.stopPrice !== undefined) order.stopPrice = validated.stopPrice;

  if (assessment.kind === 'insufficient') {
    const rejected: Order = { ...order, status: 'rejected', rejectReason: assessment.error.message };
    return {
      ...assessment.error,
      order: rejected,
      state: trimHistory({ ...state, seq, orders: [...state.orders, rejected] }),
    };
  }

  const recorded: TradingState = { ...state, seq, orders: [...state.orders, order] };
  const outcome = tryFill(recorded, order, ctx.quotes, ctx.now);
  const next = trimHistory(outcome.state);
  if (outcome.rejected) {
    return {
      ok: false,
      field: 'qty',
      message: outcome.rejected.rejectReason ?? 'The order was rejected.',
      order: outcome.rejected,
      state: next,
    };
  }
  const latest = next.orders.find((candidate) => candidate.id === order.id) ?? order;
  return {
    ok: true,
    state: next,
    order: latest,
    fills: outcome.fill ? [outcome.fill] : [],
    adjustments: assessment.preview.adjustments,
  };
}

/**
 * Cancels a working order. Fails (state unchanged) when the id is unknown or the order is no
 * longer working (already filled, cancelled or rejected).
 */
export function cancelOrder(state: TradingState, orderId: string, now: number): CancelOrderResult {
  const order = state.orders.find((candidate) => candidate.id === orderId);
  if (!order) return { ok: false, state, message: 'That order no longer exists.' };
  if (order.status !== 'working') {
    return { ok: false, state, message: `That order is already ${order.status} and cannot be cancelled.` };
  }
  const cancelled: Order = { ...order, status: 'cancelled', updatedAt: now };
  return { ok: true, order: cancelled, state: { ...state, orders: replaceOrder(state.orders, cancelled) } };
}

/**
 * Cancels every working order, or only those for `symbol` when given. Returns the cancelled
 * orders (oldest first); the state object is unchanged when there was nothing to cancel.
 */
export function cancelAllOrders(
  state: TradingState,
  now: number,
  symbol?: string,
): { state: TradingState; cancelled: Order[] } {
  const cancelled: Order[] = [];
  const orders = state.orders.map((order) => {
    if (order.status !== 'working' || (symbol !== undefined && order.symbol !== symbol)) return order;
    const next: Order = { ...order, status: 'cancelled', updatedAt: now };
    cancelled.push(next);
    return next;
  });
  return cancelled.length > 0 ? { state: { ...state, orders }, cancelled } : { state, cancelled };
}

/**
 * Evaluates every working order against `quotes` at time `now`, oldest order first, each one
 * against the state left by the previous one (so an earlier fill can use up the buying power a
 * later order needed, or create the position a later order closes).
 *  - Orders whose symbol has no quote, or whose session is closed, are left working.
 *  - An order whose exposure-increasing part no longer fits buying power at the fill price is
 *    marked 'rejected' and reported in `rejected`.
 * Returns the input state object itself when nothing changed, so callers can skip an update.
 */
export function processQuotes(state: TradingState, quotes: QuoteMap, now: number): ProcessQuotesResult {
  const fills: Fill[] = [];
  const rejected: Order[] = [];
  let current = state;
  for (const order of workingOrders(state)) {
    const outcome = tryFill(current, order, quotes, now);
    current = outcome.state;
    if (outcome.fill) fills.push(outcome.fill);
    if (outcome.rejected) rejected.push(outcome.rejected);
  }
  return { state: current === state ? state : trimHistory(current), fills, rejected };
}
