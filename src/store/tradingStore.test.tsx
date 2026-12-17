import { act, render } from '@testing-library/react';
import { QUOTE_TICK_MS, resetQuoteService } from './quotes';
import { fakeMarket, makeQuote } from './testing/fakeData';
import type { AccountSummary, Fill, OrderDraft } from './trading/types';
import type { PositionRow } from './tradingHooks';
import { useAccountSummary, usePositionRows } from './tradingHooks';
import type { OrderEvent } from './tradingStore';
import {
  onFill,
  onOrderEvent,
  resetTradingStore,
  selectFills,
  selectOrderHistory,
  selectPositions,
  selectTradedSymbols,
  selectWorkingOrders,
  toTradingState,
  useTradingStore,
} from './tradingStore';

vi.mock('../data', async () => (await import('./testing/fakeData')).fakeDataModule);

const NOW = Date.parse('2026-03-02T15:00:00Z');
const store = () => useTradingStore.getState();

const market = (symbol: string, side: 'buy' | 'sell', qty: number): OrderDraft => ({ symbol, side, type: 'market', qty });
const limit = (symbol: string, side: 'buy' | 'sell', qty: number, limitPrice: number): OrderDraft => ({
  symbol,
  side,
  type: 'limit',
  qty,
  limitPrice,
});

let fills: Fill[] = [];
let events: OrderEvent[] = [];
let unsubscribers: (() => void)[] = [];

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(NOW);
  localStorage.clear();
  fakeMarket.reset();
  resetQuoteService();
  resetTradingStore();
  fills = [];
  events = [];
  unsubscribers = [onFill((fill) => fills.push(fill)), onOrderEvent((event) => events.push(event))];
});

afterEach(() => {
  for (const unsubscribe of unsubscribers) unsubscribe();
  resetQuoteService();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('placeOrder', () => {
  it('fills a market order at the current quote and emits the fill', () => {
    const result = store().placeOrder(market('btcusdt', 'buy', 10));
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.order).toMatchObject({ symbol: 'BTCUSDT', status: 'filled', fillPrice: 200.01, createdAt: NOW, filledAt: NOW });
    expect(result.fills).toHaveLength(1);
    expect(result.adjustments).toEqual([]);
    expect(store().account.cash).toBe(97_999.9);
    expect(store().positions.BTCUSDT).toMatchObject({ qty: 10, avgPrice: 200.01 });
    expect(fills).toEqual(result.fills);
    expect(events).toEqual([]);
  });

  it('returns validation errors without recording or emitting anything', () => {
    const before = toTradingState(store());
    expect(store().placeOrder(market('NOPE', 'buy', 1))).toEqual({ ok: false, field: 'symbol', message: '"NOPE" is not a known symbol.' });
    expect(store().placeOrder(market('BTCUSDT', 'buy', 0.5))).toMatchObject({ ok: false, field: 'qty' });
    expect(store().placeOrder({ symbol: 'BTCUSDT', side: 'buy', type: 'limit', qty: 1 })).toMatchObject({ ok: false, field: 'limitPrice' });
    expect(store().placeOrder(null as unknown as OrderDraft)).toMatchObject({ ok: false, field: 'order' });
    expect(toTradingState(store())).toEqual(before);
    expect(fills).toEqual([]);
    expect(events).toEqual([]);
  });

  it('records and announces a buying-power rejection', () => {
    const result = store().placeOrder(market('BTCUSDT', 'buy', 5_000));
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.field).toBe('qty');
    expect(result.order).toMatchObject({ status: 'rejected', rejectReason: result.message });
    expect(store().orders).toEqual([result.order]);
    expect(events).toEqual([{ kind: 'rejected', order: result.order }]);
    expect(fills).toEqual([]);
  });

  it('keeps a non-marketable order working and announces it as placed', () => {
    const result = store().placeOrder(limit('BTCUSDT', 'buy', 10, 150.004));
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.order).toMatchObject({ status: 'working', limitPrice: 150 });
    expect(result.adjustments).toEqual([{ field: 'limitPrice', from: 150.004, to: 150 }]);
    expect(result.fills).toEqual([]);
    expect(events).toEqual([{ kind: 'placed', order: result.order }]);
    expect(selectWorkingOrders(store())).toEqual([result.order]);
  });

  it('queues a market order while the session is closed', () => {
    fakeMarket.setQuote('BTCUSDT', { marketOpen: false });
    const result = store().placeOrder(market('BTCUSDT', 'buy', 10));
    expect(result.ok && result.order.status).toBe('working');
    expect(events.map((event) => event.kind)).toEqual(['placed']);
    expect(store().positions).toEqual({});
  });

  it('fails cleanly when no quote is available', () => {
    fakeMarket.setQuote('BTCUSDT', { price: Number.NaN });
    expect(store().placeOrder(market('BTCUSDT', 'buy', 1))).toMatchObject({ ok: false, field: 'symbol' });
    expect(store().orders).toEqual([]);
  });

  it('values existing positions at their own quotes when checking buying power', () => {
    store().placeOrder(market('ETHUSDT', 'buy', 200));
    expect(store().placeOrder(market('BTCUSDT', 'buy', 150))).toMatchObject({ ok: false, field: 'qty' });
    fakeMarket.setQuote('ETHUSDT', { price: 300 });
    // The ETHUSDT position lost value, but cash is what it is: 100,000 - 80,002 = 19,998 of buying power.
    expect(store().placeOrder(market('BTCUSDT', 'buy', 99)).ok).toBe(true);
    expect(store().placeOrder(market('BTCUSDT', 'buy', 2))).toMatchObject({ ok: false, field: 'qty' });
  });
});

describe('previewOrder', () => {
  it('validates and estimates without changing the account', () => {
    const before = store().orders;
    expect(store().previewOrder(market('btcusdt', 'buy', 10))).toMatchObject({
      ok: true,
      draft: { symbol: 'BTCUSDT', qty: 10 },
      estimatedPrice: 200.01,
      estimatedValue: 2_000.1,
      increasesExposureBy: 10,
      buyingPower: 100_000,
    });
    expect(store().previewOrder(market('BTCUSDT', 'buy', 5_000))).toMatchObject({ ok: false, field: 'qty' });
    expect(store().previewOrder(undefined as unknown as OrderDraft)).toMatchObject({ ok: false, field: 'order' });
    expect(store().orders).toBe(before);
    expect(events).toEqual([]);
  });
});

describe('cancelling', () => {
  it('cancels a working order and announces it', () => {
    const placed = store().placeOrder(limit('BTCUSDT', 'buy', 10, 150));
    if (!placed.ok) throw new Error('setup failed');
    vi.setSystemTime(NOW + 5_000);
    expect(store().cancelOrder(placed.order.id)).toEqual({ ok: true });
    expect(store().orders[0]).toMatchObject({ status: 'cancelled', updatedAt: NOW + 5_000 });
    expect(events.map((event) => event.kind)).toEqual(['placed', 'cancelled']);
    expect(events[1].order.id).toBe(placed.order.id);
  });

  it('reports orders that cannot be cancelled', () => {
    const filled = store().placeOrder(market('BTCUSDT', 'buy', 1));
    if (!filled.ok) throw new Error('setup failed');
    expect(store().cancelOrder(filled.order.id)).toEqual({ ok: false, error: 'That order is already filled and cannot be cancelled.' });
    expect(store().cancelOrder('missing')).toEqual({ ok: false, error: 'That order no longer exists.' });
    expect(events).toEqual([]);
  });

  it('cancels all working orders, optionally for one symbol', () => {
    store().placeOrder(limit('BTCUSDT', 'buy', 1, 150));
    store().placeOrder(limit('ETHUSDT', 'buy', 1, 300));
    store().placeOrder(limit('BTCUSDT', 'sell', 1, 260));
    events = [];
    expect(store().cancelAllOrders('btcusdt')).toBe(2);
    expect(selectWorkingOrders(store()).map((order) => order.symbol)).toEqual(['ETHUSDT']);
    expect(events.map((event) => event.kind)).toEqual(['cancelled', 'cancelled']);
    expect(store().cancelAllOrders()).toBe(1);
    expect(store().cancelAllOrders()).toBe(0);
    expect(selectWorkingOrders(store())).toEqual([]);
  });
});

describe('closePosition', () => {
  it('sells an entire long at the bid', () => {
    store().placeOrder(market('BTCUSDT', 'buy', 10));
    fakeMarket.setQuote('BTCUSDT', { price: 210 });
    const result = store().closePosition('btcusdt');
    expect(result.ok && result.order).toMatchObject({ side: 'sell', type: 'market', qty: 10, status: 'filled', fillPrice: 209.99 });
    expect(store().positions).toEqual({});
    expect(store().account.realizedPnl).toBe(99.8);
  });

  it('buys back an entire short at the ask', () => {
    store().placeOrder(market('AVAXUSDT', 'sell', 0.25));
    const result = store().closePosition('AVAXUSDT');
    expect(result.ok && result.order).toMatchObject({ side: 'buy', qty: 0.25, status: 'filled' });
    expect(store().positions).toEqual({});
  });

  it('works even with no buying power left', () => {
    store().placeOrder(market('BTCUSDT', 'buy', 499));
    fakeMarket.setQuote('BTCUSDT', { price: 20 });
    expect(store().closePosition('BTCUSDT').ok).toBe(true);
    expect(store().positions).toEqual({});
  });

  it('queues the closing order while the session is closed', () => {
    store().placeOrder(market('BTCUSDT', 'buy', 10));
    fakeMarket.setQuote('BTCUSDT', { marketOpen: false });
    const result = store().closePosition('BTCUSDT');
    expect(result.ok && result.order.status).toBe('working');
    expect(store().positions.BTCUSDT.qty).toBe(10);
  });

  it('fails when there is no position', () => {
    expect(store().closePosition('BTCUSDT')).toEqual({ ok: false, field: 'symbol', message: 'There is no open position in BTCUSDT.' });
    // Names inherited from Object.prototype are not positions.
    expect(store().closePosition('constructor')).toMatchObject({ ok: false, field: 'symbol' });
    expect(store().orders).toEqual([]);
  });

  it('refuses a second closing order while one is already queued, so the position cannot flip at the open', () => {
    store().placeOrder(market('BTCUSDT', 'buy', 10));
    fakeMarket.setQuote('BTCUSDT', { marketOpen: false });
    expect(store().closePosition('BTCUSDT').ok).toBe(true);
    events = [];

    const again = store().closePosition('BTCUSDT');
    expect(again).toEqual({ ok: false, field: 'order', message: 'A closing order for BTCUSDT is already waiting to fill.' });
    expect(selectWorkingOrders(store())).toHaveLength(1);
    expect(events).toEqual([]);

    // The session opens: the one closing order fills and the account is flat, not short 10.
    fakeMarket.setQuote('BTCUSDT', { marketOpen: true });
    store().processQuotes({ BTCUSDT: makeQuote('BTCUSDT') });
    expect(store().positions).toEqual({});
    expect(selectWorkingOrders(store())).toEqual([]);
  });

  it('still queues a full close when the queued market orders cover only part of the position', () => {
    store().placeOrder(market('BTCUSDT', 'buy', 10));
    fakeMarket.setQuote('BTCUSDT', { marketOpen: false });
    store().placeOrder(market('BTCUSDT', 'sell', 4));
    // A resting limit and an order on the other side do not count as a queued close.
    store().placeOrder(limit('BTCUSDT', 'sell', 10, 500));
    store().placeOrder(market('BTCUSDT', 'buy', 10));
    const result = store().closePosition('BTCUSDT');
    expect(result.ok && result.order).toMatchObject({ side: 'sell', type: 'market', qty: 10, status: 'working' });
  });

  it('allows closing again once the queued closing order was cancelled', () => {
    store().placeOrder(market('AVAXUSDT', 'sell', 0.25));
    fakeMarket.setQuote('AVAXUSDT', { marketOpen: false });
    const first = store().closePosition('AVAXUSDT');
    expect(store().closePosition('AVAXUSDT').ok).toBe(false);
    if (!first.ok) throw new Error(first.message);
    store().cancelOrder(first.order.id);
    expect(store().closePosition('AVAXUSDT').ok).toBe(true);
  });
});

describe('processQuotes', () => {
  it('fills working orders against the given quotes and emits events', () => {
    store().placeOrder(limit('BTCUSDT', 'buy', 10, 190));
    fills = [];
    events = [];
    const quiet = store().processQuotes({ BTCUSDT: makeQuote('BTCUSDT', { price: 195 }) }, NOW + 1_000);
    expect(quiet).toEqual({ fills: [], rejected: [] });

    const result = store().processQuotes({ BTCUSDT: makeQuote('BTCUSDT', { price: 189 }) }, NOW + 2_000);
    expect(result.fills).toHaveLength(1);
    expect(fills).toEqual(result.fills);
    expect(store().orders[0]).toMatchObject({ status: 'filled', fillPrice: 189.01, filledAt: NOW + 2_000 });
    expect(store().positions.BTCUSDT.qty).toBe(10);
  });

  it('announces orders rejected at fill', () => {
    store().placeOrder(limit('BTCUSDT', 'buy', 400, 190));
    store().placeOrder(limit('BTCUSDT', 'buy', 400, 190));
    events = [];
    const result = store().processQuotes({ BTCUSDT: makeQuote('BTCUSDT', { price: 189 }) });
    expect(result.fills).toHaveLength(1);
    expect(result.rejected).toHaveLength(1);
    expect(events).toEqual([{ kind: 'rejected', order: result.rejected[0] }]);
  });

  it('does not touch the store when nothing happens', () => {
    const listener = vi.fn();
    const unsubscribe = useTradingStore.subscribe(listener);
    store().processQuotes({ BTCUSDT: makeQuote('BTCUSDT') });
    store().placeOrder(limit('BTCUSDT', 'buy', 1, 100));
    listener.mockClear();
    store().processQuotes({ BTCUSDT: makeQuote('BTCUSDT') });
    store().processQuotes({});
    expect(listener).not.toHaveBeenCalled();
    unsubscribe();
  });
});

describe('events', () => {
  it('stops delivering after unsubscribing', () => {
    const seen: Fill[] = [];
    const unsubscribe = onFill((fill) => seen.push(fill));
    store().placeOrder(market('BTCUSDT', 'buy', 1));
    unsubscribe();
    unsubscribe();
    store().placeOrder(market('BTCUSDT', 'buy', 1));
    expect(seen).toHaveLength(1);
  });

  it('does not let a throwing listener break trading or other listeners', () => {
    const report = vi.fn();
    vi.stubGlobal('reportError', report);
    unsubscribers.push(
      onFill(() => {
        throw new Error('toast failed');
      }),
    );
    const late: Fill[] = [];
    unsubscribers.push(onFill((fill) => late.push(fill)));
    expect(store().placeOrder(market('BTCUSDT', 'buy', 1)).ok).toBe(true);
    expect(late).toHaveLength(1);
    expect(report).toHaveBeenCalledTimes(1);
    expect(store().positions.BTCUSDT.qty).toBe(1);
  });
});

describe('resetAccount', () => {
  it('starts over', () => {
    store().placeOrder(market('BTCUSDT', 'buy', 10));
    store().placeOrder(limit('ETHUSDT', 'buy', 1, 300));
    const { seq } = store();
    store().resetAccount();
    expect(toTradingState(store())).toEqual({
      account: { startingCash: 100_000, cash: 100_000, realizedPnl: 0 },
      positions: {},
      orders: [],
      fills: [],
      seq,
    });
  });

  it('never reuses an order or fill id from before the reset', () => {
    const before = store().placeOrder(market('BTCUSDT', 'buy', 10));
    if (!before.ok) throw new Error(before.message);
    const usedIds = [before.order.id, ...before.fills.map((fill) => fill.id)];
    store().resetAccount();
    const after = store().placeOrder(market('BTCUSDT', 'buy', 10));
    if (!after.ok) throw new Error(after.message);
    expect(usedIds).not.toContain(after.order.id);
    expect(usedIds).not.toContain(after.fills[0].id);
    // A full data reset is a first run again and starts counting from the beginning.
    resetTradingStore();
    expect(store().seq).toBe(0);
  });
});

describe('selectors', () => {
  it('are memoised and ordered for display', () => {
    store().placeOrder(market('ETHUSDT', 'buy', 1));
    store().placeOrder(market('BTCUSDT', 'buy', 1));
    store().placeOrder(limit('SOLUSDT', 'buy', 1, 50));
    store().placeOrder(market('BTCUSDT', 'buy', 5_000));
    const state = store();
    expect(selectPositions(state).map((position) => position.symbol)).toEqual(['BTCUSDT', 'ETHUSDT']);
    expect(selectPositions(state)).toBe(selectPositions(state));
    expect(selectWorkingOrders(state).map((order) => order.symbol)).toEqual(['SOLUSDT']);
    expect(selectWorkingOrders(state)).toBe(selectWorkingOrders(state));
    expect(selectOrderHistory(state).map((order) => order.status)).toEqual(['rejected', 'filled', 'filled']);
    expect(selectOrderHistory(state)).toBe(selectOrderHistory(state));
    expect(selectFills(state).map((fill) => fill.symbol)).toEqual(['BTCUSDT', 'ETHUSDT']);
    expect(selectFills(state)).toBe(selectFills(state));
    expect(selectTradedSymbols(state)).toEqual(['BTCUSDT', 'ETHUSDT', 'SOLUSDT']);
  });

  it('lists order history by when each order finished, not by when it was placed', () => {
    vi.setSystemTime(NOW);
    const resting = store().placeOrder(limit('SOLUSDT', 'buy', 1, 50));
    const cancelled = store().placeOrder(limit('ETHUSDT', 'buy', 1, 300));
    vi.setSystemTime(NOW + 1_000);
    store().placeOrder(market('ETHUSDT', 'buy', 1));
    vi.setSystemTime(NOW + 2_000);
    store().placeOrder(market('BTCUSDT', 'buy', 1));
    if (!resting.ok || !cancelled.ok) throw new Error('expected the limit orders to be accepted');

    // The oldest order fills last, and another old one is cancelled after that.
    vi.setSystemTime(NOW + 3_000);
    store().processQuotes({ SOLUSDT: makeQuote('SOLUSDT', { price: 49 }) });
    vi.setSystemTime(NOW + 4_000);
    store().cancelOrder(cancelled.order.id);

    const history = selectOrderHistory(store());
    expect(history.map((order) => [order.symbol, order.status])).toEqual([
      ['ETHUSDT', 'cancelled'],
      ['SOLUSDT', 'filled'],
      ['BTCUSDT', 'filled'],
      ['ETHUSDT', 'filled'],
    ]);
    expect(history.map((order) => order.updatedAt)).toEqual([NOW + 4_000, NOW + 3_000, NOW + 2_000, NOW + 1_000]);
    expect(selectOrderHistory(store())).toBe(history);
  });

  it('keeps the traded-symbol list identity while its contents are unchanged', () => {
    store().placeOrder(market('BTCUSDT', 'buy', 1));
    const before = selectTradedSymbols(store());
    store().placeOrder(market('BTCUSDT', 'buy', 1));
    expect(selectTradedSymbols(store())).toBe(before);
    store().placeOrder(limit('ETHUSDT', 'buy', 1, 300));
    expect(selectTradedSymbols(store())).toEqual(['BTCUSDT', 'ETHUSDT']);
    store().cancelAllOrders();
    expect(selectTradedSymbols(store())).toEqual(['BTCUSDT']);
  });
});

describe('hooks', () => {
  it('useAccountSummary follows the ledger and the quotes of held symbols', () => {
    const seen: AccountSummary[] = [];
    function Probe() {
      seen.push(useAccountSummary());
      return null;
    }
    const view = render(<Probe />);
    expect(seen[seen.length - 1]).toMatchObject({ equity: 100_000, buyingPower: 100_000, unrealizedPnl: 0 });

    act(() => {
      store().placeOrder(market('BTCUSDT', 'buy', 100));
    });
    expect(seen[seen.length - 1]).toMatchObject({ cash: 79_999, equity: 99_998, grossExposure: 19_999, unrealizedPnl: -2 });

    const settled = seen.length;
    act(() => vi.advanceTimersByTime(QUOTE_TICK_MS * 3));
    expect(seen).toHaveLength(settled);

    fakeMarket.setQuote('ETHUSDT', { price: 1 });
    act(() => vi.advanceTimersByTime(QUOTE_TICK_MS));
    expect(seen).toHaveLength(settled);

    fakeMarket.setQuote('BTCUSDT', { price: 210 });
    act(() => vi.advanceTimersByTime(QUOTE_TICK_MS));
    expect(seen[seen.length - 1]).toMatchObject({ equity: 100_998, unrealizedPnl: 998 });
    expect(seen[seen.length - 1].returnPct).toBeCloseTo(0.998, 10);
    view.unmount();
  });

  it('usePositionRows values each position at its quote', () => {
    const seen: PositionRow[][] = [];
    function Probe() {
      seen.push(usePositionRows());
      return null;
    }
    act(() => {
      store().placeOrder(market('ETHUSDT', 'sell', 10));
      store().placeOrder(market('BTCUSDT', 'buy', 10));
    });
    const view = render(<Probe />);
    const rows = seen[seen.length - 1];
    expect(rows.map((row) => row.position.symbol)).toEqual(['BTCUSDT', 'ETHUSDT']);
    expect(rows[0]).toMatchObject({ mark: 199.99, marketValue: 1_999.9, unrealizedPnl: -0.2 });
    expect(rows[1]).toMatchObject({ mark: 400.01, marketValue: -4_000.1, unrealizedPnl: -0.2 });
    view.unmount();
  });
});
