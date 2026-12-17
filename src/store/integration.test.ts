/**
 * Integration tests: the stores wired to the REAL data layer and the REAL indicator library
 * (every other store test replaces both with test doubles). Only the network is replaced, by the
 * fake Yahoo Finance and Binance sources from src/data/testing. They guard the seams: seed lists that must exist in
 * the instrument universe, default indicators built through the registry, order placement
 * against polled quotes, and a persisted round trip.
 *
 * The clock is pinned so the market is in a known state: Wednesday 2026-06-10 16:00 UTC is
 * inside the US equity session, the FX week and (always) the crypto session.
 */
import { getSymbol, listSymbols } from '../data';
import { computeIndicator, getIndicatorDef } from '../indicators';
import type { Candle } from '../types';

const OPEN_TIME = Date.UTC(2026, 5, 10, 16, 0, 0);
/** Saturday: US equities and FX are closed, crypto is open. */
const WEEKEND_TIME = Date.UTC(2026, 5, 13, 12, 0, 0);

/** The data layer instance the freshly loaded stores use (modules are reloaded for every test). */
let data: typeof import('../data');
let source: import('../data/testing').FakeSources | null = null;

/** Reloads every module, connects the fresh data layer to the fake source and preloads its quotes. */
async function loadStores() {
  source?.uninstall();
  vi.resetModules();
  const testing = await import('../data/testing');
  data = await import('../data');
  source = testing.installFakeSources({ polling: true });
  await testing.loadFakeQuotes();
  return import('./index');
}

function quoteOf(symbol: string) {
  const quote = data.getQuote(symbol);
  if (!quote) throw new Error(`No quote loaded for ${symbol}`);
  return quote;
}

beforeEach(() => {
  localStorage.clear();
  vi.useFakeTimers();
  vi.setSystemTime(OPEN_TIME);
});

afterEach(() => {
  source?.uninstall();
  source = null;
  vi.useRealTimers();
});

describe('seed data against the real universe', () => {
  it('seeds five watchlists made only of instruments that exist', async () => {
    const { useWatchlistStore } = await loadStores();
    const { lists, activeListId } = useWatchlistStore.getState();
    expect(lists.map((list) => list.name)).toEqual(['Favourites', 'US Tech', 'Crypto', 'Perps', 'FX & Macro']);
    expect(activeListId).toBe(lists[0].id);
    for (const list of lists) {
      expect(list.symbols.length).toBeGreaterThan(0);
      expect(new Set(list.symbols).size).toBe(list.symbols.length);
      for (const symbol of list.symbols) expect(getSymbol(symbol)?.symbol).toBe(symbol);
    }
  });

  it('makes Favourites a cross-asset mix of about ten', async () => {
    const { useWatchlistStore } = await loadStores();
    const favourites = useWatchlistStore.getState().lists[0];
    expect(favourites.symbols.length).toBeGreaterThanOrEqual(8);
    expect(favourites.symbols.length).toBeLessThanOrEqual(12);
    const classes = new Set(favourites.symbols.map((symbol) => getSymbol(symbol)?.assetClass));
    expect(classes).toEqual(new Set(['stock', 'etf', 'forex', 'crypto', 'index']));
  });

  it('fills the themed lists from the matching asset classes', async () => {
    const { useWatchlistStore } = await loadStores();
    const [, tech, crypto, perps, macro] = useWatchlistStore.getState().lists;
    expect(tech.symbols.every((symbol) => ['stock', 'etf'].includes(getSymbol(symbol)?.assetClass ?? ''))).toBe(true);
    expect(crypto.symbols.every((symbol) => getSymbol(symbol)?.assetClass === 'crypto')).toBe(true);
    // The seed list holds the 30 most traded contracts, not the hundreds the universe lists.
    const allPerps = listSymbols().filter((info) => info.assetClass === 'perp').map((info) => info.symbol);
    expect(allPerps.length).toBeGreaterThan(400);
    expect(perps.symbols).toEqual(allPerps.slice(0, 30));
    expect(perps.symbols[0]).toBe('BTC-PERP');
    const macroClasses = new Set(macro.symbols.map((symbol) => getSymbol(symbol)?.assetClass));
    expect(macroClasses).toEqual(new Set(['forex', 'index', 'etf']));
    expect(macro.symbols).toEqual(expect.arrayContaining(['GLD', 'TLT']));
  });

  it('starts the chart on AAPL daily with EMA 20, EMA 50 and RSI 14', async () => {
    const { useChartStore } = await loadStores();
    const state = useChartStore.getState();
    expect(state.symbol).toBe('AAPL');
    expect(state.interval).toBe('1D');
    expect(state.recentSymbols).toEqual(['AAPL']);
    expect(state.indicators.map((instance) => instance.type)).toEqual(['ema', 'ema', 'rsi']);
    const periods = state.indicators.map((instance) => {
      const key = getIndicatorDef(instance.type).params.find((param) => param.kind === 'int')?.key ?? '';
      return instance.params[key];
    });
    expect(periods).toEqual([20, 50, 14]);
    expect(new Set(state.indicators.map((instance) => instance.id)).size).toBe(3);
    // The two overlays must be told apart at a glance.
    expect(state.indicators[0].colors[0]).not.toBe(state.indicators[1].colors[0]);
    for (const instance of state.indicators) {
      expect(instance.colors).toHaveLength(getIndicatorDef(instance.type).colorSlots.length);
      expect(instance.visible).toBe(true);
    }
  });

  it('produces default indicators the library can compute', async () => {
    const { useChartStore } = await loadStores();
    const candles: Candle[] = Array.from({ length: 80 }, (_, i) => ({
      time: i * 86_400_000,
      open: 100 + i,
      high: 102 + i,
      low: 99 + i,
      close: 101 + i,
      volume: 1000,
    }));
    for (const instance of useChartStore.getState().indicators) {
      const result = computeIndicator(instance, candles);
      expect(result.plots.length).toBeGreaterThan(0);
      expect(result.plots[0].values).toHaveLength(candles.length);
      expect(result.plots[0].values[candles.length - 1]).not.toBeNull();
    }
  });
});

describe('chart store against the real registries', () => {
  it('accepts every registered symbol and rejects unknown ones', async () => {
    const { useChartStore } = await loadStores();
    for (const info of listSymbols()) {
      expect(useChartStore.getState().setSymbol(info.symbol.toLowerCase())).toEqual({ ok: true });
      expect(useChartStore.getState().symbol).toBe(info.symbol);
    }
    expect(useChartStore.getState().setSymbol('NOPE').ok).toBe(false);
    expect(useChartStore.getState().recentSymbols).toHaveLength(8);
  });

  it('adds each indicator type with usable defaults and clamps edited parameters', async () => {
    const { MAX_INDICATORS, useChartStore } = await loadStores();
    const types = ['sma', 'ema', 'wma', 'bb', 'vwap', 'rsi', 'macd', 'stoch', 'atr'] as const;
    for (const type of types) {
      const before = useChartStore.getState().indicators.length;
      const added = useChartStore.getState().addIndicator(type);
      if (before >= MAX_INDICATORS) {
        expect(added.ok).toBe(false);
        continue;
      }
      if (!added.ok) throw new Error(added.error);
      const instance = useChartStore.getState().indicators.find((entry) => entry.id === added.id);
      expect(instance?.type).toBe(type);
      expect(instance?.colors).toHaveLength(getIndicatorDef(type).colorSlots.length);
    }
    expect(useChartStore.getState().indicators).toHaveLength(MAX_INDICATORS);
    expect(useChartStore.getState().addIndicator('sma').ok).toBe(false);

    const ema = useChartStore.getState().indicators[0];
    const def = getIndicatorDef('ema');
    const periodParam = def.params.find((param) => param.kind === 'int');
    if (!periodParam) throw new Error('EMA has no integer parameter');
    useChartStore.getState().updateIndicator(ema.id, { params: { [periodParam.key]: 1e9 } });
    const clamped = useChartStore.getState().indicators[0].params[periodParam.key];
    expect(clamped).toBe(periodParam.max);
    useChartStore.getState().updateIndicator(ema.id, { params: { [periodParam.key]: Number.NaN } });
    expect(useChartStore.getState().indicators[0].params[periodParam.key]).toBe(periodParam.default);
  });
});

describe('paper trading against polled quotes', () => {
  it('fills a market order at the last price and keeps the books balanced', async () => {
    const { accountSummary, roundMoney, useTradingStore } = await loadStores();
    const quote = quoteOf('BTCUSDT');
    expect(quote.marketOpen).toBe(true);
    // The source has no order book: both sides of the quote are the last price.
    expect(quote.ask).toBe(quote.price);
    expect(quote.bid).toBe(quote.price);
    const placed = useTradingStore.getState().placeOrder({ symbol: 'btcusdt', side: 'buy', type: 'market', qty: 0.25 });
    if (!placed.ok) throw new Error(placed.message);
    expect(placed.order.status).toBe('filled');
    expect(placed.order.fillPrice).toBe(quote.ask);
    const state = useTradingStore.getState();
    expect(state.positions.BTCUSDT.qty).toBe(0.25);
    expect(state.account.cash).toBe(roundMoney(100_000 - roundMoney(0.25 * quote.ask)));
    const summary = accountSummary(state, { BTCUSDT: quote });
    expect(summary.equity).toBeCloseTo(100_000 + summary.unrealizedPnl + summary.realizedPnl, 2);
    // Bought and valued at the same last price: nothing gained or lost yet.
    expect(summary.unrealizedPnl).toBe(0);
    expect(summary.buyingPower).toBe(roundMoney(summary.equity - summary.grossExposure));
  });

  it('respects each instrument’s quantity precision and tick size', async () => {
    const { useTradingStore } = await loadStores();
    const place = useTradingStore.getState().placeOrder;
    const fractionalShares = place({ symbol: 'AAPL', side: 'buy', type: 'market', qty: 1.5 });
    expect(fractionalShares).toMatchObject({ ok: false, field: 'qty' });

    const btc = getSymbol('BTCUSDT');
    if (!btc) throw new Error('BTCUSDT missing');
    const tooFine = place({ symbol: 'BTCUSDT', side: 'buy', type: 'market', qty: 10 ** -(btc.qtyPrecision + 1) });
    expect(tooFine).toMatchObject({ ok: false, field: 'qty' });

    const quote = quoteOf('EURUSD');
    const offGrid = Math.round(quote.bid * 0.9 * 1e5) / 1e5 + 0.000004;
    const limit = place({ symbol: 'EURUSD', side: 'buy', type: 'limit', qty: 1000, limitPrice: offGrid });
    if (!limit.ok) throw new Error(limit.message);
    expect(limit.order.status).toBe('working');
    expect(limit.adjustments).toHaveLength(1);
    const eur = getSymbol('EURUSD');
    if (!eur) throw new Error('EURUSD missing');
    const ticks = (limit.order.limitPrice ?? 0) / eur.minTick;
    expect(Math.abs(ticks - Math.round(ticks))).toBeLessThan(1e-6);
  });

  it('treats indices as view-only', async () => {
    const { useTradingStore } = await loadStores();
    const result = useTradingStore.getState().placeOrder({ symbol: 'SPX', side: 'buy', type: 'market', qty: 1 });
    expect(result).toEqual({ ok: false, field: 'symbol', message: 'Indices are view-only and cannot be paper-traded.' });
    expect(useTradingStore.getState().orders).toHaveLength(0);
  });

  it('queues an equity order placed at the weekend and fills it when the session opens', async () => {
    vi.setSystemTime(WEEKEND_TIME);
    const stores = await loadStores();
    expect(quoteOf('AAPL').marketOpen).toBe(false);
    const fills: string[] = [];
    const stopListening = stores.onFill((fill) => fills.push(fill.symbol));
    const stop = stores.startServices();
    try {
      const placed = stores.useTradingStore.getState().placeOrder({ symbol: 'AAPL', side: 'buy', type: 'market', qty: 3 });
      if (!placed.ok) throw new Error(placed.message);
      expect(placed.order.status).toBe('working');
      await vi.advanceTimersByTimeAsync(5_000);
      expect(stores.useTradingStore.getState().orders[0].status).toBe('working');

      // Monday 14:30:05 UTC: the session is open. The order fills once the next poll has
      // brought Monday's prices.
      vi.setSystemTime(Date.UTC(2026, 5, 15, 14, 30, 5));
      await vi.advanceTimersByTimeAsync(5_000);
      const order = stores.useTradingStore.getState().orders[0];
      expect(order.status).toBe('filled');
      expect(stores.useTradingStore.getState().positions.AAPL.qty).toBe(3);
      expect(fills).toEqual(['AAPL']);
    } finally {
      stop();
      stopListening();
    }
  });

  it('paper-trades a perpetual like any other symbol: unleveraged, long or short, at the last Binance price', async () => {
    const { accountSummary, roundMoney, useTradingStore } = await loadStores();
    const quote = quoteOf('BTC-PERP');
    expect(quote.marketOpen).toBe(true);
    expect(quote.bid).toBe(quote.price);
    const place = useTradingStore.getState().placeOrder;

    const long = place({ symbol: 'btc-perp', side: 'buy', type: 'market', qty: 0.25 });
    if (!long.ok) throw new Error(long.message);
    expect(long.order).toMatchObject({ symbol: 'BTC-PERP', status: 'filled', fillPrice: quote.price });
    // No margin: the full notional leaves the cash balance, USDT counted one to one as dollars.
    expect(useTradingStore.getState().account.cash).toBe(roundMoney(100_000 - roundMoney(0.25 * quote.price)));

    // The contract trades in steps of 0.001 coin and ticks of 0.1.
    expect(place({ symbol: 'BTC-PERP', side: 'buy', type: 'market', qty: 0.0001 })).toMatchObject({ ok: false, field: 'qty' });
    const limit = place({ symbol: 'BTC-PERP', side: 'sell', type: 'limit', qty: 0.1, limitPrice: quote.price * 1.5 + 0.04 });
    if (!limit.ok) throw new Error(limit.message);
    const ticks = (limit.order.limitPrice ?? 0) / 0.1;
    expect(Math.abs(ticks - Math.round(ticks))).toBeLessThan(1e-6);

    // More than the account can pay for is rejected: there is no leverage.
    const tooBig = place({ symbol: 'BTC-PERP', side: 'buy', type: 'market', qty: 50 });
    expect(tooBig.ok).toBe(false);

    const short = place({ symbol: 'ETH-PERP', side: 'sell', type: 'market', qty: 0.2 });
    if (!short.ok) throw new Error(short.message);
    const state = useTradingStore.getState();
    expect(state.positions['BTC-PERP'].qty).toBe(0.25);
    expect(state.positions['ETH-PERP'].qty).toBe(-0.2);
    const summary = accountSummary(state, { 'BTC-PERP': quote, 'ETH-PERP': quoteOf('ETH-PERP') });
    expect(summary.unrealizedPnl).toBe(0);
    expect(summary.equity).toBeCloseTo(100_000, 2);
  });

  it('closes a position through the store and returns to an all-cash account', async () => {
    const { useTradingStore } = await loadStores();
    const opened = useTradingStore.getState().placeOrder({ symbol: 'ETHUSDT', side: 'sell', type: 'market', qty: 0.5 });
    if (!opened.ok) throw new Error(opened.message);
    expect(useTradingStore.getState().positions.ETHUSDT.qty).toBe(-0.5);
    const closed = useTradingStore.getState().closePosition('ethusdt');
    if (!closed.ok) throw new Error(closed.message);
    const state = useTradingStore.getState();
    expect(state.positions).toEqual({});
    expect(state.account.cash).toBeCloseTo(100_000 + state.account.realizedPnl, 6);
    expect(state.fills).toHaveLength(2);
  });
});

describe('quotes against the real data layer', () => {
  it('serves polled quotes and stays quiet for a closed market', async () => {
    vi.setSystemTime(WEEKEND_TIME);
    const { getLatestQuote, subscribeQuotes } = await loadStores();
    const listener = vi.fn();
    const unsubscribe = subscribeQuotes(['AAPL', 'EURUSD'], listener);
    try {
      const first = getLatestQuote('AAPL');
      expect(first?.marketOpen).toBe(false);
      await vi.advanceTimersByTimeAsync(40_000);
      // Nothing moves while both sessions are closed, so nothing is announced or replaced.
      expect(listener).not.toHaveBeenCalled();
      expect(getLatestQuote('AAPL')).toBe(first);
    } finally {
      unsubscribe();
    }
  });

  it('announces an open market as new prices are polled', async () => {
    const { getLatestQuote, subscribeQuotes } = await loadStores();
    const listener = vi.fn();
    const unsubscribe = subscribeQuotes(['EURUSD'], listener);
    try {
      expect(getLatestQuote('EURUSD')?.symbol).toBe('EURUSD');
      const first = getLatestQuote('EURUSD');
      await vi.advanceTimersByTimeAsync(120_000);
      expect(listener.mock.calls.length).toBeGreaterThan(0);
      const latest = getLatestQuote('EURUSD');
      expect(latest?.price).not.toBe(first?.price);
      expect(latest?.price).toBe(quoteOf('EURUSD').price);
      // About one request per poll interval, not one per tick.
      const polls = source?.requests.filter((path) => path.includes('/spark')).length ?? 0;
      expect(polls).toBeGreaterThanOrEqual(6);
      expect(polls).toBeLessThanOrEqual(12);
    } finally {
      unsubscribe();
    }
  });
});

describe('watchlists saved before perpetuals existed', () => {
  const stored = (): { version: number; state: { lists: { id: string; name: string; symbols: string[] }[]; activeListId: string } } =>
    JSON.parse(localStorage.getItem('kestrel:watchlists') ?? 'null');
  const seedOld = (lists: { id: string; name: string; symbols: string[] }[], activeListId: string): void =>
    localStorage.setItem('kestrel:watchlists', JSON.stringify({ state: { lists, activeListId }, version: 1 }));

  it('get the Perps list appended once, leaving the existing lists and the active list alone', async () => {
    seedOld(
      [
        { id: 'a', name: 'Mine', symbols: ['AAPL', 'BTCUSDT'] },
        { id: 'b', name: 'Other', symbols: ['EURUSD'] },
      ],
      'b',
    );
    const { useWatchlistStore } = await loadStores();
    const { lists, activeListId } = useWatchlistStore.getState();
    expect(lists.map((list) => list.name)).toEqual(['Mine', 'Other', 'Perps']);
    expect(lists[0]).toEqual({ id: 'a', name: 'Mine', symbols: ['AAPL', 'BTCUSDT'] });
    expect(activeListId).toBe('b');
    expect(lists[2].symbols).toHaveLength(30);
    expect(lists[2].symbols.every((symbol) => getSymbol(symbol)?.assetClass === 'perp')).toBe(true);

    // Deleting it sticks: the next start is already at the new version.
    expect(useWatchlistStore.getState().deleteList(lists[2].id).ok).toBe(true);
    expect(stored().version).toBe(3);
    const again = await loadStores();
    expect(again.useWatchlistStore.getState().lists.map((list) => list.name)).toEqual(['Mine', 'Other']);
  });

  it('are left as they are when a list is already called Perps or already holds a perpetual', async () => {
    seedOld([{ id: 'a', name: 'perps', symbols: ['AAPL'] }], 'a');
    const first = await loadStores();
    expect(first.useWatchlistStore.getState().lists).toEqual([{ id: 'a', name: 'perps', symbols: ['AAPL'] }]);

    localStorage.clear();
    seedOld([{ id: 'a', name: 'Futures', symbols: ['sol-perp', 'AAPL'] }], 'a');
    const second = await loadStores();
    expect(second.useWatchlistStore.getState().lists).toEqual([{ id: 'a', name: 'Futures', symbols: ['SOL-PERP', 'AAPL'] }]);
  });
});

describe('watchlists saved before the second batch of perpetuals', () => {
  const seedV2 = (lists: { id: string; name: string; symbols: string[] }[]): void =>
    localStorage.setItem('kestrel:watchlists', JSON.stringify({ state: { lists, activeListId: lists[0].id }, version: 2 }));

  it('get the new contracts appended to the Perps list only, after what it already holds', async () => {
    seedV2([
      { id: 'a', name: 'Mine', symbols: ['AAPL', 'BTC-PERP'] },
      { id: 'b', name: 'Perps', symbols: ['ETH-PERP', 'BTC-PERP', 'HYPE-PERP'] },
    ]);
    const { useWatchlistStore } = await loadStores();
    const [mine, perps] = useWatchlistStore.getState().lists;
    expect(mine.symbols).toEqual(['AAPL', 'BTC-PERP']);
    expect(perps.symbols.slice(0, 3)).toEqual(['ETH-PERP', 'BTC-PERP', 'HYPE-PERP']);
    expect(perps.symbols).toHaveLength(3 + 17);
    expect(perps.symbols).toContain('1000PEPE-PERP');
    expect(new Set(perps.symbols).size).toBe(perps.symbols.length);
  });

  it('leave a removed original contract removed', async () => {
    seedV2([{ id: 'b', name: 'Perps', symbols: ['ETH-PERP'] }]);
    const { useWatchlistStore } = await loadStores();
    expect(useWatchlistStore.getState().lists[0].symbols).not.toContain('BTC-PERP');
  });
});

describe('persisted round trip against the real registries', () => {
  it('restores chart, layouts, watchlists and the account after a reload', async () => {
    const first = await loadStores();
    first.useChartStore.getState().setSymbol('NVDA');
    first.useChartStore.getState().applyRangePreset('1M');
    first.useChartStore.getState().addIndicator('macd');
    first.useChartStore.getState().setDrawings('NVDA', [
      { id: 'd1', type: 'hline', points: [{ time: OPEN_TIME, price: 150 }], color: '#4f8ff7', lineWidth: 2, lineStyle: 'dashed' },
    ]);
    const saved = first.useLayoutStore.getState().saveLayoutAs('Swing setup');
    if (!saved.ok) throw new Error(saved.error);
    const list = first.useWatchlistStore.getState().lists[0];
    first.useWatchlistStore.getState().addSymbol(list.id, 'KO');
    first.useTradingStore.getState().placeOrder({ symbol: 'SOLUSDT', side: 'buy', type: 'market', qty: 5 });
    const snapshot = first.captureSnapshot();
    const account = first.toTradingState(first.useTradingStore.getState());

    const second = await loadStores();
    expect(second.captureSnapshot()).toEqual(snapshot);
    expect(second.useChartStore.getState().interval).toBe('1h');
    // A range preset is a one-off request, not a saved preference.
    expect(second.useChartStore.getState().activeRangePreset).toBeNull();
    expect(second.useChartStore.getState().rangeRequest).toBeNull();
    expect(second.useLayoutStore.getState().activeLayoutId).toBe(saved.id);
    expect(second.isLayoutDirty()).toBe(false);
    expect(second.useWatchlistStore.getState().lists[0].symbols).toContain('KO');
    expect(second.toTradingState(second.useTradingStore.getState())).toEqual(account);

    second.useChartStore.getState().toggleVolume();
    expect(second.isLayoutDirty()).toBe(true);
    expect(second.useLayoutStore.getState().loadLayout(saved.id)).toEqual({ ok: true });
    expect(second.isLayoutDirty()).toBe(false);
    expect(second.captureSnapshot()).toEqual(snapshot);
  });

  it('resetAllData returns everything to first-run state', async () => {
    const stores = await loadStores();
    stores.useChartStore.getState().setSymbol('TSLA');
    stores.useLayoutStore.getState().saveLayoutAs('Temp');
    stores.useTradingStore.getState().placeOrder({ symbol: 'BTCUSDT', side: 'buy', type: 'market', qty: 0.1 });
    stores.useUiStore.getState().setTheme('light');
    stores.resetAllData();
    expect(stores.useChartStore.getState().symbol).toBe('AAPL');
    expect(stores.useChartStore.getState().indicators.map((instance) => instance.type)).toEqual(['ema', 'ema', 'rsi']);
    expect(stores.useLayoutStore.getState().layouts).toEqual([]);
    expect(stores.useTradingStore.getState().account.cash).toBe(100_000);
    expect(stores.useTradingStore.getState().positions).toEqual({});
    expect(stores.useUiStore.getState().theme).toBe('dark');
    expect(Object.keys(localStorage).filter((key) => key.startsWith('kestrel:'))).toEqual([]);
  });

  it('resetAllData forgets the listings found abroad too: none comes back with the next one kept', async () => {
    const stores = await loadStores();
    const keptSymbols = (): string[] => (JSON.parse(localStorage.getItem('kestrel:instruments') ?? '[]') as { symbol: string }[]).map((entry) => entry.symbol);
    await data.searchWorldwide('asml');
    await data.searchWorldwide('sap');
    await data.adoptSymbol('ASML.AS');
    expect(stores.useChartStore.getState().setSymbol('ASML.AS')).toEqual({ ok: true });
    expect(keptSymbols()).toEqual(['ASML.AS']);

    stores.resetAllData();
    expect(Object.keys(localStorage).filter((key) => key.startsWith('kestrel:'))).toEqual([]);

    // The data layer saves its list again when another listing is kept: only that one is in it.
    await data.adoptSymbol('SAP.DE');
    expect(keptSymbols()).toEqual(['SAP.DE']);
  });
});
