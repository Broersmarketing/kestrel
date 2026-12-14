/**
 * Shares and funds on exchanges outside the US, found through Yahoo Finance's search.
 *
 *  - `searchWorldwide(query)` asks Yahoo Finance for listings that match, keeps those on the
 *    exchanges in exchanges.ts and adds them to the universe for this visit, so they can be shown
 *    with prices like any other symbol.
 *  - `adoptSymbol(symbol)` is called when one is picked (charted, added to a watchlist): it is then
 *    kept in this browser, so it is still known after a reload, and its currency and price
 *    decimals are checked with Yahoo Finance.
 *  - `keepSymbolsInUse(symbols)` is called by the stores with every symbol saved state refers to
 *    (watchlists, charts, saved layouts, alerts, the paper account): those are kept too, however
 *    they got there, and are never dropped to make room.
 *  - `pendingCheck(symbol)` is awaited before bars are loaded, so they are rounded to the decimals
 *    Yahoo Finance confirmed rather than to the two a search result is first given.
 *  - `forgetKeptSymbols()` is called when the user erases everything: nothing is kept any more.
 *
 * Until Yahoo Finance has confirmed a listing's currency, it is shown in its exchange's usual
 * currency. Their prices come from Yahoo Finance with the exchange's delay, and they are view-only
 * in paper trading unless their currency is confirmed to be US dollars, because the paper account
 * counts every price as dollars.
 */
import type { SymbolInfo } from '../types';
import { worldExchange } from './exchanges';
import type { WorldExchange } from './exchanges';
import { notifyDataChanged } from './scheduler';
import { request, withAbort } from './transport';
import { findInstrument, getSymbol, isBuiltInSymbol, registerInstruments } from './universe';
import type { Instrument } from './universe';
import { chartRangePath, parseListingFacts, parseSearch, searchPath } from './yahoo';
import type { SearchHit } from './yahoo';

/** localStorage key of the instruments kept in this browser (cleared by "Reset all data" with every other kestrel:* key). */
export const ADDED_INSTRUMENTS_KEY = 'kestrel:instruments';
/**
 * At most this many are kept, apart from those saved state refers to: the least recently used of
 * the others go first.
 */
const MAX_KEPT = 300;
/** After a check that could not reach Yahoo Finance, a symbol is not checked again for this long, unless it is picked again. */
const CHECK_RETRY_MS = 60_000;
/**
 * After an answer that does not name the listing's currency, for this long: the next answer is
 * unlikely to differ, and bars wait for every check that is started.
 */
const UNNAMED_RETRY_MS = 3_600_000;
/** Yahoo tickers the app can store: letters, digits, one dot before the exchange suffix, dashes for share classes. */
const TICKER = /^[A-Z0-9][A-Z0-9-]{0,14}\.[A-Z]{1,3}$/;
const MIN_QUERY_LENGTH = 2;

/** What is kept per instrument: enough to rebuild it without asking Yahoo again. */
interface Kept {
  symbol: string;
  name: string;
  kind: 'stock' | 'etf';
  exchange: string;
  category: string;
  currency: string;
  pricePrecision: number;
  /** Whether currency and decimals were confirmed by Yahoo Finance. */
  checked: boolean;
}

/** Every listing abroad known this visit (found by the search or kept in this browser), by symbol. */
const known = new Map<string, Kept>();
/** The symbols kept in this browser, least recently used first. */
const kept = new Set<string>();
/** The symbols saved state refers to (see {@link keepSymbolsInUse}); null until the stores have said. */
let inUse: ReadonlySet<string> | null = null;
const checking = new Map<string, Promise<void>>();
/** Per symbol whose last check confirmed nothing: when it may be checked again without being picked. */
const retryAt = new Map<string, number>();

function storage(): Storage | null {
  try {
    return globalThis.localStorage ?? null;
  } catch {
    return null;
  }
}

function isKept(value: unknown): value is Kept {
  if (typeof value !== 'object' || value === null) return false;
  const v = value as Record<string, unknown>;
  return (
    typeof v.symbol === 'string' &&
    TICKER.test(v.symbol) &&
    typeof v.name === 'string' &&
    (v.kind === 'stock' || v.kind === 'etf') &&
    typeof v.exchange === 'string' &&
    worldExchange(v.exchange) !== undefined &&
    typeof v.category === 'string' &&
    typeof v.currency === 'string' &&
    /^[A-Za-z]{3}$/.test(v.currency) &&
    typeof v.pricePrecision === 'number' &&
    Number.isInteger(v.pricePrecision) &&
    v.pricePrecision >= 0 &&
    v.pricePrecision <= 6 &&
    typeof v.checked === 'boolean'
  );
}

function save(): void {
  // Over the limit the least recently used go first, but never one saved state still refers to, and
  // none at all before the stores have said which those are.
  if (inUse !== null) {
    let excess = kept.size - MAX_KEPT;
    for (const symbol of kept) {
      if (excess <= 0) break;
      if (inUse.has(symbol)) continue;
      kept.delete(symbol);
      excess -= 1;
    }
  }
  const list: Kept[] = [];
  for (const symbol of kept) {
    const entry = known.get(symbol);
    if (entry) list.push(entry);
  }
  try {
    storage()?.setItem(ADDED_INSTRUMENTS_KEY, JSON.stringify(list));
  } catch {
    // Storage full or unavailable: the instruments stay known for this visit.
  }
}

function build(entry: Kept, market: WorldExchange): Instrument {
  return {
    symbol: entry.symbol,
    name: entry.name,
    assetClass: entry.kind,
    exchange: market.label,
    currency: entry.currency,
    pricePrecision: entry.pricePrecision,
    minTick: 1 / 10 ** entry.pricePrecision,
    session: market.session,
    // The paper account counts every price as US dollars, so only listings Yahoo Finance confirmed
    // to be in dollars can be traded.
    tradable: entry.checked && entry.currency === 'USD',
    qtyPrecision: 0,
    category: entry.category,
    source: 'yahoo',
    ticker: entry.symbol,
    delayed: true,
  };
}

/** Adds the instruments to the universe (or refines them) in one go: its listeners hear of it once. */
function register(list: readonly Kept[]): void {
  const instruments: Instrument[] = [];
  for (const entry of list) {
    const market = worldExchange(entry.exchange);
    if (market) instruments.push(build(entry, market));
  }
  if (instruments.length > 0) registerInstruments(instruments);
}

/** Brings back the instruments kept in this browser. Runs once, when the data layer loads, before any store reads its saved symbols. */
function restore(): void {
  let raw: string | null = null;
  try {
    raw = storage()?.getItem(ADDED_INSTRUMENTS_KEY) ?? null;
  } catch {
    raw = null;
  }
  if (!raw) return;
  let list: unknown;
  try {
    list = JSON.parse(raw);
  } catch {
    return;
  }
  if (!Array.isArray(list)) return;
  const restored: Kept[] = [];
  for (const value of list) {
    if (!isKept(value) || isBuiltInSymbol(value.symbol) || kept.has(value.symbol)) continue;
    known.set(value.symbol, value);
    kept.add(value.symbol);
    restored.push(value);
  }
  register(restored);
}

restore();

function fromHit(hit: SearchHit): Kept | null {
  const market = worldExchange(hit.exchange);
  const symbol = hit.ticker.toUpperCase();
  if (!market || !TICKER.test(symbol) || isBuiltInSymbol(symbol)) return null;
  return {
    symbol,
    name: hit.name,
    kind: hit.kind,
    exchange: market.code,
    category: hit.kind === 'etf' ? 'Exchange-traded fund' : (hit.sector ?? 'Stock'),
    currency: market.currency,
    pricePrecision: 2,
    checked: false,
  };
}

/** Whether a search for `query` can be sent to Yahoo Finance. */
export function canSearchWorldwide(query: string): boolean {
  return typeof query === 'string' && query.trim().length >= MIN_QUERY_LENGTH;
}

/**
 * Shares and funds on exchanges outside the US whose ticker or name matches `query`, as Yahoo
 * Finance ranks them. Each is added to the universe for this visit (call {@link adoptSymbol} when
 * one is used, to keep it). Listings on US exchanges are left out: those are all in the symbol list
 * already. Resolves with an empty list for a query shorter than two characters; rejects when Yahoo
 * Finance cannot be reached, and with an AbortError when `signal` aborts.
 */
export async function searchWorldwide(query: string, signal?: AbortSignal): Promise<SymbolInfo[]> {
  if (!canSearchWorldwide(query)) return [];
  const json = await withAbort(request(searchPath(query.trim()), signal), signal);
  const found: string[] = [];
  const added: Kept[] = [];
  for (const hit of parseSearch(json)) {
    const entry = fromHit(hit);
    if (!entry || found.includes(entry.symbol)) continue;
    found.push(entry.symbol);
    // One already kept (or found earlier) keeps its description, checked or not.
    if (!known.has(entry.symbol)) {
      known.set(entry.symbol, entry);
      added.push(entry);
    }
  }
  // All at once, so the symbol search re-indexes once rather than once per listing.
  register(added);
  const out: SymbolInfo[] = [];
  for (const symbol of found) {
    const info = getSymbol(symbol);
    if (info) out.push(info);
  }
  return out;
}

/**
 * Asks Yahoo Finance for the listing's currency and price decimals, and refines the instrument.
 * An answer that does not name the currency leaves the listing unconfirmed (and so view-only),
 * with the decimals the answer gave, if any; it is not asked again for an hour unless it is picked.
 */
function check(symbol: string): Promise<void> {
  const running = checking.get(symbol);
  if (running) return running;
  const promise = request(chartRangePath(symbol, '1D', '5d'))
    .then((json) => {
      const facts = parseListingFacts(json);
      const current = known.get(symbol);
      // Forgotten in the meantime (data reset).
      if (!current) return;
      const confirmed = facts.currency !== null;
      if (confirmed) retryAt.delete(symbol);
      else retryAt.set(symbol, Date.now() + UNNAMED_RETRY_MS);
      const next: Kept = {
        ...current,
        currency: facts.currency ?? current.currency,
        pricePrecision: facts.priceHint ?? current.pricePrecision,
        checked: current.checked || confirmed,
      };
      // Nothing learned: the listing stays as it is described.
      if (next.currency === current.currency && next.pricePrecision === current.pricePrecision && next.checked === current.checked) return;
      known.set(symbol, next);
      if (kept.has(symbol)) save();
      register([next]);
      notifyDataChanged();
    })
    .catch(() => {
      // Not checked this time: tried again when the symbol is picked, or a minute later when its
      // bars are loaded or saved state refers to it.
      retryAt.set(symbol, Date.now() + CHECK_RETRY_MS);
    })
    .finally(() => {
      checking.delete(symbol);
    });
  checking.set(symbol, promise);
  return promise;
}

/** The description of a listing found abroad, by any spelling of its symbol; undefined for any other symbol. */
function entryOf(symbol: string): Kept | undefined {
  const instrument = findInstrument(symbol);
  return instrument ? known.get(instrument.symbol) : undefined;
}

/** Whether `symbol` is a share or fund on an exchange abroad that the worldwide search found (this visit or before). */
export function isListingAbroad(symbol: string): boolean {
  return typeof symbol === 'string' && entryOf(symbol) !== undefined;
}

/**
 * Keeps `symbol` in this browser, if it is one the worldwide search found, as the most recently
 * used; and checks its currency and decimals with Yahoo Finance if they have not been confirmed
 * yet (again after a failed check). Does nothing for the symbols the app ships with. Never throws;
 * the promise settles when the check is done.
 */
export function adoptSymbol(symbol: string): Promise<void> {
  const entry = entryOf(symbol);
  if (!entry) return Promise.resolve();
  // Most recently used last, so the oldest are the ones dropped when the list is full.
  kept.delete(entry.symbol);
  kept.add(entry.symbol);
  save();
  return entry.checked ? Promise.resolve() : check(entry.symbol);
}

/**
 * Says which symbols saved state refers to: watchlists, the chart, saved layouts, alerts, the
 * paper account. Each of them found abroad is kept in this browser (and checked, if it was not
 * yet), and none of them is dropped to make room for others. Replaces the previous call's set.
 * Never throws.
 */
export function keepSymbolsInUse(symbols: Iterable<string>): void {
  const next = new Set<string>();
  let added = false;
  for (const symbol of symbols) {
    const entry = typeof symbol === 'string' ? entryOf(symbol) : undefined;
    if (!entry) continue;
    next.add(entry.symbol);
    if (!kept.has(entry.symbol)) {
      kept.add(entry.symbol);
      added = true;
    }
    if (!entry.checked) void pendingCheck(entry.symbol);
  }
  inUse = next;
  if (added) save();
}

/**
 * The check of a listing found abroad whose currency and decimals Yahoo Finance has not confirmed
 * yet: the one running, or one started now (unless the last attempt failed within the last
 * minute, or was answered without a currency within the last hour). Null when there is nothing to
 * wait for, which includes every symbol the app ships with. The promise never rejects.
 */
export function pendingCheck(symbol: string): Promise<void> | null {
  const running = checking.get(symbol);
  if (running) return running;
  const entry = known.get(symbol);
  if (!entry || entry.checked) return null;
  const notBefore = retryAt.get(symbol);
  if (notBefore !== undefined && Date.now() < notBefore) return null;
  return check(symbol);
}

/**
 * Forgets which listings are kept in this browser, in memory and in storage: for "Erase
 * everything", after the stores went back to their defaults. The listings stay known for the rest
 * of this visit, so one that is used again is kept again; nothing else is written back.
 */
export function forgetKeptSymbols(): void {
  kept.clear();
  try {
    storage()?.removeItem(ADDED_INSTRUMENTS_KEY);
  } catch {
    // Nothing to remove.
  }
}

/** Test seam: forget the kept instruments (memory and storage). */
export function resetKeptInstruments(): void {
  known.clear();
  kept.clear();
  inUse = null;
  checking.clear();
  retryAt.clear();
  try {
    storage()?.removeItem(ADDED_INSTRUMENTS_KEY);
  } catch {
    // Nothing to remove.
  }
}
