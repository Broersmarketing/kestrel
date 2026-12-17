/**
 * Hydration tests. Each test seeds localStorage, then loads a FRESH copy of the store modules
 * (stores hydrate when their module is first evaluated) and inspects the result.
 */
import { fakeMarket } from './testing/fakeData';

vi.mock('../data', async () => (await import('./testing/fakeData')).fakeDataModule);
vi.mock('../indicators', async () => (await import('./testing/fakeIndicators')).fakeIndicatorsModule);

const KEYS = ['kestrel:watchlists', 'kestrel:chart', 'kestrel:layouts', 'kestrel:trading', 'kestrel:ui'] as const;

async function loadStores() {
  vi.resetModules();
  return import('./index');
}

function seed(key: string, state: unknown, version: number | undefined = 1): void {
  localStorage.setItem(key, JSON.stringify(version === undefined ? { state } : { state, version }));
}

function stored(key: string): { state: Record<string, unknown>; version: number } {
  const raw = localStorage.getItem(key);
  if (raw === null) throw new Error(`nothing stored under ${key}`);
  return JSON.parse(raw) as { state: Record<string, unknown>; version: number };
}

const drawing = (id: string) => ({
  id,
  type: 'trendline',
  points: [
    { time: 1, price: 2 },
    { time: 3, price: 4 },
  ],
  color: '#4f8ff7',
  lineWidth: 2,
  lineStyle: 'solid',
});

beforeEach(() => {
  localStorage.clear();
  fakeMarket.reset();
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe('first run', () => {
  it('starts from defaults and writes nothing until something changes', async () => {
    const stores = await loadStores();
    expect(stores.useWatchlistStore.getState().lists).toHaveLength(3);
    expect(stores.useChartStore.getState().symbol).toBe('BTCUSDT');
    expect(stores.useChartStore.getState().indicators).toHaveLength(3);
    expect(stores.useLayoutStore.getState().layouts).toEqual([]);
    expect(stores.useTradingStore.getState().account.cash).toBe(100_000);
    expect(stores.useUiStore.getState().theme).toBe('dark');
    expect(localStorage.length).toBe(0);
  });
});

describe('a layout saved before the chart was ever changed', () => {
  it('still matches the chart after a reload', async () => {
    // First run: nothing is stored, and the default indicators get fresh ids on every load.
    const first = await loadStores();
    expect(localStorage.getItem('kestrel:chart')).toBeNull();
    const saved = first.useLayoutStore.getState().saveLayoutAs('Default');
    if (!saved.ok) throw new Error(saved.error);
    expect(first.isLayoutDirty()).toBe(false);
    // Saving the layout stored the chart it describes as well.
    expect(stored('kestrel:chart').state.indicators).toEqual(first.useChartStore.getState().indicators);

    const second = await loadStores();
    expect(second.useLayoutStore.getState().activeLayoutId).toBe(saved.id);
    expect(second.useChartStore.getState().indicators).toEqual(first.useChartStore.getState().indicators);
    expect(second.isLayoutDirty()).toBe(false);
  });

  it('also holds after a full reset', async () => {
    const first = await loadStores();
    first.useChartStore.getState().setSymbol('ETHUSDT');
    first.resetAllData();
    expect(localStorage.getItem('kestrel:chart')).toBeNull();
    const saved = first.useLayoutStore.getState().saveLayoutAs('Fresh');
    if (!saved.ok) throw new Error(saved.error);

    const second = await loadStores();
    expect(second.useChartStore.getState().symbol).toBe('BTCUSDT');
    expect(second.isLayoutDirty()).toBe(false);
  });

  it('also holds when the active layout is overwritten while the chart is not in storage', async () => {
    const first = await loadStores();
    const saved = first.useLayoutStore.getState().saveLayoutAs('Kept');
    if (!saved.ok) throw new Error(saved.error);
    first.clearPersistedData();
    expect(first.useLayoutStore.getState().saveActiveLayout()).toEqual({ ok: true });
    expect(localStorage.getItem('kestrel:chart')).not.toBeNull();

    const second = await loadStores();
    expect(second.useLayoutStore.getState().activeLayoutId).toBe(saved.id);
    expect(second.isLayoutDirty()).toBe(false);
  });

  it('does not notify chart subscribers when it stores the chart', async () => {
    const stores = await loadStores();
    const listener = vi.fn();
    const unsubscribe = stores.useChartStore.subscribe(listener);
    stores.useLayoutStore.getState().saveLayoutAs('Quiet');
    stores.useLayoutStore.getState().saveActiveLayout();
    unsubscribe();
    expect(listener).not.toHaveBeenCalled();
  });
});

describe('round trip', () => {
  it('restores what each store persisted, under versioned kestrel: keys', async () => {
    const first = await loadStores();
    const created = first.useWatchlistStore.getState().createList('Swing');
    if (!created.ok) throw new Error(created.error);
    first.useWatchlistStore.getState().addSymbol(created.id, 'solusdt');
    first.useChartStore.getState().setSymbol('ETHUSDT');
    first.useChartStore.getState().setInterval('4h');
    first.useChartStore.getState().setDrawings('ETHUSDT', [drawing('d1') as never]);
    first.useChartStore.getState().addIndicator('macd');
    first.useLayoutStore.getState().saveLayoutAs('Mine');
    first.useTradingStore.getState().placeOrder({ symbol: 'BTCUSDT', side: 'buy', type: 'market', qty: 10 });
    first.useTradingStore.getState().placeOrder({ symbol: 'BTCUSDT', side: 'sell', type: 'limit', qty: 10, limitPrice: 250 });
    first.useUiStore.getState().setTheme('light');
    first.useUiStore.getState().setBottomPanelHeight(400);

    // Watchlists are at version 3 since perpetuals were added (twice); the other stores are still at 1.
    for (const key of KEYS) expect(stored(key).version).toBe(key === 'kestrel:watchlists' ? 3 : 1);
    const chartBefore = first.captureSnapshot();
    const tradingBefore = first.toTradingState(first.useTradingStore.getState());

    const second = await loadStores();
    expect(second.useWatchlistStore).not.toBe(first.useWatchlistStore);
    const lists = second.useWatchlistStore.getState();
    expect(lists.lists.map((list) => list.name)).toEqual(['Favourites', 'Crypto', 'Perps', 'Swing']);
    expect(lists.activeListId).toBe(created.id);
    expect(second.selectActiveList(lists).symbols).toEqual(['SOLUSDT']);
    expect(second.captureSnapshot()).toEqual(chartBefore);
    expect(second.useChartStore.getState().recentSymbols).toEqual(['ETHUSDT', 'BTCUSDT']);
    expect(second.useLayoutStore.getState().layouts.map((layout) => layout.name)).toEqual(['Mine']);
    expect(second.isLayoutDirty()).toBe(false);
    expect(second.toTradingState(second.useTradingStore.getState())).toEqual(tradingBefore);
    expect(second.useUiStore.getState()).toMatchObject({ theme: 'light', bottomPanelHeight: 400 });
  });

  it('keeps ephemeral state out of storage', async () => {
    const stores = await loadStores();
    const chart = stores.useChartStore.getState();
    chart.setDrawings('BTCUSDT', [drawing('d1') as never]);
    chart.selectDrawing('d1');
    chart.applyRangePreset('1M');
    stores.useChartStore.getState().setActiveTool('fib');
    stores.useUiStore.getState().openDialog('settings');
    stores.useUiStore.getState().setMobileView('trade');
    stores.useUiStore.getState().prefillOrderTicket({ side: 'buy', price: 10 });

    expect(Object.keys(stored('kestrel:chart').state).sort()).toEqual([
      'chartType',
      'drawingStyle',
      'drawingsBySymbol',
      'drawingsVisible',
      'indicators',
      'interval',
      'magnet',
      'recentSymbols',
      'showVolume',
      'symbol',
    ]);
    expect(Object.keys(stored('kestrel:ui').state).sort()).toEqual([
      'bottomPanelHeight',
      'bottomPanelOpen',
      'bottomPanelTab',
      'palette',
      'sidebarOpen',
      'sidebarTab',
      'theme',
    ]);

    const reloaded = await loadStores();
    expect(reloaded.useChartStore.getState()).toMatchObject({
      activeTool: 'cursor',
      selectedDrawingId: null,
      rangeRequest: null,
      activeRangePreset: null,
      canUndo: false,
      canRedo: false,
      interval: '1h',
    });
    expect(reloaded.useUiStore.getState()).toMatchObject({ settingsOpen: false, mobileView: 'chart', orderTicketPrefill: null });
  });
});

describe('corrupt storage', () => {
  it.each([
    ['truncated JSON', '{"state":{"lists":[{"id":"a"'],
    ['plain text', 'hello'],
    ['an empty string', ''],
    ['a JSON number', '42'],
    ['JSON null', 'null'],
    ['a JSON array', '[1,2,3]'],
    ['an object without state', '{"version":1}'],
    ['a null state', '{"state":null,"version":1}'],
    ['a string state', '{"state":"oops","version":1}'],
    ['an array state', '{"state":[],"version":1}'],
  ])('falls back to defaults for %s in every key', async (_label, raw) => {
    for (const key of KEYS) localStorage.setItem(key, raw);
    const stores = await loadStores();
    expect(stores.useWatchlistStore.getState().lists.map((list) => list.name)).toEqual(['Favourites', 'Crypto', 'Perps']);
    expect(stores.useChartStore.getState()).toMatchObject({ symbol: 'BTCUSDT', interval: '1D', chartType: 'candles' });
    expect(stores.useChartStore.getState().indicators).toHaveLength(3);
    expect(stores.useLayoutStore.getState()).toMatchObject({ layouts: [], activeLayoutId: null });
    expect(stores.toTradingState(stores.useTradingStore.getState())).toEqual({
      account: { startingCash: 100_000, cash: 100_000, realizedPnl: 0 },
      positions: {},
      orders: [],
      fills: [],
      seq: 0,
    });
    expect(stores.useUiStore.getState()).toMatchObject({ theme: 'dark', palette: 'classic', bottomPanelHeight: 280 });
    // The stores are fully usable afterwards.
    expect(stores.useChartStore.getState().setSymbol('ETHUSDT')).toEqual({ ok: true });
    expect(stores.useWatchlistStore.getState().createList('Works').ok).toBe(true);
  });

  it('repairs wrong field types one by one instead of discarding everything', async () => {
    seed('kestrel:watchlists', {
      lists: [{ id: 7, name: null, symbols: ['BTCUSDT', 'BTCUSDT', {}, 'ethusdt'] }, 'junk', { id: 'ok', name: 'Kept', symbols: 'none' }],
      activeListId: { nested: true },
    });
    seed('kestrel:chart', {
      symbol: 123,
      interval: '4h',
      chartType: ['candles'],
      showVolume: 'no',
      magnet: true,
      indicators: { 0: 'ema' },
      drawingsBySymbol: 'none',
      drawingsVisible: null,
      drawingStyle: 'thick',
      recentSymbols: 'BTCUSDT',
    });
    seed('kestrel:ui', { theme: 'neon', palette: 'cb', sidebarOpen: 'yes', sidebarTab: 'details', bottomPanelHeight: 99_999, bottomPanelTab: 5 });

    const stores = await loadStores();
    const lists = stores.useWatchlistStore.getState();
    expect(lists.lists.map((list) => [list.name, list.symbols])).toEqual([
      ['Watchlist', ['BTCUSDT', 'ETHUSDT']],
      ['Kept', []],
      // Saved before perpetuals joined the universe: the migration appends their list.
      ['Perps', ['BTC-PERP', 'ETH-PERP', 'SOL-PERP', 'BNB-PERP', 'XRP-PERP', 'DOGE-PERP']],
    ]);
    expect(lists.activeListId).toBe(lists.lists[0].id);

    const chart = stores.useChartStore.getState();
    expect(chart).toMatchObject({
      symbol: 'BTCUSDT',
      interval: '4h',
      chartType: 'candles',
      showVolume: true,
      magnet: true,
      drawingsBySymbol: {},
      drawingsVisible: true,
      drawingStyle: stores.DEFAULT_DRAWING_STYLE,
      recentSymbols: ['BTCUSDT'],
    });
    expect(chart.indicators.map((instance) => instance.type)).toEqual(['ema', 'ema', 'rsi']);

    expect(stores.useUiStore.getState()).toMatchObject({
      theme: 'dark',
      palette: 'cb',
      sidebarOpen: true,
      sidebarTab: 'details',
      bottomPanelHeight: stores.BOTTOM_PANEL_MAX_HEIGHT,
      bottomPanelTab: 'ticket',
    });
  });

  it('drops unknown symbols everywhere', async () => {
    seed('kestrel:watchlists', { lists: [{ id: 'a', name: 'Mixed', symbols: ['BTCUSDT', 'DELISTED', 'avaxusdt', ''] }], activeListId: 'a' });
    seed('kestrel:chart', {
      symbol: 'DELISTED',
      drawingsBySymbol: { DELISTED: [drawing('x')], ethusdt: [drawing('y')] },
      recentSymbols: ['DELISTED', 'SOLUSDT'],
    });
    seed('kestrel:layouts', {
      layouts: [{ id: 'l', name: 'Old', createdAt: 1, updatedAt: 2, snapshot: { symbol: 'DELISTED', interval: '1h', drawingsBySymbol: { DELISTED: [drawing('z')] } } }],
      activeLayoutId: 'l',
    });
    seed('kestrel:trading', {
      account: { startingCash: 100_000, cash: 90_000, realizedPnl: 0 },
      positions: {
        DELISTED: { symbol: 'DELISTED', qty: 5, avgPrice: 10, openedAt: 1, cost: 50 },
        'BNB-PERP': { symbol: 'BNB-PERP', qty: 1, avgPrice: 5_000, openedAt: 1, cost: 5_000 },
        BTCUSDT: { symbol: 'BTCUSDT', qty: 10, avgPrice: 200, openedAt: 1, cost: 2_000 },
      },
      orders: [
        { id: 'ord-1', symbol: 'DELISTED', side: 'buy', type: 'market', qty: 1, status: 'working', createdAt: 1, updatedAt: 1 },
        { id: 'ord-2', symbol: 'BTCUSDT', side: 'sell', type: 'limit', qty: 10, limitPrice: 250, status: 'working', createdAt: 1, updatedAt: 1 },
      ],
      fills: [{ id: 'fill-3', orderId: 'ord-0', symbol: 'DELISTED', side: 'buy', qty: 5, price: 10, time: 1, realizedPnl: 0 }],
      seq: 3,
    });

    const stores = await loadStores();
    expect(stores.useWatchlistStore.getState().lists[0].symbols).toEqual(['BTCUSDT', 'AVAXUSDT']);
    const chart = stores.useChartStore.getState();
    expect(chart.symbol).toBe('BTCUSDT');
    expect(Object.keys(chart.drawingsBySymbol)).toEqual(['ETHUSDT']);
    expect(chart.recentSymbols).toEqual(['BTCUSDT', 'SOLUSDT']);
    const layout = stores.useLayoutStore.getState().layouts[0];
    expect(layout.snapshot).toMatchObject({ symbol: 'BTCUSDT', interval: '1h', drawingsBySymbol: {} });
    const trading = stores.useTradingStore.getState();
    expect(Object.keys(trading.positions).sort()).toEqual(['BNB-PERP', 'BTCUSDT']);
    expect(trading.orders.map((order) => order.id)).toEqual(['ord-2']);
    expect(trading.fills).toEqual([]);
  });

  it('removes duplicate ids and trims oversized arrays', async () => {
    seed('kestrel:watchlists', {
      lists: Array.from({ length: 45 }, (_, i) => ({ id: i % 2 === 0 ? 'dup' : `id${i}`, name: `List ${i}`, symbols: ['BTCUSDT'] })),
      activeListId: 'dup',
    });
    seed('kestrel:chart', {
      symbol: 'BTCUSDT',
      indicators: Array.from({ length: 40 }, () => ({ id: 'same', type: 'sma', params: { period: 5 }, colors: ['#4f8ff7'], visible: true })),
      drawingsBySymbol: { BTCUSDT: Array.from({ length: 500 }, (_, i) => drawing(i < 300 ? `d${i}` : 'dup')) },
      recentSymbols: ['BTCUSDT', 'ETHUSDT', 'SOLUSDT', 'ADAUSDT', 'XRPUSDT', 'LTCUSDT', 'BTC-PERP', 'ETH-PERP', 'SOL-PERP', 'XRP-PERP'],
    });
    seed('kestrel:trading', {
      account: { startingCash: 100_000, cash: 100_000, realizedPnl: 0 },
      positions: {},
      orders: [
        ...Array.from({ length: 80 }, (_, i) => ({ id: `ord-${i + 1}`, symbol: 'BTCUSDT', side: 'buy', type: 'limit', qty: 1, limitPrice: 50, status: 'working', createdAt: i, updatedAt: i })),
        ...Array.from({ length: 700 }, (_, i) => ({ id: `ord-${i + 100}`, symbol: 'BTCUSDT', side: 'buy', type: 'market', qty: 1, status: 'cancelled', createdAt: i, updatedAt: i })),
        { id: 'ord-1', symbol: 'BTCUSDT', side: 'buy', type: 'market', qty: 1, status: 'cancelled', createdAt: 0, updatedAt: 0 },
      ],
      fills: Array.from({ length: 900 }, (_, i) => ({ id: `fill-${i + 1000}`, orderId: 'ord-1', symbol: 'BTCUSDT', side: 'buy', qty: 1, price: 10, time: i, realizedPnl: 0 })),
      seq: 2,
    });

    const stores = await loadStores();
    const lists = stores.useWatchlistStore.getState().lists;
    expect(lists).toHaveLength(stores.MAX_WATCHLISTS);
    expect(new Set(lists.map((list) => list.id)).size).toBe(stores.MAX_WATCHLISTS);

    const chart = stores.useChartStore.getState();
    expect(chart.indicators).toHaveLength(stores.MAX_INDICATORS);
    expect(new Set(chart.indicators.map((instance) => instance.id)).size).toBe(stores.MAX_INDICATORS);
    expect(chart.drawingsBySymbol.BTCUSDT).toHaveLength(stores.MAX_DRAWINGS_PER_SYMBOL);
    expect(new Set(chart.drawingsBySymbol.BTCUSDT.map((entry) => entry.id)).size).toBe(stores.MAX_DRAWINGS_PER_SYMBOL);
    expect(chart.recentSymbols).toHaveLength(stores.MAX_RECENT_SYMBOLS);

    const trading = stores.useTradingStore.getState();
    expect(stores.selectWorkingOrders(trading)).toHaveLength(stores.MAX_WORKING_ORDERS);
    expect(trading.orders).toHaveLength(stores.MAX_ORDER_HISTORY);
    expect(new Set(trading.orders.map((order) => order.id)).size).toBe(stores.MAX_ORDER_HISTORY);
    expect(trading.fills).toHaveLength(stores.MAX_FILL_HISTORY);
    expect(trading.fills[trading.fills.length - 1].id).toBe('fill-1899');
    // New ids can never collide with restored ones.
    expect(trading.seq).toBeGreaterThanOrEqual(1899);
  });

  it('resets the whole account when the cash ledger is unusable', async () => {
    seed('kestrel:trading', {
      account: { startingCash: 100_000, cash: 'lots', realizedPnl: 0 },
      positions: { BTCUSDT: { symbol: 'BTCUSDT', qty: 10, avgPrice: 200, openedAt: 1, cost: 2_000 } },
      orders: [],
      fills: [],
      seq: 9,
    });
    const stores = await loadStores();
    expect(stores.toTradingState(stores.useTradingStore.getState())).toEqual({
      account: { startingCash: 100_000, cash: 100_000, realizedPnl: 0 },
      positions: {},
      orders: [],
      fills: [],
      seq: 0,
    });
  });

  it('drops malformed orders, fills and positions but keeps the valid ones', async () => {
    seed('kestrel:trading', {
      account: { startingCash: 100_000, cash: 98_000.004, realizedPnl: 0 },
      positions: [
        { symbol: 'BTCUSDT', qty: 10, avgPrice: 200, openedAt: 5 },
        { symbol: 'ETHUSDT', qty: 0, avgPrice: 400 },
        { symbol: 'SOLUSDT', qty: 'ten', avgPrice: 120 },
        { symbol: 'ADAUSDT', qty: 3, avgPrice: -1 },
        { symbol: 'btcusdt', qty: 99, avgPrice: 1 },
      ],
      orders: [
        { id: 'ord-1', symbol: 'BTCUSDT', side: 'buy', type: 'limit', qty: 1, status: 'working', createdAt: 1, updatedAt: 1 },
        { id: 'ord-2', symbol: 'BTCUSDT', side: 'hold', type: 'market', qty: 1, status: 'working', createdAt: 1, updatedAt: 1 },
        { id: 'ord-3', symbol: 'BTCUSDT', side: 'buy', type: 'market', qty: -1, status: 'working', createdAt: 1, updatedAt: 1 },
        { id: 'ord-4', symbol: 'BTCUSDT', side: 'buy', type: 'market', qty: 1, status: 'filled', createdAt: 1, updatedAt: 2 },
        { id: 'ord-5', symbol: 'BTCUSDT', side: 'buy', type: 'market', qty: 1, status: 'pending', createdAt: 1, updatedAt: 2 },
        { id: 'ord-6', symbol: 'BTCUSDT', side: 'sell', type: 'stop', qty: 2, stopPrice: 150, status: 'working', createdAt: 'x', updatedAt: null },
        { id: 'ord-7', symbol: 'BTCUSDT', side: 'buy', type: 'market', qty: 1, status: 'rejected', createdAt: 3, updatedAt: 3 },
        null,
      ],
      fills: [
        { id: 'fill-8', orderId: 'ord-4', symbol: 'BTCUSDT', side: 'buy', qty: 10, price: 200, time: 5, realizedPnl: 'none' },
        { id: 'fill-9', orderId: 'ord-4', symbol: 'BTCUSDT', side: 'buy', qty: 10, price: 0, time: 5, realizedPnl: 0 },
        { orderId: 'ord-4', symbol: 'BTCUSDT', side: 'buy', qty: 10, price: 5, time: 5 },
      ],
      seq: 'many',
    });
    const stores = await loadStores();
    const trading = stores.useTradingStore.getState();
    expect(trading.account).toEqual({ startingCash: 100_000, cash: 98_000, realizedPnl: 0 });
    expect(trading.positions).toEqual({ BTCUSDT: { symbol: 'BTCUSDT', qty: 10, avgPrice: 200, openedAt: 5, cost: 2_000 } });
    expect(trading.orders).toEqual([
      { id: 'ord-6', symbol: 'BTCUSDT', side: 'sell', type: 'stop', qty: 2, stopPrice: 150, status: 'working', createdAt: 0, updatedAt: 0 },
      { id: 'ord-7', symbol: 'BTCUSDT', side: 'buy', type: 'market', qty: 1, status: 'rejected', createdAt: 3, updatedAt: 3, rejectReason: 'The order was rejected.' },
    ]);
    expect(trading.fills).toEqual([
      { id: 'fill-8', orderId: 'ord-4', symbol: 'BTCUSDT', side: 'buy', qty: 10, price: 200, time: 5, realizedPnl: 0 },
    ]);
    expect(trading.seq).toBe(8);

    // The restored account keeps working: the next order gets a fresh id.
    const next = trading.placeOrder({ symbol: 'BTCUSDT', side: 'buy', type: 'market', qty: 1 });
    expect(next.ok && next.order.id).toBe('ord-9');
  });

  it('puts hand-edited quantities back on the instrument’s quantity grid so positions stay closable', async () => {
    seed('kestrel:trading', {
      account: { startingCash: 100_000, cash: 90_000, realizedPnl: 0 },
      positions: {
        BTCUSDT: { symbol: 'BTCUSDT', qty: 10.4, avgPrice: 200, openedAt: 1, cost: 2_080 },
        ETHUSDT: { symbol: 'ETHUSDT', qty: 0.3, avgPrice: 400, openedAt: 1, cost: 120 },
        AVAXUSDT: { symbol: 'AVAXUSDT', qty: -0.12345678, avgPrice: 65_000, openedAt: 1, cost: -8_024.69 },
        DOTUSDT: { symbol: 'DOTUSDT', qty: 0.1 + 0.2, avgPrice: 3_200, openedAt: 1, cost: 960 },
      },
      orders: [
        { id: 'ord-1', symbol: 'BTCUSDT', side: 'sell', type: 'limit', qty: 2.6, limitPrice: 250, status: 'working', createdAt: 1, updatedAt: 1 },
        { id: 'ord-2', symbol: 'BTCUSDT', side: 'sell', type: 'limit', qty: 0.2, limitPrice: 250, status: 'working', createdAt: 1, updatedAt: 1 },
      ],
      fills: [],
      seq: 2,
    });
    const stores = await loadStores();
    const trading = stores.useTradingStore.getState();
    // Whole shares only: 10.4 becomes 10 (cost rebuilt), 0.3 rounds to nothing and is dropped.
    expect(trading.positions.BTCUSDT).toMatchObject({ qty: 10, cost: 2_000 });
    expect(trading.positions.ETHUSDT).toBeUndefined();
    // Four decimals for the fake crypto instruments; a clean quantity keeps its stored cost.
    expect(trading.positions.AVAXUSDT).toMatchObject({ qty: -0.1235, cost: -8_027.5 });
    expect(trading.positions.DOTUSDT).toMatchObject({ qty: 0.3, cost: 960 });
    expect(trading.orders.map((order) => [order.id, order.qty])).toEqual([['ord-1', 3]]);

    for (const symbol of ['BTCUSDT', 'AVAXUSDT', 'DOTUSDT']) {
      const closed = trading.closePosition(symbol);
      expect(closed.ok && closed.order.status).toBe('filled');
    }
    expect(stores.useTradingStore.getState().positions).toEqual({});
  });
});

describe('versions', () => {
  it('reads an unversioned or older payload through the sanitiser and rewrites it at the current version', async () => {
    seed('kestrel:watchlists', { lists: [{ id: 'a', name: 'Legacy', symbols: ['btcusdt', 'GONE'] }], activeListId: 'a' }, 0);
    seed('kestrel:ui', { theme: 'light' }, undefined);
    const stores = await loadStores();
    // The migration appends the Perps list to a payload saved before perpetuals.
    const legacy = { id: 'a', name: 'Legacy', symbols: ['BTCUSDT'] };
    const perps = expect.objectContaining({ name: 'Perps' });
    expect(stores.useWatchlistStore.getState().lists).toEqual([legacy, perps]);
    expect(stores.useUiStore.getState().theme).toBe('light');
    expect(stored('kestrel:watchlists')).toEqual({
      version: 3,
      state: { lists: [legacy, perps], activeListId: 'a' },
    });
    expect(stored('kestrel:ui').version).toBe(1);
  });

  it('reads a payload from a newer version on a best-effort basis', async () => {
    seed('kestrel:chart', { symbol: 'SOLUSDT', interval: '1h', somethingNew: { nested: true }, chartType: 'heatmap' }, 99);
    const stores = await loadStores();
    expect(stores.useChartStore.getState()).toMatchObject({ symbol: 'SOLUSDT', interval: '1h', chartType: 'candles' });
    expect('somethingNew' in stores.useChartStore.getState()).toBe(false);
  });
});

describe('unavailable storage', () => {
  it('keeps working in memory when writes fail (quota exceeded)', async () => {
    const stores = await loadStores();
    const setItem = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new DOMException('The quota has been exceeded.', 'QuotaExceededError');
    });
    expect(stores.useChartStore.getState().setSymbol('ETHUSDT')).toEqual({ ok: true });
    expect(stores.useWatchlistStore.getState().createList('In memory').ok).toBe(true);
    stores.useUiStore.getState().setTheme('light');
    expect(setItem).toHaveBeenCalled();
    expect(stores.useChartStore.getState().symbol).toBe('ETHUSDT');
    expect(stores.useUiStore.getState().theme).toBe('light');
    expect(localStorage.getItem('kestrel:chart')).toBeNull();
  });

  it('starts from defaults when reads throw', async () => {
    seed('kestrel:chart', { symbol: 'ETHUSDT' });
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new DOMException('Access denied.', 'SecurityError');
    });
    const stores = await loadStores();
    expect(stores.useChartStore.getState().symbol).toBe('BTCUSDT');
    expect(stores.useChartStore.getState().setSymbol('SOLUSDT')).toEqual({ ok: true });
  });

  it('starts and works when localStorage itself cannot be accessed', async () => {
    const descriptor = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
    Object.defineProperty(globalThis, 'localStorage', {
      configurable: true,
      get() {
        throw new DOMException('Storage is disabled.', 'SecurityError');
      },
    });
    try {
      expect(() => globalThis.localStorage).toThrow();
      const stores = await loadStores();
      expect(stores.useWatchlistStore.getState().lists).toHaveLength(3);
      expect(stores.useChartStore.getState().setSymbol('ETHUSDT')).toEqual({ ok: true });
      expect(stores.useTradingStore.getState().placeOrder({ symbol: 'BTCUSDT', side: 'buy', type: 'market', qty: 1 }).ok).toBe(true);
      expect(() => stores.resetAllData()).not.toThrow();
      expect(stores.useChartStore.getState().symbol).toBe('BTCUSDT');
    } finally {
      if (descriptor) Object.defineProperty(globalThis, 'localStorage', descriptor);
    }
  });
});

describe('resetAllData', () => {
  it('clears every kestrel: key, leaves other keys alone and restores defaults', async () => {
    const stores = await loadStores();
    localStorage.setItem('someone-else', 'keep me');
    localStorage.setItem('kestrel:stray', 'remove me');
    stores.useWatchlistStore.getState().createList('Temp');
    stores.useChartStore.getState().setSymbol('ETHUSDT');
    stores.useChartStore.getState().setDrawings('ETHUSDT', [drawing('d') as never]);
    stores.useLayoutStore.getState().saveLayoutAs('Temp');
    stores.useTradingStore.getState().placeOrder({ symbol: 'BTCUSDT', side: 'buy', type: 'market', qty: 10 });
    stores.useUiStore.getState().setTheme('light');
    stores.useUiStore.getState().openDialog('layouts');
    const oldIndicatorIds = stores.useChartStore.getState().indicators.map((instance) => instance.id);
    for (const key of KEYS) expect(localStorage.getItem(key)).not.toBeNull();

    stores.resetAllData();

    for (const key of [...KEYS, 'kestrel:stray']) expect(localStorage.getItem(key)).toBeNull();
    expect(localStorage.getItem('someone-else')).toBe('keep me');
    expect(stores.useWatchlistStore.getState().lists.map((list) => list.name)).toEqual(['Favourites', 'Crypto', 'Perps']);
    const chart = stores.useChartStore.getState();
    expect(chart).toMatchObject({ symbol: 'BTCUSDT', drawingsBySymbol: {}, recentSymbols: ['BTCUSDT'], canUndo: false });
    expect(chart.indicators).toHaveLength(3);
    expect(chart.indicators.some((instance) => oldIndicatorIds.includes(instance.id))).toBe(false);
    expect(stores.useLayoutStore.getState()).toMatchObject({ layouts: [], activeLayoutId: null });
    expect(stores.useTradingStore.getState()).toMatchObject({ positions: {}, orders: [], fills: [], seq: 0 });
    expect(stores.useTradingStore.getState().account.cash).toBe(100_000);
    expect(stores.useUiStore.getState()).toMatchObject({ theme: 'dark', layoutsOpen: false });

    // A reload after the reset is a clean first run.
    const reloaded = await loadStores();
    expect(reloaded.useChartStore.getState().symbol).toBe('BTCUSDT');
    expect(reloaded.useLayoutStore.getState().layouts).toEqual([]);
  });
});
