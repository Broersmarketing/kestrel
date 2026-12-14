import { adoptSymbol, canSearchWorldwide, getDataSource, getSymbol, searchSymbols, searchWorldwide } from './index';
import { NOW_OPEN, installFakeSources } from './testing';
import type { FakeSources } from './testing';
import { ADDED_INSTRUMENTS_KEY } from './world';

let fake: FakeSources;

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

  it('leaves the symbols the app ships with alone', async () => {
    await adoptSymbol('AAPL');
    await adoptSymbol('BTCUSDT.P');
    await adoptSymbol('NOPE.XX');
    expect(localStorage.getItem(ADDED_INSTRUMENTS_KEY)).toBeNull();
    expect(fake.requests).toEqual([]);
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

  it('survive a corrupt store', async () => {
    localStorage.setItem(ADDED_INSTRUMENTS_KEY, '{not json');
    vi.resetModules();
    const reloaded = await import('./index');
    expect(reloaded.getSymbol('AAPL')).toBeDefined();
  });
});
