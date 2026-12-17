import { placeOrder } from './engine';
import { sanitizeTradingState } from './sanitize';
import { FAKE_SYMBOLS, makeQuote } from '../testing/fakeData';

const resolve = (symbol: unknown): string | null =>
  typeof symbol === 'string' && FAKE_SYMBOLS.some((entry) => entry.symbol === symbol) ? symbol : null;
const precisionOf = (symbol: string): number | undefined =>
  FAKE_SYMBOLS.find((entry) => entry.symbol === symbol)?.qtyPrecision;

const account = { startingCash: 100_000, cash: 100_000, realizedPnl: 0 };
const order = (id: string) => ({ id, symbol: 'BTCUSDT', side: 'buy', type: 'market', qty: 1, status: 'cancelled', createdAt: 1, updatedAt: 1 });
const fill = (id: string) => ({ id, orderId: 'ord-1', symbol: 'BTCUSDT', side: 'buy', qty: 1, price: 10, time: 1, realizedPnl: 0 });

describe('sanitizeTradingState: id counter', () => {
  it('continues after the largest id suffix in use', () => {
    const state = sanitizeTradingState({ account, orders: [order('ord-3'), order('ord-12')], fills: [fill('fill-7')], seq: 2 }, resolve);
    expect(state.seq).toBe(12);
  });

  it('keeps a stored counter that is ahead of every id', () => {
    expect(sanitizeTradingState({ account, orders: [order('ord-3')], fills: [], seq: 40 }, resolve).seq).toBe(40);
  });

  it('ignores an absurd id suffix instead of falling back to a counter that collides with real ids', () => {
    const raw = { account, orders: [order('ord-5'), order('ord-99999999999999999999999')], fills: [fill('fill-4')], seq: 5 };
    const state = sanitizeTradingState(raw, resolve, precisionOf);
    expect(state.orders.map((entry) => entry.id)).toEqual(['ord-5', 'ord-99999999999999999999999']);
    expect(state.seq).toBe(5);

    // Every id issued from here on is new.
    let current = state;
    const issued: string[] = [];
    for (let i = 0; i < 6; i += 1) {
      const placed = placeOrder(
        current,
        { symbol: 'BTCUSDT', side: 'buy', type: 'market', qty: 1 },
        { symbol: FAKE_SYMBOLS[0], quotes: { BTCUSDT: makeQuote('BTCUSDT') }, now: 10 + i },
      );
      if (!placed.ok) throw new Error(placed.message);
      issued.push(placed.order.id, ...placed.fills.map((entry) => entry.id));
      current = placed.state;
    }
    const allIds = [...current.orders.map((entry) => entry.id), ...current.fills.map((entry) => entry.id)];
    expect(new Set(allIds).size).toBe(allIds.length);
    expect(issued).not.toContain('ord-5');
  });

  it.each([[Number.MAX_VALUE], [1e300], [-3], [Number.NaN], ['12'], [null]])('replaces an unusable stored counter (%s)', (seq) => {
    const state = sanitizeTradingState({ account, orders: [order('ord-2')], fills: [], seq }, resolve);
    expect(state.seq).toBe(2);
    expect(Number.isSafeInteger(state.seq)).toBe(true);
  });
});
