import {
  adoptSymbol,
  canSearchWorldwide,
  fetchCandles,
  forgetKeptSymbols,
  getCandles,
  getDataSource,
  getSymbol,
  getUniverseVersion,
  keepSymbolsInUse,
  searchSymbols,
  searchWorldwide,
  subscribeUniverse,
} from './index';
import { NOW_OPEN, installFakeSources } from './testing';
import type { FakeSources } from './testing';
import { ADDED_INSTRUMENTS_KEY } from './world';

let fake: FakeSources;

async function settle(): Promise<void> {
  for (let i = 0; i < 30; i += 1) await Promise.resolve();
}

/** A kept entry as the app stores it, on the Tokyo exchange. */
function tokyo(symbol: string, overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return { symbol, name: `Company ${symbol}`, kind: 'stock', exchange: 'JPX', category: 'Stock', currency: 'JPY', pricePrecision: 1, checked: true, ...overrides };
}

function stored(): { symbol: string; currency: string; pricePrecision: number; checked: boolean }[] {
  return JSON.parse(localStorage.getItem(ADDED_INSTRUMENTS_KEY) ?? '[]') as { symbol: string; currency: string; pricePrecision: number; checked: boolean }[];
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(NOW_OPEN);
  localStorage.clear();
  fake = installFakeSources();
});

afterEach(() => {
  fake.uninstall();
  localStorage.clear();
  vi.useRealTimers();
});

describe('searchWorldwide', () => {
  it('finds listings on the exchanges abroad the app knows, and leaves out US and unknown venues', async () => {
    const found = await searchWorldwide('asml');
    expect(found.map((info) => info.symbol)).toEqual(['ASML.AS']);
    expect(found[0]).toMatchObject({
      name: 'ASML Holding N.V.',
      exchange: 'AMSTERDAM',
      currency: 'EUR',
      session: 'ams',
      assetClass: 'stock',
      category: 'Technology',
      tradable: false,
    });
    // Frankfurt's floor (SIE.F) is not one of the exchanges the app describes.
    expect((await searchWorldwide('siemens')).map((info) => info.symbol)).toEqual([]);
    expect(getDataSource('ASML.AS')).toMatchObject({ kind: 'delayed', label: 'Yahoo Finance · delayed' });
  });

  it('adds what it finds to the symbol list for this visit only, without keeping it', async () => {
    expect(getSymbol('SHEL.L')).toBeUndefined();
    await searchWorldwide('shell');
    expect(getSymbol('SHEL.L')).toMatchObject({ exchange: 'LSE', currency: 'GBp', session: 'lse' });
    expect(searchSymbols('shel').map((info) => info.symbol)).toContain('SHEL.L');
    expect(localStorage.getItem(ADDED_INSTRUMENTS_KEY)).toBeNull();
  });

  it('adds what it finds in one go, so the symbol search is indexed again once', async () => {
    const before = getUniverseVersion();
    let calls = 0;
    const stop = subscribeUniverse(() => {
      calls += 1;
    });
    expect((await searchWorldwide('.l')).map((info) => info.symbol)).toEqual(['CSPX.L', 'SHEL.L']);
    expect(calls).toBe(1);
    expect(getUniverseVersion()).toBe(before + 1);
    // Found again: nothing new.
    await searchWorldwide('.l');
    expect(calls).toBe(1);
    stop();
    expect(searchSymbols('.l').map((info) => info.symbol)).toEqual(expect.arrayContaining(['CSPX.L', 'SHEL.L']));

    // A refined description replaces the old one in the search too.
    await adoptSymbol('CSPX.L');
    expect(searchSymbols('cspx')[0]).toMatchObject({ symbol: 'CSPX.L', currency: 'USD' });
  });

  it('only asks Yahoo Finance for a query of two characters or more', async () => {
    expect(canSearchWorldwide('a')).toBe(false);
    expect(canSearchWorldwide(' as ')).toBe(true);
    expect(await searchWorldwide(' a ')).toEqual([]);
    expect(fake.requests.some((path) => path.startsWith('/v1/finance/search'))).toBe(false);
  });

  it('rejects when Yahoo Finance cannot be reached, and on abort', async () => {
    fake.failWith('network', 'yahoo');
    await expect(searchWorldwide('asml')).rejects.toMatchObject({ kind: 'network' });
    fake.failWith(null);
    const controller = new AbortController();
    const pending = searchWorldwide('asml', controller.signal);
    controller.abort();
    await expect(pending).rejects.toMatchObject({ name: 'AbortError' });
  });
});

describe('adoptSymbol', () => {
  it('keeps a symbol once used and checks its currency and decimals with Yahoo Finance', async () => {
    await searchWorldwide('cspx');
    // London's listings are in pence unless the chart data says otherwise.
    expect(getSymbol('CSPX.L')).toMatchObject({ currency: 'GBp', pricePrecision: 2, tradable: false, assetClass: 'etf', exchange: 'LSE' });

    await adoptSymbol('CSPX.L');
    // The fund trades in dollars in London, so it can be paper traded.
    expect(getSymbol('CSPX.L')).toMatchObject({ currency: 'USD', pricePrecision: 2, tradable: true });
    expect(stored()).toEqual([expect.objectContaining({ symbol: 'CSPX.L', currency: 'USD', pricePrecision: 2, checked: true })]);

    // Checked once: using it again asks nothing.
    const asked = fake.requests.length;
    await adoptSymbol('CSPX.L');
    expect(fake.requests.length).toBe(asked);
  });

  it('keeps the symbol unchecked when the check fails, and checks it again next time', async () => {
    await searchWorldwide('sap');
    fake.failWith('network', 'yahoo');
    await adoptSymbol('SAP.DE');
    expect(stored()).toEqual([expect.objectContaining({ symbol: 'SAP.DE', checked: false })]);
    fake.failWith(null);
    await adoptSymbol('SAP.DE');
    expect(stored()).toEqual([expect.objectContaining({ symbol: 'SAP.DE', currency: 'EUR', checked: true })]);
  });

  it('rounds bars to the decimals Yahoo Finance confirmed, not the two a search result starts with', async () => {
    await searchWorldwide('toyota');
    expect(getSymbol('7203.T')?.pricePrecision).toBe(2);
    // Charted straight away: the bars wait for the check.
    const bars = await fetchCandles('7203.T', '1D', { count: 50 });
    expect(getSymbol('7203.T')?.pricePrecision).toBe(1);
    expect(bars.length).toBeGreaterThan(0);
    for (const bar of bars) expect(Math.round(bar.close * 10) / 10).toBe(bar.close);
  });

  it('loads bars again that were rounded before the decimals were known', async () => {
    await searchWorldwide('toyota');
    fake.failWith('network', 'yahoo');
    await adoptSymbol('7203.T');
    fake.failWith(null);
    // Within a minute of the failed check, the bars do not wait for another one: two decimals.
    const early = await fetchCandles('7203.T', '1D', { count: 50 });
    expect(getSymbol('7203.T')?.pricePrecision).toBe(2);
    expect(early.some((bar) => Math.round(bar.close * 10) / 10 !== bar.close)).toBe(true);
    expect(getCandles('7203.T', '1D', { count: 5 })).toHaveLength(5);

    // Picked again: the check comes through, and the bars rounded to two decimals are let go.
    await adoptSymbol('7203.T');
    expect(getSymbol('7203.T')?.pricePrecision).toBe(1);
    expect(getCandles('7203.T', '1D', { count: 5 })).toEqual([]);
    const bars = await fetchCandles('7203.T', '1D', { count: 50 });
    expect(bars).toHaveLength(early.length);
    for (const bar of bars) expect(Math.round(bar.close * 10) / 10).toBe(bar.close);
    expect(getCandles('7203.T', '1D', { count: 5 })).toHaveLength(5);
  });

  it('leaves a listing unconfirmed when the answer names no currency, and does not keep asking', async () => {
    await searchWorldwide('novo');
    expect(getSymbol('NOVO-B.CO')).toMatchObject({ currency: 'DKK', pricePrecision: 2, tradable: false });
    await adoptSymbol('NOVO-B.CO');
    // The decimals the answer did give are used; the currency stays the exchange's usual one.
    expect(getSymbol('NOVO-B.CO')).toMatchObject({ currency: 'DKK', pricePrecision: 1, tradable: false });
    expect(stored()).toEqual([expect.objectContaining({ symbol: 'NOVO-B.CO', currency: 'DKK', pricePrecision: 1, checked: false })]);

    // Its bars do not wait for another check, a minute later or half an hour later.
    const checks = (): number => fake.requests.filter((path) => path.includes('NOVO-B.CO') && path.includes('range=5d')).length;
    expect(checks()).toBe(1);
    vi.setSystemTime(NOW_OPEN + 61_000);
    await fetchCandles('NOVO-B.CO', '1D', { count: 10 });
    keepSymbolsInUse(['NOVO-B.CO']);
    vi.setSystemTime(NOW_OPEN + 30 * 60_000);
    await fetchCandles('NOVO-B.CO', '1h', { count: 10 });
    await settle();
    expect(checks()).toBe(1);

    // After an hour it is asked once more, and at once when it is picked again.
    vi.setSystemTime(NOW_OPEN + 61 * 60_000);
    await fetchCandles('NOVO-B.CO', '5m', { count: 10 });
    expect(checks()).toBe(2);
    await adoptSymbol('NOVO-B.CO');
    expect(checks()).toBe(3);
  });

  it('leaves the symbols the app ships with alone', async () => {
    await adoptSymbol('AAPL');
    await adoptSymbol('BTCUSDT.P');
    await adoptSymbol('NOPE.XX');
    expect(localStorage.getItem(ADDED_INSTRUMENTS_KEY)).toBeNull();
    expect(fake.requests).toEqual([]);
  });
});

describe('keepSymbolsInUse', () => {
  it('keeps a symbol saved state refers to, however it got there, and checks it', async () => {
    await searchWorldwide('cspx');
    keepSymbolsInUse(['AAPL', 'CSPX.L', 'NOPE.XX']);
    expect(stored()).toEqual([expect.objectContaining({ symbol: 'CSPX.L', checked: false })]);
    await settle();
    expect(stored()).toEqual([expect.objectContaining({ symbol: 'CSPX.L', currency: 'USD', checked: true })]);
    expect(getSymbol('CSPX.L')?.tradable).toBe(true);
  });

  it('checks a symbol whose check failed again a minute later', async () => {
    await searchWorldwide('cspx');
    fake.failWith('network', 'yahoo');
    await adoptSymbol('CSPX.L');
    fake.failWith(null);
    const asked = fake.requests.length;
    keepSymbolsInUse(['CSPX.L']);
    await settle();
    expect(fake.requests.length).toBe(asked);
    expect(getSymbol('CSPX.L')?.tradable).toBe(false);

    vi.setSystemTime(NOW_OPEN + 61_000);
    keepSymbolsInUse(['CSPX.L']);
    await settle();
    expect(getSymbol('CSPX.L')).toMatchObject({ currency: 'USD', tradable: true });
  });
});

describe('kept symbols', () => {
  it('are known again after a reload, and broken or built-in entries are skipped', async () => {
    localStorage.setItem(
      ADDED_INSTRUMENTS_KEY,
      JSON.stringify([
        { symbol: '7203.T', name: 'Toyota Motor Corporation', kind: 'stock', exchange: 'JPX', category: 'Consumer Cyclical', currency: 'JPY', pricePrecision: 1, checked: true },
        { symbol: 'AAPL', name: 'Not Apple', kind: 'stock', exchange: 'JPX', category: 'Stock', currency: 'JPY', pricePrecision: 2, checked: true },
        { symbol: 'BAD.T', name: 'Unknown exchange', kind: 'stock', exchange: 'XXX', category: 'Stock', currency: 'JPY', pricePrecision: 2, checked: true },
        { symbol: 'lower.t', name: 'Bad ticker', kind: 'stock', exchange: 'JPX', category: 'Stock', currency: 'JPY', pricePrecision: 2, checked: true },
        'nonsense',
      ]),
    );
    vi.resetModules();
    const reloaded = await import('./index');
    expect(reloaded.getSymbol('7203.T')).toMatchObject({ exchange: 'TOKYO', currency: 'JPY', pricePrecision: 1, session: 'jpx' });
    expect(reloaded.getSymbol('AAPL')?.name).toBe('Apple Inc.');
    expect(reloaded.getSymbol('BAD.T')).toBeUndefined();
    expect(reloaded.getSymbol('LOWER.T')).toBeUndefined();
  });

  it('are view-only until Yahoo Finance confirmed their currency', async () => {
    localStorage.setItem(ADDED_INSTRUMENTS_KEY, JSON.stringify([tokyo('1111.T', { currency: 'USD', checked: false }), tokyo('2222.T', { currency: 'USD' })]));
    vi.resetModules();
    const reloaded = await import('./index');
    expect(reloaded.getSymbol('1111.T')).toMatchObject({ currency: 'USD', tradable: false });
    expect(reloaded.getSymbol('2222.T')).toMatchObject({ currency: 'USD', tradable: true });
  });

  it('never drop one saved state refers to to make room, and drop none before the stores have said which', async () => {
    const many = Array.from({ length: 301 }, (_, i) => tokyo(`A${String(i).padStart(3, '0')}.T`));
    localStorage.setItem(ADDED_INSTRUMENTS_KEY, JSON.stringify(many));
    vi.resetModules();
    let reloaded = await import('./index');
    await reloaded.adoptSymbol('A150.T');
    expect(stored()).toHaveLength(301);

    vi.resetModules();
    reloaded = await import('./index');
    reloaded.keepSymbolsInUse(['A000.T', 'AAPL']);
    await reloaded.adoptSymbol('A100.T');
    const symbols = stored().map((entry) => entry.symbol);
    expect(symbols).toHaveLength(300);
    // The least recently used that nothing refers to goes; the oldest, still in use, stays.
    expect(symbols[0]).toBe('A000.T');
    expect(symbols).not.toContain('A001.T');
    expect(symbols[symbols.length - 1]).toBe('A100.T');
    expect(reloaded.getSymbol('A001.T')).toBeDefined();
  });

  it('are forgotten when everything is erased, and not written back with the next one kept', async () => {
    await searchWorldwide('asml');
    await searchWorldwide('sap');
    await adoptSymbol('ASML.AS');
    keepSymbolsInUse(['ASML.AS']);
    expect(stored().map((entry) => entry.symbol)).toEqual(['ASML.AS']);

    // "Erase everything": the stores no longer refer to it, storage is cleared, the data layer is told.
    keepSymbolsInUse([]);
    localStorage.clear();
    forgetKeptSymbols();
    expect(localStorage.getItem(ADDED_INSTRUMENTS_KEY)).toBeNull();

    // The next listing kept is the only one stored; the forgotten one is still known this visit.
    await adoptSymbol('SAP.DE');
    expect(stored().map((entry) => entry.symbol)).toEqual(['SAP.DE']);
    expect(getSymbol('ASML.AS')?.symbol).toBe('ASML.AS');
    await adoptSymbol('ASML.AS');
    expect(stored().map((entry) => entry.symbol)).toEqual(['SAP.DE', 'ASML.AS']);
  });

  it('survive a corrupt store', async () => {
    localStorage.setItem(ADDED_INSTRUMENTS_KEY, '{not json');
    vi.resetModules();
    const reloaded = await import('./index');
    expect(reloaded.getSymbol('AAPL')).toBeDefined();
  });
});
