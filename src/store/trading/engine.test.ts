import type { Quote, SymbolInfo } from '../../types';
import { FAKE_SYMBOLS, makeQuote } from '../testing/fakeData';
import {
  accountSummary,
  alignToTick,
  applyFill,
  cancelAllOrders,
  cancelOrder,
  createInitialState,
  exposureIncrease,
  matchPrice,
  placeOrder,
  positionPnl,
  previewOrder,
  processQuotes,
  roundMoney,
  roundQty,
  roundTo,
  trimHistory,
  validateOrder,
  workingOrders,
} from './engine';
import { MAX_FILL_HISTORY, MAX_ORDER_HISTORY, MAX_ORDER_QTY, MAX_WORKING_ORDERS, STARTING_CASH, TRADING_RULES } from './rules';
import type { OrderDraft, PlaceOrderResult, QuoteMap, TradingState } from './types';

const SYMBOLS: Record<string, SymbolInfo> = Object.fromEntries(FAKE_SYMBOLS.map((entry) => [entry.symbol, entry]));
const BTCUSDT = SYMBOLS.BTCUSDT;
const BTC = SYMBOLS.AVAXUSDT;
const EUR = SYMBOLS.DOGEUSDT;

/** A quote with explicit bid / ask (last price = mid). */
function quote(symbol: string, bid: number, ask: number, marketOpen = true): Quote {
  return makeQuote(symbol, { price: (bid + ask) / 2, bid, ask, marketOpen });
}

function quotes(...list: Quote[]): QuoteMap {
  return Object.fromEntries(list.map((entry) => [entry.symbol, entry]));
}

function place(state: TradingState, draft: OrderDraft, book: QuoteMap, now = 1_000): PlaceOrderResult {
  return placeOrder(state, draft, { symbol: SYMBOLS[draft.symbol.toUpperCase()], quotes: book, now });
}

/** Places an order that must be accepted and returns the new state. */
function accepted(state: TradingState, draft: OrderDraft, book: QuoteMap, now = 1_000): TradingState {
  const result = place(state, draft, book, now);
  if (!result.ok) throw new Error(`expected the order to be accepted: ${result.message}`);
  return result.state;
}

const market = (symbol: string, side: 'buy' | 'sell', qty: number): OrderDraft => ({ symbol, side, type: 'market', qty });
const limit = (symbol: string, side: 'buy' | 'sell', qty: number, limitPrice: number): OrderDraft => ({
  symbol,
  side,
  type: 'limit',
  qty,
  limitPrice,
});
const stop = (symbol: string, side: 'buy' | 'sell', qty: number, stopPrice: number): OrderDraft => ({
  symbol,
  side,
  type: 'stop',
  qty,
  stopPrice,
});

/** The ledger identity the engine guarantees: cash = starting + realised - sum of position costs. */
function expectBalanced(state: TradingState): void {
  const costs = Object.values(state.positions).reduce((sum, position) => roundMoney(sum + position.cost), 0);
  expect(state.account.cash).toBe(roundMoney(state.account.startingCash + state.account.realizedPnl - costs));
}

describe('rounding helpers', () => {
  it('rounds away float noise and never returns negative zero', () => {
    expect(roundTo(0.1 + 0.2, 2)).toBe(0.3);
    expect(roundMoney(1.239)).toBe(1.24);
    expect(roundMoney(-1.239)).toBe(-1.24);
    expect(Object.is(roundMoney(-0.001), 0)).toBe(true);
    expect(roundQty(0.1 + 0.2 - 0.3)).toBe(0);
    expect(roundTo(Number.NaN, 2)).toBeNaN();
    expect(roundTo(Infinity, 2)).toBe(Infinity);
  });

  it('rounds decimal halves away from zero even when their binary form falls short of the half', () => {
    // 1.005 * 100 is 100.49999999999999 in binary floating point.
    expect(roundMoney(1.005)).toBe(1.01);
    expect(roundMoney(-1.005)).toBe(-1.01);
    expect(roundMoney(2.675)).toBe(2.68);
    expect(roundMoney(1.115)).toBe(1.12);
    expect(roundMoney(8.345)).toBe(8.35);
    expect(roundTo(0.285, 2)).toBe(0.29);
    expect(roundTo(1.0005, 3)).toBe(1.001);
    expect(roundTo(2.5, 0)).toBe(3);
    expect(roundTo(-2.5, 0)).toBe(-3);
  });

  it('does not round up values that are genuinely below the half', () => {
    expect(roundMoney(1.0049)).toBe(1);
    expect(roundMoney(1.00499999)).toBe(1);
    expect(roundMoney(2.674999)).toBe(2.67);
    expect(roundTo(0.4999999, 0)).toBe(0);
    expect(roundMoney(123_456_789.994)).toBe(123_456_789.99);
  });

  it('agrees with exact decimal rounding for every half-cent amount up to 100', () => {
    for (let cents = 0; cents < 10_000; cents += 1) {
      // `${cents}5e-3` is the decimal literal for cents + half a cent, e.g. 1005e-3 = 1.005.
      const halfCent = Number(`${cents}5e-3`);
      expect(roundMoney(halfCent)).toBe((cents + 1) / 100);
      expect(roundMoney(-halfCent)).toBe(-(cents + 1) / 100);
    }
  });

  it('leaves large quantities and amounts untouched', () => {
    expect(roundQty(MAX_ORDER_QTY)).toBe(MAX_ORDER_QTY);
    expect(roundQty(123_456_789.1234)).toBe(123_456_789.1234);
    expect(roundMoney(1e15)).toBe(1e15);
    expect(roundMoney(98_765_432_109.87)).toBe(98_765_432_109.87);
  });

  it('aligns prices to the tick grid', () => {
    expect(alignToTick(100.123, BTCUSDT)).toBe(100.12);
    expect(alignToTick(100.126, BTCUSDT)).toBe(100.13);
    expect(alignToTick(1.085004, EUR)).toBe(1.085);
    expect(alignToTick(100.13, { minTick: 0.25, pricePrecision: 2 })).toBe(100.25);
    expect(alignToTick(0.1 * 3, { minTick: 0.1, pricePrecision: 1 })).toBe(0.3);
  });

  it('rounds a price exactly between two ticks up', () => {
    expect(alignToTick(1.005, BTCUSDT)).toBe(1.01);
    expect(alignToTick(0.285, BTCUSDT)).toBe(0.29);
    expect(alignToTick(100.125, BTCUSDT)).toBe(100.13);
    expect(alignToTick(1.085005, EUR)).toBe(1.08501);
    expect(alignToTick(100.125, { minTick: 0.25, pricePrecision: 2 })).toBe(100.25);
    expect(alignToTick(100.124, BTCUSDT)).toBe(100.12);
  });

  it('falls back to the price precision when the tick is unusable', () => {
    expect(alignToTick(10.126, { minTick: 0, pricePrecision: 2 })).toBe(10.13);
    expect(alignToTick(10.126, { minTick: Number.NaN, pricePrecision: 1 })).toBe(10.1);
  });
});

describe('validateOrder', () => {
  it('accepts a well-formed market order and normalises the symbol', () => {
    const result = validateOrder({ symbol: 'btcusdt', side: 'buy', type: 'market', qty: 10, limitPrice: 5, stopPrice: 6 }, BTCUSDT);
    expect(result).toEqual({ ok: true, draft: { symbol: 'BTCUSDT', side: 'buy', type: 'market', qty: 10 }, adjustments: [] });
  });

  it('rejects an unknown symbol', () => {
    expect(validateOrder(market('NOPE', 'buy', 1), undefined)).toEqual({
      ok: false,
      field: 'symbol',
      message: '"NOPE" is not a known symbol.',
    });
    expect(validateOrder(market('  ', 'buy', 1), undefined)).toMatchObject({ ok: false, field: 'symbol', message: 'Choose a symbol.' });
  });

  it('rejects an unsupported side or type', () => {
    expect(validateOrder({ ...market('BTCUSDT', 'buy', 1), side: 'hold' as never }, BTCUSDT)).toMatchObject({ ok: false, field: 'side' });
    expect(validateOrder({ ...market('BTCUSDT', 'buy', 1), type: 'iceberg' as never }, BTCUSDT)).toMatchObject({ ok: false, field: 'type' });
  });

  it.each([
    ['zero', 0, 'Quantity must be greater than zero.'],
    ['negative', -5, 'Quantity must be greater than zero.'],
    ['NaN', Number.NaN, 'Enter a quantity.'],
    ['infinite', Infinity, 'Enter a quantity.'],
    ['a string', '10' as unknown as number, 'Enter a quantity.'],
    ['fractional shares', 1.5, 'Quantity must be a whole number for BTCUSDT.'],
  ])('rejects a %s quantity', (_label, qty, message) => {
    expect(validateOrder(market('BTCUSDT', 'buy', qty), BTCUSDT)).toEqual({ ok: false, field: 'qty', message });
  });

  it('enforces the quantity precision of fractional instruments', () => {
    expect(validateOrder(market('AVAXUSDT', 'buy', 0.1234), BTC)).toMatchObject({ ok: true, draft: { qty: 0.1234 } });
    expect(validateOrder(market('AVAXUSDT', 'buy', 0.12345), BTC)).toEqual({
      ok: false,
      field: 'qty',
      message: 'Quantity can have at most 4 decimal places for AVAXUSDT.',
    });
    expect(validateOrder(market('AVAXUSDT', 'buy', 0.00004), BTC)).toMatchObject({ ok: false, field: 'qty' });
  });

  it('cleans float noise out of an otherwise valid quantity', () => {
    const result = validateOrder(market('AVAXUSDT', 'buy', 0.1 + 0.2), BTC);
    expect(result).toMatchObject({ ok: true, draft: { qty: 0.3 } });
  });

  it('rejects an absurdly large quantity', () => {
    expect(validateOrder(market('BTCUSDT', 'buy', MAX_ORDER_QTY + 1), BTCUSDT)).toMatchObject({ ok: false, field: 'qty' });
    expect(validateOrder(market('BTCUSDT', 'buy', MAX_ORDER_QTY), BTCUSDT)).toMatchObject({ ok: true });
  });

  it('requires a positive limit price on limit orders', () => {
    expect(validateOrder({ symbol: 'BTCUSDT', side: 'buy', type: 'limit', qty: 1 }, BTCUSDT)).toEqual({
      ok: false,
      field: 'limitPrice',
      message: 'Enter a limit price.',
    });
    expect(validateOrder(limit('BTCUSDT', 'buy', 1, 0), BTCUSDT)).toEqual({
      ok: false,
      field: 'limitPrice',
      message: 'Limit price must be greater than zero.',
    });
    expect(validateOrder(limit('BTCUSDT', 'buy', 1, -3), BTCUSDT)).toMatchObject({ ok: false, field: 'limitPrice' });
    expect(validateOrder(limit('BTCUSDT', 'buy', 1, Number.NaN), BTCUSDT)).toMatchObject({ ok: false, field: 'limitPrice' });
    expect(validateOrder(limit('BTCUSDT', 'buy', 1, 0.001), BTCUSDT)).toMatchObject({ ok: false, field: 'limitPrice' });
  });

  it('requires a positive stop price on stop orders', () => {
    expect(validateOrder({ symbol: 'BTCUSDT', side: 'sell', type: 'stop', qty: 1 }, BTCUSDT)).toEqual({
      ok: false,
      field: 'stopPrice',
      message: 'Enter a stop price.',
    });
    expect(validateOrder(stop('BTCUSDT', 'sell', 1, 0), BTCUSDT)).toEqual({
      ok: false,
      field: 'stopPrice',
      message: 'Stop price must be greater than zero.',
    });
  });

  it('rounds an off-tick price instead of rejecting it and reports the rounded value', () => {
    expect(validateOrder(limit('BTCUSDT', 'buy', 1, 199.996), BTCUSDT)).toEqual({
      ok: true,
      draft: { symbol: 'BTCUSDT', side: 'buy', type: 'limit', qty: 1, limitPrice: 200 },
      adjustments: [{ field: 'limitPrice', from: 199.996, to: 200 }],
    });
    expect(validateOrder(stop('DOGEUSDT', 'sell', 1000, 1.0812349), EUR)).toEqual({
      ok: true,
      draft: { symbol: 'DOGEUSDT', side: 'sell', type: 'stop', qty: 1000, stopPrice: 1.08123 },
      adjustments: [{ field: 'stopPrice', from: 1.0812349, to: 1.08123 }],
    });
  });

  it('reports no adjustment for a price already on the tick grid', () => {
    expect(validateOrder(limit('BTCUSDT', 'buy', 1, 199.99), BTCUSDT)).toMatchObject({ ok: true, adjustments: [] });
    expect(validateOrder(limit('DOGEUSDT', 'buy', 1, 1.08345), EUR)).toMatchObject({ ok: true, adjustments: [] });
  });

  it('drops prices that do not belong to the order type', () => {
    const result = validateOrder({ symbol: 'BTCUSDT', side: 'buy', type: 'limit', qty: 1, limitPrice: 10, stopPrice: 99 }, BTCUSDT);
    expect(result).toMatchObject({ ok: true });
    expect(result.ok && 'stopPrice' in result.draft).toBe(false);
  });

  it('refuses a new order when the working-order limit is reached', () => {
    expect(validateOrder(market('BTCUSDT', 'buy', 1), BTCUSDT, MAX_WORKING_ORDERS - 1)).toMatchObject({ ok: true });
    expect(validateOrder(market('BTCUSDT', 'buy', 1), BTCUSDT, MAX_WORKING_ORDERS)).toMatchObject({ ok: false, field: 'order' });
  });
});

describe('matchPrice', () => {
  const open = quote('BTCUSDT', 99.9, 100.1);

  it('never fills while the session is closed', () => {
    const closed = quote('BTCUSDT', 99.9, 100.1, false);
    expect(matchPrice({ side: 'buy', type: 'market' }, closed)).toBeNull();
    expect(matchPrice({ side: 'buy', type: 'limit', limitPrice: 500 }, closed)).toBeNull();
    expect(matchPrice({ side: 'sell', type: 'stop', stopPrice: 500 }, closed)).toBeNull();
  });

  it('fills market orders at the ask (buy) and the bid (sell)', () => {
    expect(matchPrice({ side: 'buy', type: 'market' }, open)).toBe(100.1);
    expect(matchPrice({ side: 'sell', type: 'market' }, open)).toBe(99.9);
  });

  it('fills a limit buy when the ask is at or below the limit, at the ask', () => {
    expect(matchPrice({ side: 'buy', type: 'limit', limitPrice: 100 }, open)).toBeNull();
    expect(matchPrice({ side: 'buy', type: 'limit', limitPrice: 100.1 }, open)).toBe(100.1);
    expect(matchPrice({ side: 'buy', type: 'limit', limitPrice: 105 }, open)).toBe(100.1);
  });

  it('fills a limit sell when the bid is at or above the limit, at the bid', () => {
    expect(matchPrice({ side: 'sell', type: 'limit', limitPrice: 100 }, open)).toBeNull();
    expect(matchPrice({ side: 'sell', type: 'limit', limitPrice: 99.9 }, open)).toBe(99.9);
    expect(matchPrice({ side: 'sell', type: 'limit', limitPrice: 95 }, open)).toBe(99.9);
  });

  it('triggers a stop buy when the ask reaches the stop and fills at the ask', () => {
    expect(matchPrice({ side: 'buy', type: 'stop', stopPrice: 100.2 }, open)).toBeNull();
    expect(matchPrice({ side: 'buy', type: 'stop', stopPrice: 100.1 }, open)).toBe(100.1);
    expect(matchPrice({ side: 'buy', type: 'stop', stopPrice: 98 }, open)).toBe(100.1);
  });

  it('triggers a stop sell when the bid falls to the stop and fills at the bid', () => {
    expect(matchPrice({ side: 'sell', type: 'stop', stopPrice: 99.8 }, open)).toBeNull();
    expect(matchPrice({ side: 'sell', type: 'stop', stopPrice: 99.9 }, open)).toBe(99.9);
    expect(matchPrice({ side: 'sell', type: 'stop', stopPrice: 101 }, open)).toBe(99.9);
  });

  it('falls back to the last price when a side of the quote is unusable, and gives up without any price', () => {
    const oneSided = { ...open, ask: Number.NaN, price: 100 };
    expect(matchPrice({ side: 'buy', type: 'market' }, oneSided)).toBe(100);
    expect(matchPrice({ side: 'buy', type: 'market' }, { ...oneSided, price: 0 })).toBeNull();
  });

  it('does not fill a limit or stop order that lost its price', () => {
    expect(matchPrice({ side: 'buy', type: 'limit' }, open)).toBeNull();
    expect(matchPrice({ side: 'sell', type: 'stop' }, open)).toBeNull();
  });
});

describe('placeOrder: market orders', () => {
  it('fills a buy at the ask and debits cash', () => {
    const book = quotes(quote('BTCUSDT', 199.9, 200.1));
    const result = place(createInitialState(), market('BTCUSDT', 'buy', 10), book, 5_000);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.order).toMatchObject({ id: 'ord-1', status: 'filled', fillPrice: 200.1, filledAt: 5_000, createdAt: 5_000, qty: 10 });
    expect(result.fills).toEqual([
      { id: 'fill-2', orderId: 'ord-1', symbol: 'BTCUSDT', side: 'buy', qty: 10, price: 200.1, time: 5_000, realizedPnl: 0 },
    ]);
    expect(result.state.account).toEqual({ startingCash: STARTING_CASH, cash: 97_999, realizedPnl: 0 });
    expect(result.state.positions.BTCUSDT).toEqual({ symbol: 'BTCUSDT', qty: 10, avgPrice: 200.1, openedAt: 5_000, cost: 2_001 });
    expectBalanced(result.state);
  });

  it('fills a sell at the bid, opening a short and crediting cash', () => {
    const book = quotes(quote('BTCUSDT', 199.9, 200.1));
    const result = place(createInitialState(), market('BTCUSDT', 'sell', 10), book);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.order).toMatchObject({ status: 'filled', fillPrice: 199.9 });
    expect(result.state.account.cash).toBe(101_999);
    expect(result.state.positions.BTCUSDT).toMatchObject({ qty: -10, avgPrice: 199.9, cost: -1_999 });
    expectBalanced(result.state);
  });

  it('does not mutate the input state', () => {
    const initial = createInitialState();
    const frozen = JSON.stringify(initial);
    place(initial, market('BTCUSDT', 'buy', 10), quotes(quote('BTCUSDT', 199.9, 200.1)));
    expect(JSON.stringify(initial)).toBe(frozen);
  });

  it('returns validation errors without recording anything', () => {
    const initial = createInitialState();
    const result = place(initial, market('BTCUSDT', 'buy', 1.5), quotes(quote('BTCUSDT', 199.9, 200.1)));
    expect(result).toMatchObject({ ok: false, field: 'qty' });
    expect(result.state).toBe(initial);
    expect(result.ok === false && result.order).toBeUndefined();
  });

  it('refuses an order when the symbol has no quote', () => {
    const initial = createInitialState();
    const result = place(initial, market('BTCUSDT', 'buy', 1), {});
    expect(result).toMatchObject({ ok: false, field: 'symbol' });
    expect(result.state).toBe(initial);
  });

  it('passes tick adjustments through to the caller', () => {
    const result = place(createInitialState(), limit('BTCUSDT', 'buy', 1, 150.004), quotes(quote('BTCUSDT', 199.9, 200.1)));
    expect(result.ok && result.adjustments).toEqual([{ field: 'limitPrice', from: 150.004, to: 150 }]);
    expect(result.ok && result.order.limitPrice).toBe(150);
  });
});

describe('limit orders', () => {
  it('keeps a non-marketable limit buy working, then fills it at the ask once the ask reaches the limit', () => {
    let state = accepted(createInitialState(), limit('BTCUSDT', 'buy', 10, 195), quotes(quote('BTCUSDT', 199.9, 200.1)));
    expect(state.orders[0]).toMatchObject({ status: 'working', limitPrice: 195 });
    expect(state.positions).toEqual({});

    const notYet = processQuotes(state, quotes(quote('BTCUSDT', 195, 195.2)), 2_000);
    expect(notYet.fills).toEqual([]);
    expect(notYet.state).toBe(state);

    const filled = processQuotes(state, quotes(quote('BTCUSDT', 194.5, 194.7)), 3_000);
    state = filled.state;
    expect(filled.fills).toHaveLength(1);
    expect(filled.fills[0]).toMatchObject({ price: 194.7, qty: 10, side: 'buy', time: 3_000 });
    expect(state.orders[0]).toMatchObject({ status: 'filled', fillPrice: 194.7, filledAt: 3_000, updatedAt: 3_000 });
    expect(state.account.cash).toBe(98_053);
  });

  it('fills a marketable limit buy immediately at the ask, not at the limit', () => {
    const result = place(createInitialState(), limit('BTCUSDT', 'buy', 10, 205), quotes(quote('BTCUSDT', 199.9, 200.1)));
    expect(result.ok && result.order).toMatchObject({ status: 'filled', fillPrice: 200.1 });
    expect(result.ok && result.fills).toHaveLength(1);
  });

  it('fills a limit buy exactly at the limit when the ask equals it', () => {
    const result = place(createInitialState(), limit('BTCUSDT', 'buy', 10, 200.1), quotes(quote('BTCUSDT', 199.9, 200.1)));
    expect(result.ok && result.order.fillPrice).toBe(200.1);
  });

  it('keeps a non-marketable limit sell working, then fills it at the bid once the bid reaches the limit', () => {
    let state = accepted(createInitialState(), market('BTCUSDT', 'buy', 10), quotes(quote('BTCUSDT', 199.9, 200.1)));
    state = accepted(state, limit('BTCUSDT', 'sell', 10, 210), quotes(quote('BTCUSDT', 199.9, 200.1)));
    expect(workingOrders(state)).toHaveLength(1);

    expect(processQuotes(state, quotes(quote('BTCUSDT', 209.99, 210.2)), 2_000).fills).toEqual([]);
    const filled = processQuotes(state, quotes(quote('BTCUSDT', 210.5, 210.7)), 3_000);
    expect(filled.fills[0]).toMatchObject({ price: 210.5, side: 'sell', realizedPnl: 104 });
    expect(filled.state.positions).toEqual({});
  });

  it('fills a marketable limit sell immediately at the bid', () => {
    const result = place(createInitialState(), limit('BTCUSDT', 'sell', 10, 150), quotes(quote('BTCUSDT', 199.9, 200.1)));
    expect(result.ok && result.order).toMatchObject({ status: 'filled', fillPrice: 199.9 });
  });
});

describe('stop orders', () => {
  it('keeps a stop buy working until the ask reaches the stop, then fills at the ask', () => {
    const state = accepted(createInitialState(), stop('BTCUSDT', 'buy', 10, 205), quotes(quote('BTCUSDT', 199.9, 200.1)));
    expect(state.orders[0]).toMatchObject({ status: 'working', stopPrice: 205 });
    expect(processQuotes(state, quotes(quote('BTCUSDT', 204.7, 204.9)), 2_000).state).toBe(state);

    const triggered = processQuotes(state, quotes(quote('BTCUSDT', 205.3, 205.5)), 3_000);
    expect(triggered.fills[0]).toMatchObject({ price: 205.5, side: 'buy' });
    expect(triggered.state.positions.BTCUSDT).toMatchObject({ qty: 10, avgPrice: 205.5 });
  });

  it('keeps a stop sell working until the bid falls to the stop, then fills at the bid', () => {
    let state = accepted(createInitialState(), market('BTCUSDT', 'buy', 10), quotes(quote('BTCUSDT', 199.9, 200.1)));
    state = accepted(state, stop('BTCUSDT', 'sell', 10, 190), quotes(quote('BTCUSDT', 199.9, 200.1)));
    expect(processQuotes(state, quotes(quote('BTCUSDT', 190.01, 190.2)), 2_000).state).toBe(state);

    const triggered = processQuotes(state, quotes(quote('BTCUSDT', 189.5, 189.7)), 3_000);
    expect(triggered.fills[0]).toMatchObject({ price: 189.5, side: 'sell', realizedPnl: -106 });
    expect(triggered.state.positions).toEqual({});
    expect(triggered.state.account.realizedPnl).toBe(-106);
  });

  it('fills a stop that is already triggered at placement', () => {
    const buy = place(createInitialState(), stop('BTCUSDT', 'buy', 10, 198), quotes(quote('BTCUSDT', 199.9, 200.1)));
    expect(buy.ok && buy.order).toMatchObject({ status: 'filled', fillPrice: 200.1 });
    const sell = place(createInitialState(), stop('BTCUSDT', 'sell', 10, 201), quotes(quote('BTCUSDT', 199.9, 200.1)));
    expect(sell.ok && sell.order).toMatchObject({ status: 'filled', fillPrice: 199.9 });
  });
});

describe('closed sessions', () => {
  const closed = quotes(quote('BTCUSDT', 199.9, 200.1, false));
  const reopened = quotes(quote('BTCUSDT', 201.9, 202.1, true));

  it('queues a market order placed while closed and fills it when the session opens', () => {
    const queued = place(createInitialState(), market('BTCUSDT', 'buy', 10), closed);
    expect(queued.ok && queued.order.status).toBe('working');
    expect(queued.ok && queued.fills).toEqual([]);
    expect(queued.state.account.cash).toBe(STARTING_CASH);

    const stillClosed = processQuotes(queued.state, closed, 2_000);
    expect(stillClosed.state).toBe(queued.state);

    const opened = processQuotes(queued.state, reopened, 3_000);
    expect(opened.fills[0]).toMatchObject({ price: 202.1, time: 3_000 });
    expect(opened.state.orders[0]).toMatchObject({ status: 'filled', createdAt: 1_000, filledAt: 3_000 });
  });

  it('queues marketable limit and triggered stop orders too', () => {
    let state = accepted(createInitialState(), limit('BTCUSDT', 'buy', 5, 250), closed);
    state = accepted(state, stop('BTCUSDT', 'buy', 5, 150), closed);
    expect(workingOrders(state)).toHaveLength(2);
    const opened = processQuotes(state, reopened, 3_000);
    expect(opened.fills.map((fill) => fill.price)).toEqual([202.1, 202.1]);
    expect(opened.state.positions.BTCUSDT.qty).toBe(10);
  });

  it('still checks buying power at placement while closed', () => {
    const result = place(createInitialState(), market('BTCUSDT', 'buy', 1_000), closed);
    expect(result).toMatchObject({ ok: false, field: 'qty' });
  });
});

describe('position netting and P&L', () => {
  const at = (bid: number, ask: number) => quotes(quote('BTCUSDT', bid, ask));

  it('averages the price of the open quantity as a position grows', () => {
    let state = accepted(createInitialState(), market('BTCUSDT', 'buy', 10), at(99.9, 100));
    state = accepted(state, market('BTCUSDT', 'buy', 30), at(109.9, 110), 2_000);
    expect(state.positions.BTCUSDT).toEqual({ symbol: 'BTCUSDT', qty: 40, avgPrice: 107.5, openedAt: 1_000, cost: 4_300 });
    expect(state.account.realizedPnl).toBe(0);
    expect(state.fills.every((fill) => fill.realizedPnl === 0)).toBe(true);
  });

  it('books realised P&L on a reduction and leaves the average price alone', () => {
    let state = accepted(createInitialState(), market('BTCUSDT', 'buy', 10), at(99.9, 100));
    state = accepted(state, market('BTCUSDT', 'buy', 10), at(109.9, 110));
    const sold = place(state, market('BTCUSDT', 'sell', 5), at(120, 120.1), 3_000);
    expect(sold.ok && sold.fills[0].realizedPnl).toBe(75);
    expect(sold.state.positions.BTCUSDT).toEqual({ symbol: 'BTCUSDT', qty: 15, avgPrice: 105, openedAt: 1_000, cost: 1_575 });
    expect(sold.state.account).toMatchObject({ realizedPnl: 75, cash: 100_000 - 1_000 - 1_100 + 600 });
    expectBalanced(sold.state);
  });

  it('removes the position on a full close', () => {
    let state = accepted(createInitialState(), market('BTCUSDT', 'buy', 10), at(99.9, 100));
    state = accepted(state, market('BTCUSDT', 'sell', 10), at(95, 95.1));
    expect(state.positions).toEqual({});
    expect(state.account).toEqual({ startingCash: STARTING_CASH, cash: 99_950, realizedPnl: -50 });
  });

  it('reduces a short with a buy and realises the short-side P&L', () => {
    let state = accepted(createInitialState(), market('BTCUSDT', 'sell', 10), at(100, 100.1));
    const covered = place(state, market('BTCUSDT', 'buy', 4), at(89.9, 90), 2_000);
    state = covered.state;
    expect(covered.ok && covered.fills[0].realizedPnl).toBe(40);
    expect(state.positions.BTCUSDT).toMatchObject({ qty: -6, avgPrice: 100, cost: -600 });
    state = accepted(state, market('BTCUSDT', 'buy', 6), at(104.9, 105), 3_000);
    expect(state.positions).toEqual({});
    expect(state.account.realizedPnl).toBe(10);
    expect(state.account.cash).toBe(100_010);
  });

  it('flips a long through zero: closes it, then opens the remainder short at the fill price', () => {
    let state = accepted(createInitialState(), market('BTCUSDT', 'buy', 10), at(99.9, 100));
    const flipped = place(state, market('BTCUSDT', 'sell', 25), at(110, 110.1), 9_000);
    state = flipped.state;
    expect(flipped.ok && flipped.fills).toHaveLength(1);
    expect(flipped.ok && flipped.fills[0]).toMatchObject({ qty: 25, price: 110, realizedPnl: 100 });
    expect(state.positions.BTCUSDT).toEqual({ symbol: 'BTCUSDT', qty: -15, avgPrice: 110, openedAt: 9_000, cost: -1_650 });
    expect(state.account.cash).toBe(100_000 - 1_000 + 2_750);
    expectBalanced(state);
  });

  it('flips a short through zero with a buy', () => {
    let state = accepted(createInitialState(), market('BTCUSDT', 'sell', 10), at(100, 100.1));
    state = accepted(state, market('BTCUSDT', 'buy', 14), at(89.9, 90), 7_000);
    expect(state.positions.BTCUSDT).toEqual({ symbol: 'BTCUSDT', qty: 4, avgPrice: 90, openedAt: 7_000, cost: 360 });
    expect(state.account.realizedPnl).toBe(100);
    expectBalanced(state);
  });

  it('keeps positions in different symbols separate', () => {
    const book = quotes(quote('BTCUSDT', 99.9, 100), quote('ETHUSDT', 399.9, 400));
    let state = accepted(createInitialState(), market('BTCUSDT', 'buy', 10), book);
    state = accepted(state, market('ETHUSDT', 'sell', 5), book);
    expect(Object.keys(state.positions).sort()).toEqual(['BTCUSDT', 'ETHUSDT']);
    expect(state.positions.ETHUSDT.qty).toBe(-5);
  });

  it('applyFill appends the fill and leaves orders untouched', () => {
    const initial = createInitialState();
    const { state, fill } = applyFill(initial, { orderId: 'manual', symbol: 'BTCUSDT', side: 'buy', qty: 3, price: 50, time: 42 });
    expect(fill).toEqual({ id: 'fill-1', orderId: 'manual', symbol: 'BTCUSDT', side: 'buy', qty: 3, price: 50, time: 42, realizedPnl: 0 });
    expect(state.fills).toEqual([fill]);
    expect(state.orders).toEqual([]);
    expect(state.seq).toBe(1);
    expect(initial.fills).toEqual([]);
  });
});

describe('valuation', () => {
  it('marks longs at the bid and shorts at the ask', () => {
    const long = { symbol: 'BTCUSDT', qty: 10, avgPrice: 100, openedAt: 0, cost: 1_000 };
    const short = { symbol: 'BTCUSDT', qty: -10, avgPrice: 100, openedAt: 0, cost: -1_000 };
    const book = quote('BTCUSDT', 104.9, 105.1);
    expect(positionPnl(long, book)).toEqual({ mark: 104.9, marketValue: 1_049, unrealizedPnl: 49, unrealizedPct: 4.9 });
    expect(positionPnl(short, book)).toEqual({ mark: 105.1, marketValue: -1_051, unrealizedPnl: -51, unrealizedPct: -5.1 });
  });

  it('falls back to the last price, and carries a position at cost when there is no quote', () => {
    const long = { symbol: 'BTCUSDT', qty: 10, avgPrice: 100, openedAt: 0, cost: 1_000 };
    expect(positionPnl(long, { ...quote('BTCUSDT', 0, 0), price: 103 }).mark).toBe(103);
    expect(positionPnl(long, undefined)).toEqual({ mark: 100, marketValue: 1_000, unrealizedPnl: 0, unrealizedPct: 0 });
    expect(positionPnl(long, null).unrealizedPnl).toBe(0);
  });

  it('summarises a flat account', () => {
    expect(accountSummary(createInitialState(), {})).toEqual({
      equity: 100_000,
      cash: 100_000,
      buyingPower: 100_000,
      grossExposure: 0,
      unrealizedPnl: 0,
      realizedPnl: 0,
      returnPct: 0,
    });
  });

  it('computes equity, exposure and buying power for a long and a short together', () => {
    const entry = quotes(quote('BTCUSDT', 100, 100), quote('ETHUSDT', 400, 400));
    let state = accepted(createInitialState(), market('BTCUSDT', 'buy', 100), entry);
    state = accepted(state, market('ETHUSDT', 'sell', 50), entry);
    expect(state.account.cash).toBe(110_000);

    const later = quotes(quote('BTCUSDT', 110, 110.2), quote('ETHUSDT', 389.8, 390));
    const summary = accountSummary(state, later);
    expect(summary).toMatchObject({
      cash: 110_000,
      equity: 110_000 + 11_000 - 19_500,
      grossExposure: 11_000 + 19_500,
      unrealizedPnl: 1_000 + 500,
      realizedPnl: 0,
      buyingPower: 101_500 - 30_500,
    });
    expect(summary.returnPct).toBeCloseTo(1.5, 10);
    expect('dayPnl' in summary).toBe(false);
  });

  it('never reports negative buying power', () => {
    const state = accepted(createInitialState(), market('BTCUSDT', 'buy', 999), quotes(quote('BTCUSDT', 100, 100)));
    const crashed = accountSummary(state, quotes(quote('BTCUSDT', 10, 10.1)));
    expect(crashed.equity).toBe(100_000 - 99_900 + 9_990);
    expect(crashed.buyingPower).toBe(100);
    const short = accepted(createInitialState(), market('BTCUSDT', 'sell', 999), quotes(quote('BTCUSDT', 100, 100)));
    expect(accountSummary(short, quotes(quote('BTCUSDT', 300, 300))).buyingPower).toBe(0);
  });
});

describe('buying power', () => {
  it('measures the exposure an order adds', () => {
    expect(exposureIncrease(0, 'buy', 10)).toBe(10);
    expect(exposureIncrease(5, 'buy', 10)).toBe(10);
    expect(exposureIncrease(-5, 'sell', 10)).toBe(10);
    expect(exposureIncrease(10, 'sell', 4)).toBe(0);
    expect(exposureIncrease(10, 'sell', 10)).toBe(0);
    expect(exposureIncrease(10, 'sell', 25)).toBe(15);
    expect(exposureIncrease(-10, 'buy', 12)).toBe(2);
    expect(exposureIncrease(-0.3, 'buy', 0.1 + 0.2)).toBe(0);
  });

  it('rejects at placement and records the rejected order', () => {
    const initial = createInitialState();
    const result = place(initial, market('BTCUSDT', 'buy', 600), quotes(quote('BTCUSDT', 199.9, 200)), 4_000);
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.field).toBe('qty');
    expect(result.message).toBe('Not enough buying power: this order needs $120,000.00 but only $100,000.00 is available.');
    expect(result.order).toMatchObject({ id: 'ord-1', status: 'rejected', rejectReason: result.message, createdAt: 4_000 });
    expect(result.state.orders).toEqual([result.order]);
    expect(result.state.account).toEqual(initial.account);
    expect(result.state.positions).toEqual({});
    expect(result.state.fills).toEqual([]);
  });

  it('accepts an order that uses buying power exactly', () => {
    const result = place(createInitialState(), market('BTCUSDT', 'buy', 500), quotes(quote('BTCUSDT', 199.9, 200)));
    expect(result.ok && result.order.status).toBe('filled');
    expect(result.state.account.cash).toBe(0);
  });

  it('uses the limit / stop price to estimate working orders at placement', () => {
    const book = quotes(quote('BTCUSDT', 199.9, 200));
    expect(place(createInitialState(), limit('BTCUSDT', 'buy', 1_000, 100), book)).toMatchObject({ ok: true });
    expect(place(createInitialState(), limit('BTCUSDT', 'buy', 1_001, 100), book)).toMatchObject({ ok: false, field: 'qty' });
    expect(place(createInitialState(), stop('BTCUSDT', 'buy', 400, 251), book)).toMatchObject({ ok: false, field: 'qty' });
  });

  it('checks an order that executes at once at its fill price, not at its limit or stop price', () => {
    const book = quotes(quote('BTCUSDT', 199.9, 200));
    const ctx = { symbol: BTCUSDT, quotes: book };
    // 500 shares cost exactly the 100,000 available at the ask, although the limit is higher.
    expect(previewOrder(createInitialState(), limit('BTCUSDT', 'buy', 500, 210), ctx)).toMatchObject({
      ok: true,
      estimatedPrice: 200,
      estimatedValue: 100_000,
    });
    const generous = place(createInitialState(), limit('BTCUSDT', 'buy', 500, 210), book);
    expect(generous.ok && generous.order.fillPrice).toBe(200);
    expect(generous.state.account.cash).toBe(0);

    // A stop buy that is already triggered fills at the ask, above its stop, and is judged there.
    expect(previewOrder(createInitialState(), stop('BTCUSDT', 'buy', 500, 190), ctx)).toMatchObject({ ok: true, estimatedPrice: 200 });
    const tooBig = place(createInitialState(), stop('BTCUSDT', 'buy', 510, 190), book);
    expect(tooBig).toMatchObject({ ok: false, field: 'qty' });
    if (!tooBig.ok) expect(tooBig.message).toContain('$102,000.00');

    // While the session is closed nothing executes, so the limit price is the estimate again.
    const closed = quotes(quote('BTCUSDT', 199.9, 200, false));
    expect(place(createInitialState(), limit('BTCUSDT', 'buy', 500, 210), closed)).toMatchObject({ ok: false, field: 'qty' });
    expect(place(createInitialState(), limit('BTCUSDT', 'buy', 476, 210), closed)).toMatchObject({ ok: true });
  });

  it('re-checks at fill and rejects an order the account can no longer afford', () => {
    const book = quotes(quote('BTCUSDT', 201, 201.2));
    let state = accepted(createInitialState(), limit('BTCUSDT', 'buy', 400, 200), book);
    state = accepted(state, limit('BTCUSDT', 'buy', 400, 200), book, 1_001);
    expect(workingOrders(state)).toHaveLength(2);

    const result = processQuotes(state, quotes(quote('BTCUSDT', 198.98, 199)), 6_000);
    expect(result.fills).toHaveLength(1);
    expect(result.fills[0].orderId).toBe('ord-1');
    expect(result.rejected).toHaveLength(1);
    expect(result.rejected[0]).toMatchObject({ id: 'ord-2', status: 'rejected', updatedAt: 6_000 });
    expect(result.rejected[0].rejectReason).toMatch(/^Not enough buying power/);
    expect(result.state.orders.map((order) => order.status)).toEqual(['filled', 'rejected']);
    expect(result.state.positions.BTCUSDT.qty).toBe(400);
    expect(result.state.account.cash).toBe(100_000 - 79_600);
    expectBalanced(result.state);
  });

  it('always allows orders that only reduce or close a position', () => {
    const entry = quotes(quote('BTCUSDT', 199.9, 200));
    let state = accepted(createInitialState(), market('BTCUSDT', 'buy', 500), entry);
    const crashed = quotes(quote('BTCUSDT', 50, 50.1));
    expect(accountSummary(state, crashed).buyingPower).toBe(0);
    state = accepted(state, market('BTCUSDT', 'sell', 200), crashed);
    state = accepted(state, market('BTCUSDT', 'sell', 300), crashed);
    expect(state.positions).toEqual({});

    let short = accepted(createInitialState(), market('BTCUSDT', 'sell', 500), quotes(quote('BTCUSDT', 200, 200.1)));
    const squeezed = quotes(quote('BTCUSDT', 399.9, 400));
    expect(accountSummary(short, squeezed).buyingPower).toBe(0);
    short = accepted(short, market('BTCUSDT', 'buy', 500), squeezed);
    expect(short.positions).toEqual({});
    expect(short.account.cash).toBe(0);
  });

  it('counts the exposure released by the closing part of an order that crosses zero', () => {
    const book = quotes(quote('BTCUSDT', 200, 200));
    const long = accepted(createInitialState(), market('BTCUSDT', 'buy', 400), book);
    expect(accountSummary(long, book).buyingPower).toBe(20_000);

    const flipped = place(long, market('BTCUSDT', 'sell', 800), book);
    expect(flipped.ok && flipped.state.positions.BTCUSDT.qty).toBe(-400);

    const tooFar = place(long, market('BTCUSDT', 'sell', 1_000), book);
    expect(tooFar).toMatchObject({ ok: false, field: 'qty' });
    expect(tooFar.state.positions.BTCUSDT.qty).toBe(400);
  });

  it('re-checks a second closing order that would now flip the position', () => {
    const book = quotes(quote('BTCUSDT', 200, 200));
    let state = accepted(createInitialState(), market('BTCUSDT', 'buy', 400), book);
    state = accepted(state, limit('BTCUSDT', 'sell', 400, 250), book);
    state = accepted(state, limit('BTCUSDT', 'sell', 400, 250), book);
    const rallied = processQuotes(state, quotes(quote('BTCUSDT', 260, 260.1)), 2_000);
    expect(rallied.fills).toHaveLength(2);
    expect(rallied.state.positions.BTCUSDT.qty).toBe(-400);

    // A third "closing" order passes at placement (it is no larger than the long) but by the
    // time it fills the account is already short 400 and cannot afford 400 more.
    const third = accepted(state, limit('BTCUSDT', 'sell', 400, 250), book);
    expect(workingOrders(third)).toHaveLength(3);
    const overdone = processQuotes(third, quotes(quote('BTCUSDT', 250, 250.1)), 2_000);
    expect(overdone.fills).toHaveLength(2);
    expect(overdone.rejected.map((order) => order.id)).toEqual([third.orders[third.orders.length - 1].id]);
    expect(overdone.state.positions.BTCUSDT.qty).toBe(-400);
    expectBalanced(overdone.state);
  });

  it('previewOrder reports the estimate without changing anything', () => {
    const state = createInitialState();
    const book = quotes(quote('BTCUSDT', 199.9, 200));
    expect(previewOrder(state, market('btcusdt', 'buy', 10), { symbol: BTCUSDT, quotes: book })).toEqual({
      ok: true,
      draft: { symbol: 'BTCUSDT', side: 'buy', type: 'market', qty: 10 },
      adjustments: [],
      estimatedPrice: 200,
      estimatedValue: 2_000,
      increasesExposureBy: 10,
      buyingPower: 100_000,
    });
    expect(previewOrder(state, market('BTCUSDT', 'sell', 10), { symbol: BTCUSDT, quotes: book })).toMatchObject({ estimatedPrice: 199.9 });
    expect(previewOrder(state, limit('BTCUSDT', 'buy', 10, 150), { symbol: BTCUSDT, quotes: book })).toMatchObject({ estimatedPrice: 150 });
    expect(previewOrder(state, market('BTCUSDT', 'buy', 600), { symbol: BTCUSDT, quotes: book })).toMatchObject({ ok: false, field: 'qty' });
    expect(previewOrder(state, market('BTCUSDT', 'buy', 0), { symbol: BTCUSDT, quotes: book })).toMatchObject({ ok: false, field: 'qty' });
    expect(previewOrder(state, market('BTCUSDT', 'buy', 1), { symbol: BTCUSDT, quotes: {} })).toMatchObject({ ok: false, field: 'symbol' });
    expect(state).toEqual(createInitialState());
  });
});

describe('rounding hygiene', () => {
  it('keeps fractional quantities exact and removes a fully closed position', () => {
    const book = quotes(quote('AVAXUSDT', 64_999, 65_000));
    let state = accepted(createInitialState(), market('AVAXUSDT', 'buy', 0.1), book);
    state = accepted(state, market('AVAXUSDT', 'buy', 0.2), book);
    expect(state.positions.AVAXUSDT.qty).toBe(0.3);
    state = accepted(state, market('AVAXUSDT', 'sell', 0.1), book);
    expect(state.positions.AVAXUSDT.qty).toBe(0.2);
    state = accepted(state, market('AVAXUSDT', 'sell', 0.2), book);
    expect(state.positions).toEqual({});
    expectBalanced(state);
  });

  it('keeps cash and P&L in whole cents for sub-cent notionals', () => {
    const book = quotes(quote('AVAXUSDT', 67_123.4, 67_123.45));
    let state = accepted(createInitialState(), market('AVAXUSDT', 'buy', 0.0003), book);
    expect(state.account.cash).toBe(99_979.86);
    expect(state.positions.AVAXUSDT).toMatchObject({ qty: 0.0003, avgPrice: 67_123.45, cost: 20.14 });
    state = accepted(state, market('AVAXUSDT', 'sell', 0.0001), book);
    state = accepted(state, market('AVAXUSDT', 'sell', 0.0002), book);
    expect(state.positions).toEqual({});
    expect(state.account.cash).toBe(roundMoney(state.account.cash));
    expect(state.account.realizedPnl).toBe(roundMoney(state.account.cash - STARTING_CASH));
    expectBalanced(state);
  });

  it('does not accumulate float drift over many small trades', () => {
    const book = quotes(quote('DOGEUSDT', 1.08344, 1.08345));
    let state = createInitialState();
    for (let i = 0; i < 30; i += 1) state = accepted(state, market('DOGEUSDT', 'buy', 7), book);
    expect(state.positions.DOGEUSDT.qty).toBe(210);
    expect(state.positions.DOGEUSDT.avgPrice).toBe(1.08345);
    expect(state.account.cash).toBe(roundMoney(state.account.cash));
    expect(String(state.account.cash).split('.')[1]?.length ?? 0).toBeLessThanOrEqual(2);
    for (let i = 0; i < 30; i += 1) state = accepted(state, market('DOGEUSDT', 'sell', 7), book);
    expect(state.positions).toEqual({});
    expectBalanced(state);
  });

  it('keeps the weighted average free of float noise', () => {
    const book = quotes(quote('AVAXUSDT', 99.99, 100));
    let state = accepted(createInitialState(), market('AVAXUSDT', 'buy', 0.1), book);
    state = accepted(state, market('AVAXUSDT', 'buy', 0.2), book);
    expect(state.positions.AVAXUSDT.avgPrice).toBe(100);
  });
});

describe('cancelling', () => {
  const book = quotes(quote('BTCUSDT', 199.9, 200.1), quote('ETHUSDT', 399.9, 400.1));

  it('cancels a working order, which then never fills', () => {
    const state = accepted(createInitialState(), limit('BTCUSDT', 'buy', 10, 190), book);
    const result = cancelOrder(state, 'ord-1', 8_000);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.order).toMatchObject({ status: 'cancelled', updatedAt: 8_000, createdAt: 1_000 });
    expect(state.orders[0].status).toBe('working');
    const later = processQuotes(result.state, quotes(quote('BTCUSDT', 100, 100.1)), 9_000);
    expect(later.fills).toEqual([]);
    expect(later.state).toBe(result.state);
  });

  it('refuses to cancel an unknown, filled, cancelled or rejected order', () => {
    let state = accepted(createInitialState(), market('BTCUSDT', 'buy', 1), book);
    expect(cancelOrder(state, 'nope', 1)).toMatchObject({ ok: false, message: 'That order no longer exists.' });
    const filled = cancelOrder(state, 'ord-1', 1);
    expect(filled).toMatchObject({ ok: false, message: 'That order is already filled and cannot be cancelled.' });
    expect(filled.state).toBe(state);

    state = accepted(state, limit('BTCUSDT', 'buy', 1, 150), book);
    const working = state.orders[state.orders.length - 1].id;
    const once = cancelOrder(state, working, 2);
    expect(once.ok).toBe(true);
    expect(cancelOrder(once.state, working, 3)).toMatchObject({ ok: false });

    const rejected = place(createInitialState(), market('BTCUSDT', 'buy', 10_000), book);
    expect(cancelOrder(rejected.state, 'ord-1', 4)).toMatchObject({ ok: false });
  });

  it('cancels all working orders, or only those of one symbol', () => {
    let state = accepted(createInitialState(), limit('BTCUSDT', 'buy', 1, 150), book);
    state = accepted(state, limit('ETHUSDT', 'buy', 1, 300), book);
    state = accepted(state, limit('BTCUSDT', 'sell', 1, 250), book);
    state = accepted(state, market('BTCUSDT', 'buy', 1), book);

    const onlyApple = cancelAllOrders(state, 5_000, 'BTCUSDT');
    expect(onlyApple.cancelled.map((order) => order.id)).toEqual(['ord-1', 'ord-3']);
    expect(workingOrders(onlyApple.state).map((order) => order.symbol)).toEqual(['ETHUSDT']);

    const everything = cancelAllOrders(state, 5_000);
    expect(everything.cancelled).toHaveLength(3);
    expect(workingOrders(everything.state)).toEqual([]);
    expect(everything.state.orders.find((order) => order.status === 'filled')).toBeDefined();

    const nothing = cancelAllOrders(everything.state, 6_000);
    expect(nothing.cancelled).toEqual([]);
    expect(nothing.state).toBe(everything.state);
  });
});

describe('processQuotes', () => {
  it('returns the same state when there is nothing to do', () => {
    const empty = createInitialState();
    expect(processQuotes(empty, quotes(quote('BTCUSDT', 1, 2)), 1).state).toBe(empty);
    const state = accepted(empty, limit('BTCUSDT', 'buy', 1, 150), quotes(quote('BTCUSDT', 199.9, 200.1)));
    expect(processQuotes(state, {}, 2)).toEqual({ state, fills: [], rejected: [] });
    expect(processQuotes(state, quotes(quote('ETHUSDT', 1, 2)), 2).state).toBe(state);
  });

  it('processes working orders oldest first, each against the state the previous one left', () => {
    const closed = quotes(quote('BTCUSDT', 200, 200, false));
    let state = accepted(createInitialState(), market('BTCUSDT', 'buy', 300), closed, 1_000);
    state = accepted(state, market('BTCUSDT', 'buy', 300), closed, 1_001);
    state = accepted(state, market('BTCUSDT', 'sell', 100), closed, 1_002);

    const result = processQuotes(state, quotes(quote('BTCUSDT', 200, 200)), 5_000);
    // 1st buy fills (60k). 2nd buy needs 60k but only 40k is left: rejected. The sell then reduces the long.
    expect(result.state.orders.map((order) => order.status)).toEqual(['filled', 'rejected', 'filled']);
    expect(result.fills.map((fill) => [fill.side, fill.qty])).toEqual([
      ['buy', 300],
      ['sell', 100],
    ]);
    expect(result.state.positions.BTCUSDT.qty).toBe(200);
    expect(result.rejected.map((order) => order.id)).toEqual(['ord-2']);
  });

  it('fills orders in several symbols in one pass and ignores symbols without a quote', () => {
    const closed = quotes(quote('BTCUSDT', 200, 200, false), quote('ETHUSDT', 400, 400, false), quote('SOLUSDT', 120, 120, false));
    let state = accepted(createInitialState(), market('BTCUSDT', 'buy', 10), closed);
    state = accepted(state, market('ETHUSDT', 'buy', 10), closed);
    state = accepted(state, market('SOLUSDT', 'buy', 10), closed);
    const result = processQuotes(state, quotes(quote('BTCUSDT', 200, 200), quote('ETHUSDT', 400, 400)), 2_000);
    expect(result.fills.map((fill) => fill.symbol)).toEqual(['BTCUSDT', 'ETHUSDT']);
    expect(workingOrders(result.state).map((order) => order.symbol)).toEqual(['SOLUSDT']);
  });
});

describe('limits and history caps', () => {
  const book = quotes(quote('BTCUSDT', 100, 100));

  it('accepts at most 50 working orders', () => {
    let state = createInitialState();
    for (let i = 0; i < MAX_WORKING_ORDERS; i += 1) state = accepted(state, limit('BTCUSDT', 'buy', 1, 50), book);
    expect(workingOrders(state)).toHaveLength(MAX_WORKING_ORDERS);
    const overflow = place(state, limit('BTCUSDT', 'buy', 1, 50), book);
    expect(overflow).toMatchObject({ ok: false, field: 'order' });
    expect(overflow.state).toBe(state);

    const freed = cancelOrder(state, 'ord-1', 2_000);
    expect(place(freed.state, limit('BTCUSDT', 'buy', 1, 50), book).ok).toBe(true);
  });

  it('applies the working-order limit only to orders that would have to wait', () => {
    let state = createInitialState();
    for (let i = 0; i < MAX_WORKING_ORDERS; i += 1) state = accepted(state, limit('BTCUSDT', 'buy', 1, 50), book);
    const ctx = { symbol: BTCUSDT, quotes: book };

    // Orders that execute at once never become working, so the limit does not concern them.
    expect(previewOrder(state, market('BTCUSDT', 'buy', 10), ctx)).toMatchObject({ ok: true });
    const bought = place(state, market('BTCUSDT', 'buy', 10), book);
    expect(bought.ok && bought.order.status).toBe('filled');
    const sold = place(bought.state, limit('BTCUSDT', 'sell', 10, 90), book);
    expect(sold.ok && sold.order.status).toBe('filled');
    expect(sold.state.positions).toEqual({});
    expect(workingOrders(sold.state)).toHaveLength(MAX_WORKING_ORDERS);

    // Orders that would wait are refused: a resting stop, and a market order in a closed session.
    expect(previewOrder(state, stop('BTCUSDT', 'buy', 10, 150), ctx)).toMatchObject({ ok: false, field: 'order' });
    const closed = quotes(quote('BTCUSDT', 100, 100, false));
    const queued = place(state, market('BTCUSDT', 'buy', 10), closed);
    expect(queued).toMatchObject({ ok: false, field: 'order' });
    expect(queued.state).toBe(state);
  });

  it('caps fills and orders at 500, dropping the oldest non-working orders first', () => {
    let state = createInitialState();
    for (let i = 0; i < 10; i += 1) state = accepted(state, limit('BTCUSDT', 'buy', 1, 50), book, i);
    const keptWorking = workingOrders(state).map((order) => order.id);
    for (let i = 0; i < 600; i += 1) {
      state = accepted(state, market('BTCUSDT', i % 2 === 0 ? 'buy' : 'sell', 1), book, 1_000 + i);
    }
    expect(state.orders).toHaveLength(MAX_ORDER_HISTORY);
    expect(state.fills).toHaveLength(MAX_FILL_HISTORY);
    expect(workingOrders(state).map((order) => order.id)).toEqual(keptWorking);
    expect(state.fills[state.fills.length - 1].time).toBe(1_599);
    expect(state.fills[0].time).toBe(1_100);
    expect(state.orders[state.orders.length - 1].createdAt).toBe(1_599);
    const ids = new Set([...state.orders.map((order) => order.id), ...state.fills.map((fill) => fill.id)]);
    expect(ids.size).toBe(state.orders.length + state.fills.length);
    expectBalanced(state);
  });

  it('trimHistory is a no-op below the caps', () => {
    const state = accepted(createInitialState(), market('BTCUSDT', 'buy', 1), book);
    expect(trimHistory(state)).toBe(state);
  });

  it('caps rejected orders as well', () => {
    let state = createInitialState();
    for (let i = 0; i < 520; i += 1) state = place(state, market('BTCUSDT', 'buy', 5_000), book, i).state;
    expect(state.orders).toHaveLength(MAX_ORDER_HISTORY);
    expect(state.orders.every((order) => order.status === 'rejected')).toBe(true);
    expect(state.orders[0].createdAt).toBe(20);
  });
});

describe('TRADING_RULES', () => {
  it('is a list of complete sentences that states the key simplifications', () => {
    expect(TRADING_RULES.length).toBeGreaterThan(8);
    for (const rule of TRADING_RULES) expect(rule).toMatch(/^[A-Z].*\.$/);
    const text = TRADING_RULES.join(' ');
    expect(text).toMatch(/paper trading/i);
    expect(text).toMatch(/Binance/);
    expect(text).toMatch(/no real money/i);
    expect(text).toMatch(/US dollars/);
    expect(text).toMatch(/no fees/i);
    expect(text).not.toMatch(/delayed|Yahoo|Indices/);
  });
});

describe('randomised bookkeeping invariant', () => {
  /** Small deterministic PRNG so failures are reproducible. */
  function mulberry32(seed: number): () => number {
    let a = seed >>> 0;
    return () => {
      a = (a + 0x6d2b79f5) >>> 0;
      let t = a;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  const traded = [BTCUSDT, BTC, EUR, SYMBOLS.LINKUSDT];

  function decimals(value: number): number {
    const text = String(value);
    if (text.includes('e-')) return Number(text.split('e-')[1]);
    return text.split('.')[1]?.length ?? 0;
  }

  it.each([1, 7, 20260101, 987654321])('keeps the books balanced to the cent (seed %i)', (seed) => {
    const random = mulberry32(seed);
    const mids: Record<string, number> = { BTCUSDT: 200, AVAXUSDT: 65_000, DOGEUSDT: 1.085, LINKUSDT: 151.25 };
    const open: Record<string, boolean> = { BTCUSDT: true, AVAXUSDT: true, DOGEUSDT: true, LINKUSDT: true };
    let state = createInitialState();
    let realizedFromFills = 0;
    let fillsSeen = 0;
    let rejections = 0;

    const book = (): QuoteMap => {
      const out: Record<string, Quote> = {};
      for (const symbol of traded) {
        const mid = mids[symbol.symbol];
        const spread = Math.max(symbol.minTick, mid * 0.0004);
        out[symbol.symbol] = quote(
          symbol.symbol,
          alignToTick(mid - spread / 2, symbol),
          alignToTick(mid + spread / 2, symbol),
          open[symbol.symbol],
        );
      }
      return out;
    };

    const track = (fills: readonly { realizedPnl: number }[]): void => {
      for (const fill of fills) {
        realizedFromFills = roundMoney(realizedFromFills + fill.realizedPnl);
        fillsSeen += 1;
      }
    };

    for (let step = 0; step < 700; step += 1) {
      // Move the market, sometimes violently, and sometimes close / reopen a session.
      for (const symbol of traded) {
        const shock = random() < 0.03 ? 0.2 : 0.01;
        mids[symbol.symbol] = Math.max(symbol.minTick * 50, mids[symbol.symbol] * (1 + (random() - 0.5) * shock));
        if (random() < 0.05) open[symbol.symbol] = !open[symbol.symbol];
      }
      const now = 10_000 + step * 1_000;
      const current = book();

      const processed = processQuotes(state, current, now);
      state = processed.state;
      track(processed.fills);
      rejections += processed.rejected.length;

      const action = random();
      if (action < 0.75) {
        const symbol = traded[Math.floor(random() * traded.length)];
        const mid = mids[symbol.symbol];
        const budget = random() < 0.1 ? 150_000 : 30_000 * random();
        const qty = Math.max(10 ** -symbol.qtyPrecision, roundTo(budget / mid, symbol.qtyPrecision));
        const side = random() < 0.5 ? 'buy' : 'sell';
        const kind = random();
        const offset = 1 + (random() - 0.5) * 0.04;
        const draft: OrderDraft =
          kind < 0.5
            ? { symbol: symbol.symbol, side, type: 'market', qty }
            : kind < 0.8
              ? { symbol: symbol.symbol, side, type: 'limit', qty, limitPrice: mid * offset }
              : { symbol: symbol.symbol, side, type: 'stop', qty, stopPrice: mid * offset };
        const result = placeOrder(state, draft, { symbol, quotes: current, now });
        state = result.state;
        if (result.ok) track(result.fills);
        else if (result.order) rejections += 1;
      } else if (action < 0.85) {
        const working = workingOrders(state);
        if (working.length > 0) {
          state = cancelOrder(state, working[Math.floor(random() * working.length)].id, now).state;
        }
      } else if (action < 0.88) {
        state = cancelAllOrders(state, now).state;
      }

      // --- Invariants, checked after every step ---
      const { cash, realizedPnl, startingCash } = state.account;
      const positions = Object.values(state.positions);
      const costs = positions.reduce((sum, position) => roundMoney(sum + position.cost), 0);
      expect(cash).toBe(roundMoney(cash));
      expect(realizedPnl).toBe(roundMoney(realizedPnl));
      expect(cash).toBe(roundMoney(startingCash + realizedPnl - costs));
      expect(realizedPnl).toBe(realizedFromFills);

      const summary = accountSummary(state, current);
      expect(summary.equity).toBe(roundMoney(startingCash + realizedPnl + summary.unrealizedPnl));
      expect(summary.buyingPower).toBeGreaterThanOrEqual(0);
      expect(summary.buyingPower).toBe(Math.max(0, roundMoney(summary.equity - summary.grossExposure)));

      for (const position of positions) {
        const precision = SYMBOLS[position.symbol].qtyPrecision;
        expect(position.qty).not.toBe(0);
        expect(roundTo(position.qty, precision)).toBe(position.qty);
        expect(decimals(position.qty)).toBeLessThanOrEqual(precision);
        expect(position.cost).toBe(roundMoney(position.cost));
        expect(Math.sign(position.cost)).toBe(Math.sign(position.qty));
        expect(position.avgPrice).toBeGreaterThan(0);
        // The cost ledger and qty * avgPrice describe the same amount, up to cent rounding per fill.
        expect(Math.abs(position.cost - position.qty * position.avgPrice)).toBeLessThan(0.5);
      }
      expect(workingOrders(state).length).toBeLessThanOrEqual(MAX_WORKING_ORDERS);
      expect(state.orders.length).toBeLessThanOrEqual(MAX_ORDER_HISTORY);
      expect(state.fills.length).toBeLessThanOrEqual(MAX_FILL_HISTORY);
    }

    // The run must actually have exercised the engine.
    expect(fillsSeen).toBeGreaterThan(100);
    expect(rejections).toBeGreaterThan(0);
  });
});
