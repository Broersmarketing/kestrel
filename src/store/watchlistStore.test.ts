import { fakeMarket } from './testing/fakeData';
import {
  MAX_WATCHLISTS,
  MAX_WATCHLIST_SYMBOLS,
  createDefaultWatchlists,
  isInList,
  resetWatchlistStore,
  sanitizeWatchlists,
  selectActiveList,
  selectIsInList,
  useWatchlistStore,
} from './watchlistStore';

vi.mock('../data', async () => (await import('./testing/fakeData')).fakeDataModule);

const store = () => useWatchlistStore.getState();
const names = () => store().lists.map((list) => list.name);
const listNamed = (name: string) => {
  const found = store().lists.find((list) => list.name === name);
  if (!found) throw new Error(`no list named ${name}`);
  return found;
};

beforeEach(() => {
  localStorage.clear();
  fakeMarket.reset();
  resetWatchlistStore();
});

describe('seed watchlists', () => {
  it('starts with the three seed lists and the first one active', () => {
    expect(names()).toEqual(['Favourites', 'Crypto', 'Perps']);
    expect(store().activeListId).toBe(store().lists[0].id);
    expect(selectActiveList(store()).name).toBe('Favourites');
  });

  it('builds the seeds from the instrument universe', () => {
    expect(listNamed('Favourites').symbols).toEqual(['BTCUSDT', 'ETHUSDT', 'SOLUSDT', 'BNBUSDT', 'XRPUSDT', 'BTC-PERP', 'ETH-PERP', 'SOL-PERP']);
    expect(listNamed('Crypto').symbols).toEqual(['BTCUSDT', 'ETHUSDT', 'SOLUSDT', 'BNBUSDT', 'XRPUSDT', 'DOGEUSDT', 'ADAUSDT', 'LINKUSDT', 'LTCUSDT']);
    expect(listNamed('Perps').symbols).toEqual(['BTC-PERP', 'ETH-PERP', 'SOL-PERP', 'BNB-PERP', 'XRP-PERP', 'DOGE-PERP']);
  });

  it('gives every seed list a unique id, fresh on each call', () => {
    const first = createDefaultWatchlists();
    const second = createDefaultWatchlists();
    const ids = [...first, ...second].map((list) => list.id);
    expect(new Set(ids).size).toBe(6);
  });

  it('falls back to a static selection when the universe cannot be read', () => {
    fakeMarket.setFailing(true);
    const lists = createDefaultWatchlists();
    expect(lists.map((list) => list.name)).toEqual(['Favourites', 'Crypto']);
    expect(lists.every((list) => list.symbols.length > 0)).toBe(true);
  });
});

describe('createList', () => {
  it('creates an empty list, trims the name and makes it active', () => {
    const result = store().createList('  Swing   ideas ');
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(names()).toEqual(['Favourites', 'Crypto', 'Perps', 'Swing ideas']);
    expect(store().activeListId).toBe(result.id);
    expect(selectActiveList(store()).symbols).toEqual([]);
  });

  it.each([
    ['an empty name', ''],
    ['a blank name', '   '],
    ['a non-string name', 42 as unknown as string],
  ])('rejects %s', (_label, name) => {
    expect(store().createList(name)).toEqual({ ok: false, error: 'Watchlist name is required.' });
    expect(store().lists).toHaveLength(3);
  });

  it('accepts 32 characters and rejects 33', () => {
    expect(store().createList('x'.repeat(32)).ok).toBe(true);
    expect(store().createList('y'.repeat(33))).toEqual({ ok: false, error: 'Watchlist name can be at most 32 characters.' });
  });

  it('rejects a duplicate name regardless of case', () => {
    expect(store().createList('crypto')).toEqual({ ok: false, error: 'A watchlist named "crypto" already exists.' });
    expect(store().createList('  PERPS ')).toMatchObject({ ok: false });
    expect(store().lists).toHaveLength(3);
  });

  it('allows at most 20 lists', () => {
    for (let i = store().lists.length; i < MAX_WATCHLISTS; i += 1) {
      expect(store().createList(`List ${i}`).ok).toBe(true);
    }
    expect(store().lists).toHaveLength(MAX_WATCHLISTS);
    expect(store().createList('One too many')).toMatchObject({ ok: false, error: expect.stringContaining('up to 20') });
    expect(store().lists).toHaveLength(MAX_WATCHLISTS);
  });
});

describe('renameList', () => {
  it('renames a list', () => {
    const id = listNamed('Crypto').id;
    expect(store().renameList(id, ' Coins ')).toEqual({ ok: true });
    expect(names()).toEqual(['Favourites', 'Coins', 'Perps']);
  });

  it('allows keeping the name or changing only its case', () => {
    const id = listNamed('Crypto').id;
    expect(store().renameList(id, 'Crypto').ok).toBe(true);
    expect(store().renameList(id, 'CRYPTO').ok).toBe(true);
    expect(names()).toContain('CRYPTO');
  });

  it('rejects another list\'s name, an invalid name and an unknown list', () => {
    const id = listNamed('Crypto').id;
    expect(store().renameList(id, 'favourites')).toMatchObject({ ok: false });
    expect(store().renameList(id, '')).toMatchObject({ ok: false });
    expect(store().renameList(id, 'z'.repeat(40))).toMatchObject({ ok: false });
    expect(store().renameList('missing', 'Anything')).toEqual({ ok: false, error: 'That watchlist no longer exists.' });
    expect(names()).toContain('Crypto');
  });
});

describe('deleteList', () => {
  it('deletes an inactive list without changing the active one', () => {
    const active = store().activeListId;
    expect(store().deleteList(listNamed('Crypto').id)).toEqual({ ok: true });
    expect(names()).toEqual(['Favourites', 'Perps']);
    expect(store().activeListId).toBe(active);
  });

  it('moves the active list to the neighbour that takes its place', () => {
    store().setActiveList(listNamed('Crypto').id);
    store().deleteList(listNamed('Crypto').id);
    expect(selectActiveList(store()).name).toBe('Perps');
  });

  it('moves the active list to the previous neighbour when the last list is deleted', () => {
    store().setActiveList(listNamed('Perps').id);
    store().deleteList(listNamed('Perps').id);
    expect(selectActiveList(store()).name).toBe('Crypto');
  });

  it('cannot delete the last remaining list', () => {
    for (const name of ['Crypto', 'Perps']) store().deleteList(listNamed(name).id);
    expect(store().deleteList(listNamed('Favourites').id)).toEqual({ ok: false, error: 'You need at least one watchlist.' });
    expect(names()).toEqual(['Favourites']);
  });

  it('reports an unknown list', () => {
    expect(store().deleteList('missing')).toMatchObject({ ok: false });
  });
});

describe('duplicateList', () => {
  it('copies the symbols under a "copy" name, right after the original, and activates the copy', () => {
    const source = listNamed('Crypto');
    const result = store().duplicateList(source.id);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(names()).toEqual(['Favourites', 'Crypto', 'Crypto copy', 'Perps']);
    expect(listNamed('Crypto copy').symbols).toEqual(source.symbols);
    expect(listNamed('Crypto copy').symbols).not.toBe(source.symbols);
    expect(store().activeListId).toBe(result.id);
  });

  it('numbers further copies and keeps the name within 32 characters', () => {
    const id = listNamed('Crypto').id;
    store().duplicateList(id);
    store().duplicateList(id);
    expect(names()).toContain('Crypto copy 2');

    const long = store().createList('L'.repeat(32));
    if (!long.ok) throw new Error('setup failed');
    store().duplicateList(long.id);
    const copy = store().lists.find((list) => list.name.endsWith(' copy') && list.name.startsWith('LLL'));
    expect(copy?.name).toHaveLength(32);
  });

  it('fails for an unknown list or when the list limit is reached', () => {
    expect(store().duplicateList('missing')).toMatchObject({ ok: false });
    for (let i = store().lists.length; i < MAX_WATCHLISTS; i += 1) store().createList(`List ${i}`);
    expect(store().duplicateList(listNamed('Crypto').id)).toMatchObject({ ok: false });
  });
});

describe('setActiveList', () => {
  it('activates a known list and ignores unknown ids', () => {
    const id = listNamed('Crypto').id;
    store().setActiveList(id);
    expect(store().activeListId).toBe(id);
    store().setActiveList('missing');
    expect(store().activeListId).toBe(id);
  });
});

describe('symbols', () => {
  it('adds a symbol by canonical ticker, case-insensitively', () => {
    const id = listNamed('Crypto').id;
    expect(store().addSymbol(id, ' avaxusdt ')).toEqual({ ok: true });
    expect(listNamed('Crypto').symbols).toEqual(['BTCUSDT', 'ETHUSDT', 'SOLUSDT', 'BNBUSDT', 'XRPUSDT', 'DOGEUSDT', 'ADAUSDT', 'LINKUSDT', 'LTCUSDT', 'AVAXUSDT']);
  });

  it('rejects unknown symbols, duplicates and unknown lists', () => {
    const id = listNamed('Crypto').id;
    expect(store().addSymbol(id, 'NOPE')).toEqual({ ok: false, error: '"NOPE" is not a known symbol.' });
    expect(store().addSymbol(id, '')).toEqual({ ok: false, error: 'Choose a symbol to add.' });
    expect(store().addSymbol(id, 'btcusdt')).toEqual({ ok: false, error: 'BTCUSDT is already in "Crypto".' });
    expect(store().addSymbol('missing', 'AVAXUSDT')).toEqual({ ok: false, error: 'That watchlist no longer exists.' });
    expect(listNamed('Crypto').symbols).toEqual(['BTCUSDT', 'ETHUSDT', 'SOLUSDT', 'BNBUSDT', 'XRPUSDT', 'DOGEUSDT', 'ADAUSDT', 'LINKUSDT', 'LTCUSDT']);
  });

  it('fails cleanly when the data layer is unavailable', () => {
    fakeMarket.setFailing(true);
    expect(store().addSymbol(listNamed('Crypto').id, 'AVAXUSDT')).toMatchObject({ ok: false });
  });

  it('holds at most 100 symbols per list', () => {
    const id = listNamed('Crypto').id;
    const filler = Array.from({ length: MAX_WATCHLIST_SYMBOLS }, (_, i) => `SYM${i}`);
    useWatchlistStore.setState({
      lists: store().lists.map((list) => (list.id === id ? { ...list, symbols: filler } : list)),
    });
    expect(store().addSymbol(id, 'BTCUSDT')).toEqual({ ok: false, error: 'A watchlist can hold up to 100 symbols.' });
  });

  it('removes a symbol case-insensitively and ignores absent ones', () => {
    const id = listNamed('Crypto').id;
    store().removeSymbol(id, 'ethusdt');
    expect(listNamed('Crypto').symbols).toEqual(['BTCUSDT', 'SOLUSDT', 'BNBUSDT', 'XRPUSDT', 'DOGEUSDT', 'ADAUSDT', 'LINKUSDT', 'LTCUSDT']);
    const before = store().lists;
    store().removeSymbol(id, 'AVAXUSDT');
    store().removeSymbol('missing', 'BTCUSDT');
    expect(store().lists).toBe(before);
  });

  it('reorders symbols and clamps the target index', () => {
    const id = listNamed('Perps').id;
    store().moveSymbol(id, 0, 2);
    expect(listNamed('Perps').symbols).toEqual(['ETH-PERP', 'SOL-PERP', 'BTC-PERP', 'BNB-PERP', 'XRP-PERP', 'DOGE-PERP']);
    store().moveSymbol(id, 5, 0);
    expect(listNamed('Perps').symbols).toEqual(['DOGE-PERP', 'ETH-PERP', 'SOL-PERP', 'BTC-PERP', 'BNB-PERP', 'XRP-PERP']);
    store().moveSymbol(id, 0, 99);
    expect(listNamed('Perps').symbols).toEqual(['ETH-PERP', 'SOL-PERP', 'BTC-PERP', 'BNB-PERP', 'XRP-PERP', 'DOGE-PERP']);
    store().moveSymbol(id, 1, -5);
    expect(listNamed('Perps').symbols[0]).toBe('SOL-PERP');
  });

  it('ignores moves that change nothing or start out of range', () => {
    const id = listNamed('Perps').id;
    const before = store().lists;
    store().moveSymbol(id, 2, 2);
    store().moveSymbol(id, -1, 0);
    store().moveSymbol(id, 6, 0);
    store().moveSymbol(id, 1.5, 0);
    store().moveSymbol('missing', 0, 1);
    expect(store().lists).toBe(before);
  });

  it('toggles a symbol in and out', () => {
    const id = listNamed('Crypto').id;
    expect(store().toggleSymbol(id, 'avaxusdt')).toEqual({ ok: true, added: true });
    expect(isInList(store(), id, 'AVAXUSDT')).toBe(true);
    expect(store().toggleSymbol(id, 'AVAXUSDT')).toEqual({ ok: true, added: false });
    expect(isInList(store(), id, 'AVAXUSDT')).toBe(false);
    expect(store().toggleSymbol(id, 'NOPE')).toMatchObject({ ok: false });
  });

  it('answers membership questions', () => {
    const id = listNamed('Crypto').id;
    expect(isInList(store(), id, 'btcusdt')).toBe(true);
    expect(isInList(store(), id, 'AVAXUSDT')).toBe(false);
    expect(isInList(store(), 'missing', 'BTCUSDT')).toBe(false);
    expect(selectIsInList(id, 'ETHUSDT')(store())).toBe(true);
  });
});

describe('sanitizeWatchlists', () => {
  const fallback = { lists: [{ id: 'f', name: 'Fallback', symbols: [] }], activeListId: 'f' };

  it('returns the fallback for anything that is not usable', () => {
    for (const raw of [undefined, null, 'x', 3, [], {}, { lists: 'nope' }, { lists: [] }, { lists: [null, 1, 'a'] }]) {
      expect(sanitizeWatchlists(raw, fallback)).toBe(fallback);
    }
  });

  it('drops unknown symbols and repeats, and canonicalises tickers', () => {
    const result = sanitizeWatchlists(
      { lists: [{ id: 'a', name: 'Mine', symbols: ['btcusdt', 'BTCUSDT', 'NOPE', 7, null, 'ethusdt'] }], activeListId: 'a' },
      fallback,
    );
    expect(result).toEqual({ lists: [{ id: 'a', name: 'Mine', symbols: ['BTCUSDT', 'ETHUSDT'] }], activeListId: 'a' });
  });

  it('repairs ids, names and the active id', () => {
    const result = sanitizeWatchlists(
      {
        lists: [
          { id: 'a', name: 'Same', symbols: [] },
          { id: 'a', name: 'same', symbols: 'oops' },
          { name: '', symbols: [] },
          { id: 5, name: 'n'.repeat(50) },
        ],
        activeListId: 'gone',
      },
      fallback,
    );
    expect(result.lists.map((list) => list.name)).toEqual(['Same', 'same 2', 'Watchlist', 'n'.repeat(32)]);
    expect(new Set(result.lists.map((list) => list.id)).size).toBe(4);
    expect(result.lists[0].id).toBe('a');
    expect(result.lists.every((list) => Array.isArray(list.symbols))).toBe(true);
    expect(result.activeListId).toBe('a');
  });

  it('caps the number of lists and the symbols per list', () => {
    const many = Array.from({ length: 30 }, (_, i) => ({ id: `id${i}`, name: `List ${i}`, symbols: [] }));
    expect(sanitizeWatchlists({ lists: many }, fallback).lists).toHaveLength(MAX_WATCHLISTS);

    fakeMarket.setFailing(true);
    const symbols = Array.from({ length: 150 }, (_, i) => `SYM${i}`);
    const capped = sanitizeWatchlists({ lists: [{ id: 'a', name: 'Big', symbols }] }, fallback);
    expect(capped.lists[0].symbols).toHaveLength(MAX_WATCHLIST_SYMBOLS);
  });

  it('keeps ticker-shaped symbols when the universe cannot be consulted', () => {
    fakeMarket.setFailing(true);
    const result = sanitizeWatchlists(
      { lists: [{ id: 'a', name: 'Mine', symbols: ['btcusdt', 'not a ticker!', '<script>'] }] },
      fallback,
    );
    expect(result.lists[0].symbols).toEqual(['BTCUSDT']);
  });
});
