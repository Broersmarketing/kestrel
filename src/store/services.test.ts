import { QUOTE_TICK_MS, quoteServiceStats, resetQuoteService } from './quotes';
import { startOrderMatching, startServices } from './services';
import { fakeMarket } from './testing/fakeData';
import type { Fill } from './trading/types';
import type { OrderEvent } from './tradingStore';
import { onFill, onOrderEvent, resetTradingStore, useTradingStore } from './tradingStore';
import { resetUiStore, useUiStore } from './uiStore';

vi.mock('../data', async () => (await import('./testing/fakeData')).fakeDataModule);

const trading = () => useTradingStore.getState();
const tick = (times = 1) => vi.advanceTimersByTime(QUOTE_TICK_MS * times);

let hidden = false;
function setHidden(value: boolean): void {
  hidden = value;
  document.dispatchEvent(new Event('visibilitychange'));
}

let stops: (() => void)[] = [];
let fills: Fill[] = [];
let events: OrderEvent[] = [];

function start(): () => void {
  const stop = startServices();
  stops.push(stop);
  return stop;
}

beforeAll(() => {
  Object.defineProperty(document, 'hidden', { configurable: true, get: () => hidden });
});

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date('2026-03-02T15:00:00Z'));
  hidden = false;
  localStorage.clear();
  fakeMarket.reset();
  resetQuoteService();
  resetTradingStore();
  resetUiStore();
  document.documentElement.removeAttribute('data-theme');
  document.documentElement.removeAttribute('data-palette');
  fills = [];
  events = [];
  stops = [onFill((fill) => fills.push(fill)), onOrderEvent((event) => events.push(event))];
});

afterEach(() => {
  for (const stop of stops) stop();
  resetQuoteService();
  vi.useRealTimers();
});

describe('startServices', () => {
  it('applies the theme and keeps it applied', () => {
    start();
    expect(document.documentElement.getAttribute('data-theme')).toBe('dark');
    expect(document.documentElement.getAttribute('data-palette')).toBe('classic');
    useUiStore.getState().setTheme('light');
    useUiStore.getState().setPalette('cb');
    expect(document.documentElement.getAttribute('data-theme')).toBe('light');
    expect(document.documentElement.getAttribute('data-palette')).toBe('cb');
  });

  it('is idempotent while running and restartable after stopping', () => {
    const first = start();
    const second = start();
    expect(second).toBe(first);
    trading().placeOrder({ symbol: 'BTCUSDT', side: 'buy', type: 'limit', qty: 1, limitPrice: 150 });
    expect(quoteServiceStats().subscriptions).toBe(1);

    first();
    expect(quoteServiceStats()).toEqual({ symbols: [], subscriptions: 0, ticking: false });
    useUiStore.getState().setTheme('light');
    expect(document.documentElement.getAttribute('data-theme')).toBe('dark');
    first();

    const third = start();
    expect(third).not.toBe(first);
    expect(document.documentElement.getAttribute('data-theme')).toBe('light');
    expect(quoteServiceStats().subscriptions).toBe(1);
  });
});

describe('order matching', () => {
  it('subscribes to exactly the symbols with a working order or an open position', () => {
    start();
    expect(quoteServiceStats()).toEqual({ symbols: [], subscriptions: 0, ticking: false });

    trading().placeOrder({ symbol: 'BTCUSDT', side: 'buy', type: 'market', qty: 10 });
    expect(quoteServiceStats().symbols).toEqual(['BTCUSDT']);

    const placed = trading().placeOrder({ symbol: 'ETHUSDT', side: 'buy', type: 'limit', qty: 1, limitPrice: 300 });
    expect(quoteServiceStats().symbols.sort()).toEqual(['BTCUSDT', 'ETHUSDT']);
    expect(quoteServiceStats().subscriptions).toBe(1);

    if (!placed.ok) throw new Error('setup failed');
    trading().cancelOrder(placed.order.id);
    expect(quoteServiceStats().symbols).toEqual(['BTCUSDT']);

    trading().closePosition('BTCUSDT');
    expect(quoteServiceStats()).toEqual({ symbols: [], subscriptions: 0, ticking: false });
  });

  it('fills a working limit order when the price reaches it', () => {
    start();
    trading().placeOrder({ symbol: 'BTCUSDT', side: 'buy', type: 'limit', qty: 10, limitPrice: 190 });
    tick(3);
    expect(fills).toEqual([]);

    fakeMarket.setQuote('BTCUSDT', { price: 189 });
    tick();
    expect(fills).toHaveLength(1);
    expect(fills[0]).toMatchObject({ symbol: 'BTCUSDT', side: 'buy', qty: 10, price: 189.01 });
    expect(trading().orders[0].status).toBe('filled');
    expect(trading().positions.BTCUSDT.qty).toBe(10);
    // Still subscribed, now because of the open position.
    expect(quoteServiceStats().symbols).toEqual(['BTCUSDT']);
  });

  it('triggers a protective stop', () => {
    start();
    trading().placeOrder({ symbol: 'BTCUSDT', side: 'buy', type: 'market', qty: 10 });
    trading().placeOrder({ symbol: 'BTCUSDT', side: 'sell', type: 'stop', qty: 10, stopPrice: 195 });
    fills = [];
    fakeMarket.setQuote('BTCUSDT', { price: 196 });
    tick();
    expect(fills).toEqual([]);
    fakeMarket.setQuote('BTCUSDT', { price: 194 });
    tick();
    expect(fills).toHaveLength(1);
    expect(fills[0]).toMatchObject({ side: 'sell', price: 193.99 });
    expect(trading().positions).toEqual({});
    expect(quoteServiceStats().subscriptions).toBe(0);
  });

  it('fills an order placed while closed once the session opens', () => {
    fakeMarket.setQuote('BTCUSDT', { marketOpen: false });
    start();
    trading().placeOrder({ symbol: 'BTCUSDT', side: 'buy', type: 'market', qty: 5 });
    tick(4);
    expect(fills).toEqual([]);
    expect(trading().orders[0].status).toBe('working');

    fakeMarket.setQuote('BTCUSDT', { marketOpen: true });
    tick();
    expect(fills).toHaveLength(1);
    expect(trading().orders[0].status).toBe('filled');
  });

  it('evaluates orders restored from storage as soon as it starts', () => {
    fakeMarket.setQuote('BTCUSDT', { marketOpen: false });
    trading().placeOrder({ symbol: 'BTCUSDT', side: 'buy', type: 'market', qty: 5 });
    expect(trading().orders[0].status).toBe('working');
    fakeMarket.setQuote('BTCUSDT', { marketOpen: true });

    start();
    expect(trading().orders[0].status).toBe('filled');
    expect(fills).toHaveLength(1);
  });

  it('never matches a new order against a quote from before the order existed', () => {
    start();
    trading().placeOrder({ symbol: 'BTCUSDT', side: 'buy', type: 'market', qty: 10 });
    fills = [];
    // The price has moved since the last tick: the ticker still holds 200, the market is at 205.
    fakeMarket.setQuote('BTCUSDT', { price: 205 });
    const placed = trading().placeOrder({ symbol: 'BTCUSDT', side: 'sell', type: 'stop', qty: 10, stopPrice: 202 });
    expect(placed.ok && placed.order.status).toBe('working');
    // The stop is below the market; the stale 200 must not trigger it.
    expect(fills).toEqual([]);
    expect(trading().orders[1].status).toBe('working');

    tick();
    expect(fills).toEqual([]);
    fakeMarket.setQuote('BTCUSDT', { price: 201 });
    tick();
    expect(fills).toHaveLength(1);
    expect(fills[0]).toMatchObject({ side: 'sell', price: 200.99 });
  });

  it('does not fill a market order queued at the close against the last open quote it cached', () => {
    start();
    trading().placeOrder({ symbol: 'BTCUSDT', side: 'buy', type: 'market', qty: 10 });
    fills = [];
    fakeMarket.setQuote('BTCUSDT', { marketOpen: false });
    const queued = trading().closePosition('BTCUSDT');
    expect(queued.ok && queued.order.status).toBe('working');
    tick(3);
    expect(fills).toEqual([]);
    fakeMarket.setQuote('BTCUSDT', { marketOpen: true });
    tick();
    expect(fills).toHaveLength(1);
    expect(trading().positions).toEqual({});
  });

  it('announces orders that are rejected when they would fill', () => {
    start();
    trading().placeOrder({ symbol: 'BTCUSDT', side: 'buy', type: 'limit', qty: 400, limitPrice: 190 });
    trading().placeOrder({ symbol: 'BTCUSDT', side: 'buy', type: 'limit', qty: 400, limitPrice: 190 });
    events = [];
    fakeMarket.setQuote('BTCUSDT', { price: 189 });
    tick();
    expect(fills).toHaveLength(1);
    expect(events.map((event) => event.kind)).toEqual(['rejected']);
    expect(trading().orders.map((order) => order.status)).toEqual(['filled', 'rejected']);
  });

  it('pauses while the tab is hidden and catches up when it is shown', () => {
    start();
    trading().placeOrder({ symbol: 'BTCUSDT', side: 'buy', type: 'limit', qty: 10, limitPrice: 190 });
    setHidden(true);
    fakeMarket.setQuote('BTCUSDT', { price: 189 });
    tick(10);
    expect(fills).toEqual([]);
    setHidden(false);
    expect(fills).toHaveLength(1);
  });

  it('stops matching when stopped', () => {
    const stop = startOrderMatching();
    trading().placeOrder({ symbol: 'BTCUSDT', side: 'buy', type: 'limit', qty: 10, limitPrice: 190 });
    expect(quoteServiceStats().subscriptions).toBe(1);
    stop();
    stop();
    expect(quoteServiceStats()).toEqual({ symbols: [], subscriptions: 0, ticking: false });
    fakeMarket.setQuote('BTCUSDT', { price: 189 });
    tick(3);
    expect(fills).toEqual([]);
    trading().placeOrder({ symbol: 'ETHUSDT', side: 'buy', type: 'limit', qty: 1, limitPrice: 300 });
    expect(quoteServiceStats().subscriptions).toBe(0);
  });

  it('does not loop or double-fill when a fill changes the account mid-match', () => {
    start();
    trading().placeOrder({ symbol: 'BTCUSDT', side: 'buy', type: 'limit', qty: 10, limitPrice: 190 });
    trading().placeOrder({ symbol: 'ETHUSDT', side: 'buy', type: 'limit', qty: 10, limitPrice: 390 });
    const updates = vi.fn();
    const unsubscribe = useTradingStore.subscribe(updates);
    fakeMarket.setQuote('BTCUSDT', { price: 189 });
    fakeMarket.setQuote('ETHUSDT', { price: 389 });
    tick();
    unsubscribe();
    expect(fills).toHaveLength(2);
    expect(updates).toHaveBeenCalledTimes(1);
    expect(trading().fills).toHaveLength(2);
  });
});
