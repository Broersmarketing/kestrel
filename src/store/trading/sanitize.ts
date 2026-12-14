/**
 * Validation of a persisted trading account. Pure: the symbol resolver and the quantity-precision
 * lookup are passed in.
 */
import { asFiniteNumber, isRecord, oneOf } from '../validate';
import { createInitialState, roundMoney, roundQty, roundTo, trimHistory } from './engine';
import { MAX_WORKING_ORDERS } from './rules';
import type { Fill, Order, Position, TradingState } from './types';
import { ORDER_SIDES, ORDER_STATUSES, ORDER_TYPES } from './types';

const MAX_ID_LENGTH = 64;
const MAX_REASON_LENGTH = 300;
/** Largest counter value accepted from storage; leaves ample room to keep counting exactly. */
const MAX_SEQ = 1e12;

function positive(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) && value > 0 ? value : null;
}

function time(value: unknown, fallback = 0): number {
  return Math.max(0, asFiniteNumber(value, fallback));
}

function validId(value: unknown, seen: Set<string>): string | null {
  if (typeof value !== 'string' || value === '' || value.length > MAX_ID_LENGTH || seen.has(value)) return null;
  return value;
}

/** Resolves a stored symbol to its canonical ticker, or null when the entry must be dropped. */
type SymbolResolver = (symbol: unknown) => string | null;
/** Decimals allowed in a quantity of `symbol`, or undefined when unknown (then only float noise is removed). */
type QtyPrecisionLookup = (symbol: string) => number | undefined;

/**
 * A stored quantity on the instrument's quantity grid. A hand-edited quantity with too many
 * decimals (1.5 shares) is rounded, because an order for it could never pass validation and the
 * position could then never be closed.
 */
function gridQty(value: number, symbol: string, precisionOf: QtyPrecisionLookup): number {
  const precision = precisionOf(symbol);
  const clean = roundQty(value);
  if (typeof precision !== 'number' || !Number.isFinite(precision)) return clean;
  return roundTo(clean, Math.min(8, Math.max(0, Math.round(precision))));
}

function sanitizePosition(raw: unknown, resolve: SymbolResolver, precisionOf: QtyPrecisionLookup): Position | null {
  if (!isRecord(raw)) return null;
  const symbol = resolve(raw.symbol);
  const avgPrice = positive(raw.avgPrice);
  if (symbol === null || avgPrice === null) return null;
  if (typeof raw.qty !== 'number' || !Number.isFinite(raw.qty)) return null;
  const qty = gridQty(raw.qty, symbol, precisionOf);
  if (qty === 0) return null;
  const implied = roundMoney(qty * avgPrice);
  const storedCost = typeof raw.cost === 'number' && Number.isFinite(raw.cost) ? roundMoney(raw.cost) : null;
  // A stored cost must belong to this quantity and be on its side; otherwise rebuild it from the average price.
  const usable = storedCost !== null && storedCost !== 0 && Math.sign(storedCost) === Math.sign(qty) && qty === roundQty(raw.qty);
  return { symbol, qty, avgPrice, openedAt: time(raw.openedAt), cost: usable ? storedCost : implied };
}

function sanitizeOrder(
  raw: unknown,
  resolve: SymbolResolver,
  precisionOf: QtyPrecisionLookup,
  seen: Set<string>,
): Order | null {
  if (!isRecord(raw)) return null;
  const id = validId(raw.id, seen);
  const symbol = resolve(raw.symbol);
  const rawQty = positive(raw.qty);
  if (id === null || symbol === null || rawQty === null) return null;
  const qty = gridQty(rawQty, symbol, precisionOf);
  if (!(qty > 0)) return null;
  const side = oneOf(raw.side, ORDER_SIDES, 'buy');
  const type = oneOf(raw.type, ORDER_TYPES, 'market');
  const status = oneOf(raw.status, ORDER_STATUSES, 'cancelled');
  if (side !== raw.side || type !== raw.type || status !== raw.status) return null;
  const createdAt = time(raw.createdAt);
  const order: Order = { id, symbol, side, type, qty, status, createdAt, updatedAt: time(raw.updatedAt, createdAt) };
  if (type === 'limit') {
    const limitPrice = positive(raw.limitPrice);
    if (limitPrice === null) return null;
    order.limitPrice = limitPrice;
  }
  if (type === 'stop') {
    const stopPrice = positive(raw.stopPrice);
    if (stopPrice === null) return null;
    order.stopPrice = stopPrice;
  }
  if (status === 'filled') {
    const fillPrice = positive(raw.fillPrice);
    if (fillPrice === null) return null;
    order.fillPrice = fillPrice;
    order.filledAt = time(raw.filledAt, order.updatedAt);
  }
  if (status === 'rejected') {
    order.rejectReason =
      typeof raw.rejectReason === 'string' && raw.rejectReason !== ''
        ? raw.rejectReason.slice(0, MAX_REASON_LENGTH)
        : 'The order was rejected.';
  }
  return order;
}

function sanitizeFill(raw: unknown, resolve: SymbolResolver, seen: Set<string>): Fill | null {
  if (!isRecord(raw)) return null;
  const id = validId(raw.id, seen);
  const symbol = resolve(raw.symbol);
  const qty = positive(raw.qty);
  const price = positive(raw.price);
  if (id === null || symbol === null || qty === null || price === null) return null;
  if (typeof raw.orderId !== 'string' || raw.orderId.length > MAX_ID_LENGTH) return null;
  const side = oneOf(raw.side, ORDER_SIDES, 'buy');
  if (side !== raw.side) return null;
  return {
    id,
    orderId: raw.orderId,
    symbol,
    side,
    qty: roundQty(qty),
    price,
    time: time(raw.time),
    realizedPnl: roundMoney(asFiniteNumber(raw.realizedPnl, 0)),
  };
}

/**
 * The numeric suffix of an id ('ord-12' -> 12), or 0 when there is none or it is too large to be
 * a counter value. An id with an absurd suffix can never be produced by the counter again, so it
 * does not need to raise `seq`.
 */
function idNumber(id: string): number {
  const match = /(\d+)$/.exec(id);
  if (!match) return 0;
  const value = Number(match[1]);
  return value <= MAX_SEQ ? value : 0;
}

/**
 * A valid trading state from untrusted storage. Never throws.
 *  - If the cash ledger (`account`) is missing or has a non-finite / non-positive figure, the
 *    whole account is reset to a fresh one: positions and history are meaningless without it.
 *  - Positions, orders and fills are validated one by one; invalid entries, repeated ids and
 *    entries whose symbol `resolveSymbol` rejects (returns null for unknown or non-tradable
 *    instruments) are dropped. Only the first MAX_WORKING_ORDERS working orders are kept and the
 *    history caps are applied.
 *  - Position and order quantities are rounded to the decimals `qtyPrecisionOf` reports for the
 *    symbol (entries that round to zero are dropped), so every restored position can be closed
 *    with a valid order. Without the lookup, or for a symbol it does not know, only float noise
 *    is removed.
 *  - `seq` is raised to the largest numeric id suffix in use, so new ids cannot collide. A stored
 *    counter or id suffix beyond 1e12 is ignored (the counter can never reach such an id).
 * A hand-edited ledger is made SAFE, not reconciled: dropping or rounding a position does not
 * adjust cash.
 */
export function sanitizeTradingState(
  raw: unknown,
  resolveSymbol: (symbol: unknown) => string | null,
  qtyPrecisionOf: (symbol: string) => number | undefined = () => undefined,
): TradingState {
  const fresh = createInitialState();
  if (!isRecord(raw) || !isRecord(raw.account)) return fresh;
  const startingCash = positive(raw.account.startingCash);
  const { cash, realizedPnl } = raw.account;
  if (startingCash === null) return fresh;
  if (typeof cash !== 'number' || !Number.isFinite(cash)) return fresh;
  if (typeof realizedPnl !== 'number' || !Number.isFinite(realizedPnl)) return fresh;

  const positions: Record<string, Position> = {};
  const rawPositions = isRecord(raw.positions) ? Object.values(raw.positions) : Array.isArray(raw.positions) ? raw.positions : [];
  for (const candidate of rawPositions) {
    const position = sanitizePosition(candidate, resolveSymbol, qtyPrecisionOf);
    if (position && !Object.hasOwn(positions, position.symbol)) positions[position.symbol] = position;
  }

  const orders: Order[] = [];
  const orderIds = new Set<string>();
  let working = 0;
  for (const candidate of Array.isArray(raw.orders) ? raw.orders : []) {
    const order = sanitizeOrder(candidate, resolveSymbol, qtyPrecisionOf, orderIds);
    if (!order) continue;
    if (order.status === 'working') {
      if (working >= MAX_WORKING_ORDERS) continue;
      working += 1;
    }
    orderIds.add(order.id);
    orders.push(order);
  }

  const fills: Fill[] = [];
  const fillIds = new Set<string>();
  for (const candidate of Array.isArray(raw.fills) ? raw.fills : []) {
    const fill = sanitizeFill(candidate, resolveSymbol, fillIds);
    if (!fill) continue;
    fillIds.add(fill.id);
    fills.push(fill);
  }

  const storedSeq = Math.floor(asFiniteNumber(raw.seq, 0));
  let seq = storedSeq >= 0 && storedSeq <= MAX_SEQ ? storedSeq : 0;
  for (const id of orderIds) seq = Math.max(seq, idNumber(id));
  for (const id of fillIds) seq = Math.max(seq, idNumber(id));

  return trimHistory({
    account: { startingCash: roundMoney(startingCash), cash: roundMoney(cash), realizedPnl: roundMoney(realizedPnl) },
    positions,
    orders,
    fills,
    seq,
  });
}
