/**
 * Watchlists: named, ordered lists of symbols, one of which is active.
 *
 * Persisted under `kestrel:watchlists`. Everything read back from storage is validated: unknown
 * symbols are dropped, ids and names are made unique, sizes are capped, and if no usable list
 * survives the seed lists are restored.
 */
import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import { uid } from '../lib/id';
import type { SymbolInfo } from '../types';
import { findSymbol, resolveStoredSymbol, symbolUniverse } from './market';
import type { MigrationSteps } from './migrate';
import { runMigrations } from './migrate';
import type { ActionResult } from './result';
import { fail, ok } from './result';
import { createSafeStorage, storageKey } from './storage';
import { copyName, isRecord, moveItem, repairName, validateName } from './validate';

/** Most watchlists a user can keep. */
export const MAX_WATCHLISTS = 20;
/** Most symbols in one watchlist. */
export const MAX_WATCHLIST_SYMBOLS = 100;

const STORAGE_NAME = storageKey('watchlists');
const VERSION = 3;
/** Name of the seed list of crypto perpetuals. */
const PERPS_LIST_NAME = 'Perps';

/** Every perpetual of the instrument universe, in display order. Empty if the universe cannot be read. */
function allPerpSymbols(): string[] {
  return symbolUniverse()
    .filter((info) => info.assetClass === 'perp')
    .map((info) => info.symbol);
}

/**
 * The contracts of the "Perps" seed list: the most traded ones. The universe holds every perpetual
 * Binance lists (hundreds), far more than a watchlist should start with.
 */
const PERPS_PICKS: readonly string[] = [
  'BTC-PERP', 'ETH-PERP', 'SOL-PERP', 'BNB-PERP', 'XRP-PERP', 'DOGE-PERP', 'ADA-PERP', 'AVAX-PERP', 'LINK-PERP', 'LTC-PERP',
  'SUI-PERP', 'DOT-PERP', 'ZEC-PERP', 'HYPE-PERP', 'NEAR-PERP', '1000PEPE-PERP', 'ENA-PERP', 'UNI-PERP', 'ETC-PERP', 'AAVE-PERP',
  'WLD-PERP', 'TRUMP-PERP', 'XMR-PERP', 'FIL-PERP', 'TRX-PERP', 'APT-PERP', 'ARB-PERP', 'BCH-PERP', 'TAO-PERP', 'ONDO-PERP',
];

/** The seed "Perps" list: the picks that exist in the universe. Empty if the universe cannot be read. */
function perpSymbols(): string[] {
  const all = new Set(allPerpSymbols());
  return PERPS_PICKS.filter((symbol) => all.has(symbol)).slice(0, MAX_WATCHLIST_SYMBOLS);
}

/**
 * Version 1 -> 2: crypto perpetuals joined the universe. Watchlists saved before that get the
 * "Perps" seed list appended once, so the new instruments are visible without searching. Nothing
 * is added when a list of that name exists, when a list already holds a perpetual, or when the
 * maximum number of lists is reached; existing lists and the active list are left alone.
 */
function addPerpsList(state: unknown): unknown {
  if (!isRecord(state) || !Array.isArray(state.lists)) return state;
  const perps = perpSymbols();
  if (perps.length === 0 || state.lists.length >= MAX_WATCHLISTS) return state;
  const perpSet = new Set(allPerpSymbols());
  for (const entry of state.lists) {
    if (!isRecord(entry)) continue;
    if (typeof entry.name === 'string' && entry.name.trim().toLowerCase() === PERPS_LIST_NAME.toLowerCase()) return state;
    if (Array.isArray(entry.symbols) && entry.symbols.some((symbol) => typeof symbol === 'string' && perpSet.has(symbol.trim().toUpperCase()))) return state;
  }
  return { ...state, lists: [...state.lists, { id: uid('wl'), name: PERPS_LIST_NAME, symbols: perps }] };
}

/** Perpetuals that joined the universe after the Perps seed list was first written (version 3). */
const PERPS_ADDED_IN_V3: readonly string[] = [
  'ZEC-PERP', 'HYPE-PERP', 'NEAR-PERP', '1000PEPE-PERP', 'ENA-PERP', 'UNI-PERP', 'ETC-PERP', 'AAVE-PERP', 'WLD-PERP',
  'TRUMP-PERP', 'XMR-PERP', 'FIL-PERP', 'TRX-PERP', 'APT-PERP', 'ARB-PERP', 'BCH-PERP', 'TAO-PERP', 'ONDO-PERP',
];

/**
 * Version 2 -> 3: more perpetuals joined the universe. A list called "Perps" that already holds a
 * perpetual gets the new ones appended (those it does not hold yet, up to the size limit), so they
 * show up where the others are. Every other list, and the order of what is already in the Perps
 * list, is left alone.
 */
function addNewPerps(state: unknown): unknown {
  if (!isRecord(state) || !Array.isArray(state.lists)) return state;
  const known = new Set(allPerpSymbols());
  const added = PERPS_ADDED_IN_V3.filter((symbol) => known.has(symbol));
  if (added.length === 0) return state;
  const lists = state.lists.map((entry) => {
    if (!isRecord(entry) || typeof entry.name !== 'string' || entry.name.trim().toLowerCase() !== PERPS_LIST_NAME.toLowerCase()) return entry;
    if (!Array.isArray(entry.symbols)) return entry;
    const present = new Set(entry.symbols.map((symbol) => (typeof symbol === 'string' ? symbol.trim().toUpperCase() : symbol)));
    if (![...present].some((symbol) => typeof symbol === 'string' && known.has(symbol))) return entry;
    const room = Math.max(0, MAX_WATCHLIST_SYMBOLS - entry.symbols.length);
    const extra = added.filter((symbol) => !present.has(symbol)).slice(0, room);
    return extra.length === 0 ? entry : { ...entry, symbols: [...entry.symbols, ...extra] };
  });
  return { ...state, lists };
}

/** Shape changes between persisted versions, keyed by the version they upgrade from. */
const MIGRATIONS: MigrationSteps = { 1: addPerpsList, 2: addNewPerps };

/** A named, ordered list of canonical tickers without repeats. */
export interface Watchlist {
  id: string;
  name: string;
  symbols: string[];
}

interface WatchlistData {
  lists: Watchlist[];
  /** Always the id of an entry in `lists`. */
  activeListId: string;
}

/** State and actions of `useWatchlistStore`. */
export interface WatchlistState extends WatchlistData {
  /**
   * Creates an empty list and makes it active. The name is trimmed, must be 1-32 characters and
   * unique ignoring case; at most MAX_WATCHLISTS lists can exist.
   */
  createList(name: string): ActionResult<{ id: string }>;
  /** Renames a list (same name rules; keeping the current name, or changing only its case, is allowed). */
  renameList(id: string, name: string): ActionResult;
  /**
   * Deletes a list. The last remaining list cannot be deleted. When the active list is deleted
   * the list that takes its position becomes active (or the previous one if it was last).
   */
  deleteList(id: string): ActionResult;
  /** Copies a list as '<name> copy', places it right after the original and makes it active. */
  duplicateList(id: string): ActionResult<{ id: string }>;
  /** Makes a list active. Unknown ids are ignored. */
  setActiveList(id: string): void;
  /**
   * Appends a symbol to a list. The symbol is looked up case-insensitively and stored as its
   * canonical ticker. Fails for an unknown list, an unknown symbol, a symbol already in the list,
   * or a list that already holds MAX_WATCHLIST_SYMBOLS.
   */
  addSymbol(listId: string, symbol: string): ActionResult;
  /** Removes a symbol (case-insensitive). No-op when the list or symbol is not found. */
  removeSymbol(listId: string, symbol: string): void;
  /** Moves the symbol at `fromIndex` to `toIndex` (clamped). No-op for an out-of-range `fromIndex`. */
  moveSymbol(listId: string, fromIndex: number, toIndex: number): void;
  /** Adds the symbol if absent, removes it if present. `added` tells which happened. */
  toggleSymbol(listId: string, symbol: string): ActionResult<{ added: boolean }>;
}

const FAVOURITE_PICKS = ['AAPL', 'MSFT', 'NVDA', 'SPY', 'QQQ', 'EURUSD', 'USDJPY', 'BTCUSDT', 'ETHUSDT', 'SPX'];
const TECH_PICKS = ['AAPL', 'MSFT', 'NVDA', 'GOOGL', 'AMZN', 'META', 'TSLA', 'AMD', 'NFLX', 'QQQ'];
const CRYPTO_PICKS = ['BTCUSDT', 'ETHUSDT', 'SOLUSDT'];
/** The seed "Crypto" list. */
const CRYPTO_SEED = ['BTCUSDT', 'ETHUSDT', 'SOLUSDT', 'XRPUSDT', 'ADAUSDT', 'DOGEUSDT', 'LINKUSDT', 'LTCUSDT'];
const MACRO_PICKS = ['EURUSD', 'GBPUSD', 'USDJPY', 'SPX', 'NDX', 'GLD', 'TLT'];
const MACRO_ETFS = ['GLD', 'TLT'];

function pushUnique(target: string[], symbols: readonly string[], limit: number): void {
  for (const symbol of symbols) {
    if (target.length >= limit) return;
    if (!target.includes(symbol)) target.push(symbol);
  }
}

function known(picks: readonly string[], universe: readonly SymbolInfo[]): string[] {
  const byTicker = new Set(universe.map((info) => info.symbol));
  return picks.filter((symbol) => byTicker.has(symbol));
}

/**
 * The seed watchlists of a first run, with fresh ids: "Favourites" (a cross-asset mix of about
 * ten), "US Tech", "Crypto", "Perps" (crypto perpetuals, when the universe has any) and
 * "FX & Macro" (currency pairs, indices and the gold / long-bond ETFs). They are built from the instrument universe, so only symbols that exist are included and
 * a thin list is topped up from the matching asset class. If the universe cannot be read, a
 * static selection is used instead.
 */
export function createDefaultWatchlists(): Watchlist[] {
  const universe = symbolUniverse();
  const list = (name: string, symbols: string[]): Watchlist => ({ id: uid('wl'), name, symbols });
  if (universe.length === 0) {
    return [
      list('Favourites', [...FAVOURITE_PICKS]),
      list('US Tech', [...TECH_PICKS]),
      list('Crypto', [...CRYPTO_PICKS]),
      list('FX & Macro', [...MACRO_PICKS]),
    ];
  }
  const ofClass = (assetClass: SymbolInfo['assetClass']) =>
    universe.filter((info) => info.assetClass === assetClass).map((info) => info.symbol);

  const favourites = known(FAVOURITE_PICKS, universe);
  if (favourites.length < 6) {
    for (const assetClass of ['stock', 'etf', 'forex', 'crypto', 'index'] as const) {
      pushUnique(favourites, ofClass(assetClass).slice(0, 2), 10);
    }
  }

  const tech = known(TECH_PICKS, universe);
  if (tech.length < 4) {
    const stocks = universe.filter((info) => info.assetClass === 'stock');
    pushUnique(tech, stocks.filter((info) => /tech/i.test(info.category)).map((info) => info.symbol), 10);
    pushUnique(tech, stocks.map((info) => info.symbol), 10);
  }

  // The universe also holds hundreds of Binance spot pairs: start with the major coins only.
  const crypto = known(CRYPTO_SEED, universe);
  if (crypto.length < 3) pushUnique(crypto, ofClass('crypto'), CRYPTO_SEED.length);

  const macro: string[] = [];
  pushUnique(macro, ofClass('forex'), MAX_WATCHLIST_SYMBOLS);
  pushUnique(macro, ofClass('index'), MAX_WATCHLIST_SYMBOLS);
  pushUnique(macro, known(MACRO_ETFS, universe), MAX_WATCHLIST_SYMBOLS);

  const perps = perpSymbols();

  return [
    list('Favourites', favourites),
    list('US Tech', tech),
    list('Crypto', crypto),
    ...(perps.length > 0 ? [list(PERPS_LIST_NAME, perps)] : []),
    list('FX & Macro', macro),
  ];
}

function defaultData(): WatchlistData {
  const lists = createDefaultWatchlists();
  return { lists, activeListId: lists[0].id };
}

function sanitizeSymbols(raw: unknown): string[] {
  if (!Array.isArray(raw)) return [];
  const out: string[] = [];
  for (const candidate of raw) {
    if (out.length >= MAX_WATCHLIST_SYMBOLS) break;
    const symbol = resolveStoredSymbol(candidate);
    if (symbol !== null && !out.includes(symbol)) out.push(symbol);
  }
  return out;
}

/**
 * Valid watchlist data from untrusted storage.
 *  - `lists` must be an array; entries that are not objects are dropped; at most MAX_WATCHLISTS.
 *  - A missing or repeated id is replaced; a missing, over-long or repeated name is repaired.
 *  - Symbols are resolved to canonical tickers; unknown ones and repeats are dropped; each list
 *    is capped at MAX_WATCHLIST_SYMBOLS.
 *  - If no list survives, `fallback` is returned whole.
 *  - `activeListId` must name a surviving list, otherwise the first list becomes active.
 */
export function sanitizeWatchlists(raw: unknown, fallback: WatchlistData): WatchlistData {
  if (!isRecord(raw) || !Array.isArray(raw.lists)) return fallback;
  const lists: Watchlist[] = [];
  const ids = new Set<string>();
  for (const candidate of raw.lists) {
    if (lists.length >= MAX_WATCHLISTS) break;
    if (!isRecord(candidate)) continue;
    let id = typeof candidate.id === 'string' && candidate.id !== '' && candidate.id.length <= 64 ? candidate.id : '';
    while (id === '' || ids.has(id)) id = uid('wl');
    ids.add(id);
    const name = repairName(candidate.name, lists.map((entry) => entry.name), 'Watchlist');
    lists.push({ id, name, symbols: sanitizeSymbols(candidate.symbols) });
  }
  if (lists.length === 0) return fallback;
  const activeListId =
    typeof raw.activeListId === 'string' && ids.has(raw.activeListId) ? raw.activeListId : lists[0].id;
  return { lists, activeListId };
}

function otherNames(lists: readonly Watchlist[], exceptId?: string): string[] {
  return lists.filter((entry) => entry.id !== exceptId).map((entry) => entry.name);
}

function withList(lists: readonly Watchlist[], id: string, update: (entry: Watchlist) => Watchlist): Watchlist[] {
  return lists.map((entry) => (entry.id === id ? update(entry) : entry));
}

/** Watchlist store hook. See `WatchlistState` for the actions. */
export const useWatchlistStore = create<WatchlistState>()(
  persist(
    (set, get) => ({
      ...defaultData(),

      createList(name) {
        const { lists } = get();
        if (lists.length >= MAX_WATCHLISTS) {
          return fail(`You can keep up to ${MAX_WATCHLISTS} watchlists. Delete one to add another.`);
        }
        const checked = validateName(name, otherNames(lists), 'Watchlist');
        if (!checked.ok) return checked;
        const id = uid('wl');
        set({ lists: [...lists, { id, name: checked.name, symbols: [] }], activeListId: id });
        return ok({ id });
      },

      renameList(id, name) {
        const { lists } = get();
        if (!lists.some((entry) => entry.id === id)) return fail('That watchlist no longer exists.');
        const checked = validateName(name, otherNames(lists, id), 'Watchlist');
        if (!checked.ok) return checked;
        set({ lists: withList(lists, id, (entry) => ({ ...entry, name: checked.name })) });
        return ok();
      },

      deleteList(id) {
        const { lists, activeListId } = get();
        const index = lists.findIndex((entry) => entry.id === id);
        if (index === -1) return fail('That watchlist no longer exists.');
        if (lists.length <= 1) return fail('You need at least one watchlist.');
        const remaining = lists.filter((entry) => entry.id !== id);
        const nextActive =
          activeListId === id ? remaining[Math.min(index, remaining.length - 1)].id : activeListId;
        set({ lists: remaining, activeListId: nextActive });
        return ok();
      },

      duplicateList(id) {
        const { lists } = get();
        const index = lists.findIndex((entry) => entry.id === id);
        if (index === -1) return fail('That watchlist no longer exists.');
        if (lists.length >= MAX_WATCHLISTS) {
          return fail(`You can keep up to ${MAX_WATCHLISTS} watchlists. Delete one to add another.`);
        }
        const source = lists[index];
        const copy: Watchlist = { id: uid('wl'), name: copyName(source.name, otherNames(lists)), symbols: [...source.symbols] };
        const next = lists.slice();
        next.splice(index + 1, 0, copy);
        set({ lists: next, activeListId: copy.id });
        return ok({ id: copy.id });
      },

      setActiveList(id) {
        const { lists, activeListId } = get();
        if (id === activeListId || !lists.some((entry) => entry.id === id)) return;
        set({ activeListId: id });
      },

      addSymbol(listId, symbol) {
        const { lists } = get();
        const target = lists.find((entry) => entry.id === listId);
        if (!target) return fail('That watchlist no longer exists.');
        const info = findSymbol(symbol);
        if (!info) {
          const label = typeof symbol === 'string' && symbol.trim() !== '' ? `"${symbol.trim()}" is not a known symbol.` : 'Choose a symbol to add.';
          return fail(label);
        }
        if (target.symbols.includes(info.symbol)) return fail(`${info.symbol} is already in "${target.name}".`);
        if (target.symbols.length >= MAX_WATCHLIST_SYMBOLS) {
          return fail(`A watchlist can hold up to ${MAX_WATCHLIST_SYMBOLS} symbols.`);
        }
        set({ lists: withList(lists, listId, (entry) => ({ ...entry, symbols: [...entry.symbols, info.symbol] })) });
        return ok();
      },

      removeSymbol(listId, symbol) {
        const { lists } = get();
        const target = lists.find((entry) => entry.id === listId);
        if (!target || typeof symbol !== 'string') return;
        const ticker = symbol.trim().toUpperCase();
        if (!target.symbols.some((entry) => entry.toUpperCase() === ticker)) return;
        set({
          lists: withList(lists, listId, (entry) => ({
            ...entry,
            symbols: entry.symbols.filter((item) => item.toUpperCase() !== ticker),
          })),
        });
      },

      moveSymbol(listId, fromIndex, toIndex) {
        const { lists } = get();
        const target = lists.find((entry) => entry.id === listId);
        if (!target) return;
        const moved = moveItem(target.symbols, fromIndex, toIndex);
        if (moved === target.symbols) return;
        set({ lists: withList(lists, listId, (entry) => ({ ...entry, symbols: [...moved] })) });
      },

      toggleSymbol(listId, symbol) {
        const state = get();
        if (isInList(state, listId, symbol)) {
          state.removeSymbol(listId, symbol);
          return ok({ added: false });
        }
        const added = state.addSymbol(listId, symbol);
        return added.ok ? ok({ added: true }) : added;
      },
    }),
    {
      name: STORAGE_NAME,
      version: VERSION,
      storage: createSafeStorage<WatchlistData>(),
      partialize: (state): WatchlistData => ({ lists: state.lists, activeListId: state.activeListId }),
      migrate: (persisted, version) => runMigrations(persisted, version, VERSION, MIGRATIONS) as WatchlistData,
      merge: (persisted, current) => ({
        ...current,
        ...sanitizeWatchlists(persisted, { lists: current.lists, activeListId: current.activeListId }),
      }),
    },
  ),
);

/** True when `symbol` (case-insensitive) is in the list with id `listId`. False for an unknown list. */
export function isInList(state: Pick<WatchlistState, 'lists'>, listId: string, symbol: string): boolean {
  if (typeof symbol !== 'string') return false;
  const ticker = symbol.trim().toUpperCase();
  const target = state.lists.find((entry) => entry.id === listId);
  return target ? target.symbols.some((entry) => entry.toUpperCase() === ticker) : false;
}

/** Selector factory for hooks: `useWatchlistStore(selectIsInList(listId, symbol))`. */
export function selectIsInList(listId: string, symbol: string): (state: WatchlistState) => boolean {
  return (state) => isInList(state, listId, symbol);
}

/** The active list. Stable reference while that list is unchanged. */
export function selectActiveList(state: Pick<WatchlistState, 'lists' | 'activeListId'>): Watchlist {
  return state.lists.find((entry) => entry.id === state.activeListId) ?? state.lists[0];
}

/** Restores the seed watchlists (with fresh ids). Used by `resetAllData` and by tests. */
export function resetWatchlistStore(): void {
  useWatchlistStore.setState(defaultData());
}
