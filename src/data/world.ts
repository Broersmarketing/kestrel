/**
 * Shares and funds on exchanges outside the US, found through Yahoo Finance's search.
 *
 *  - `searchWorldwide(query)` asks Yahoo Finance for listings that match, keeps those on the
 *    exchanges in exchanges.ts and adds them to the universe for this visit, so they can be shown
 *    with prices like any other symbol.
 *  - `adoptSymbol(symbol)` is called when one is actually used (charted, added to a watchlist): it
 *    is then kept in this browser, so it is still known after a reload, and its currency and price
 *    decimals are checked with Yahoo Finance.
 *
 * Their prices come from Yahoo Finance with the exchange's delay, and they are view-only in paper
 * trading unless they trade in US dollars, because the paper account counts every price as dollars.
 */
import type { SymbolInfo } from '../types';
import { worldExchange } from './exchanges';
import type { WorldExchange } from './exchanges';
import { notifyDataChanged } from './scheduler';
import { request, withAbort } from './transport';
import { findInstrument, getSymbol, isBuiltInSymbol, registerInstrument } from './universe';
import type { Instrument } from './universe';
import { chartRangePath, parseListingFacts, parseSearch, searchPath } from './yahoo';
import type { SearchHit } from './yahoo';

/** localStorage key of the instruments kept in this browser (cleared by "Reset all data" with every other kestrel:* key). */
export const ADDED_INSTRUMENTS_KEY = 'kestrel:instruments';
/** At most this many are kept; the least recently used go first. */
const MAX_KEPT = 300;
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

const kept = new Map<string, Kept>();
const checking = new Map<string, Promise<void>>();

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
  try {
    storage()?.setItem(ADDED_INSTRUMENTS_KEY, JSON.stringify(Array.from(kept.values()).slice(-MAX_KEPT)));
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
    // The paper account counts every price as US dollars, so only dollar listings can be traded.
    tradable: entry.currency === 'USD',
    qtyPrecision: 0,
    category: entry.category,
    source: 'yahoo',
    ticker: entry.symbol,
    delayed: true,
  };
}

function register(entry: Kept): SymbolInfo | undefined {
  const market = worldExchange(entry.exchange);
  if (!market) return undefined;
  const instrument = registerInstrument(build(entry, market));
  return getSymbol(instrument.symbol);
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
  for (const value of list) {
    if (!isKept(value) || isBuiltInSymbol(value.symbol)) continue;
    kept.set(value.symbol, value);
    register(value);
  }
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
  const out: SymbolInfo[] = [];
  const seen = new Set<string>();
  for (const hit of parseSearch(json)) {
    const entry = fromHit(hit);
    if (!entry || seen.has(entry.symbol)) continue;
    seen.add(entry.symbol);
    // One already kept (or found earlier) keeps its checked description.
    const known = kept.get(entry.symbol);
    const info = known ? getSymbol(known.symbol) : (getSymbol(entry.symbol) ?? register(entry));
    if (info) out.push(info);
  }
  return out;
}

/** Asks Yahoo Finance for the listing's currency and price decimals, and refines the instrument. */
function check(entry: Kept): Promise<void> {
  const running = checking.get(entry.symbol);
  if (running) return running;
  const promise = request(chartRangePath(entry.symbol, '1D', '5d'))
    .then((json) => {
      const facts = parseListingFacts(json);
      const current = kept.get(entry.symbol) ?? entry;
      const next: Kept = {
        ...current,
        currency: facts.currency ?? current.currency,
        pricePrecision: facts.priceHint ?? current.pricePrecision,
        checked: true,
      };
      kept.set(entry.symbol, next);
      save();
      register(next);
      notifyDataChanged();
    })
    .catch(() => {
      // Not checked this time: it is tried again the next time the symbol is used.
    })
    .finally(() => {
      checking.delete(entry.symbol);
    });
  checking.set(entry.symbol, promise);
  return promise;
}

/**
 * Keeps `symbol` in this browser, if it is one the worldwide search added, so saved watchlists and
 * layouts that hold it still know it after a reload; and checks its currency and decimals with
 * Yahoo Finance the first time. Does nothing for the symbols the app ships with. Never throws;
 * the promise settles when the check is done.
 */
export function adoptSymbol(symbol: string): Promise<void> {
  const instrument = findInstrument(symbol);
  if (!instrument || !instrument.delayed || isBuiltInSymbol(instrument.symbol)) return Promise.resolve();
  const market = worldExchange(exchangeCodeOf(instrument));
  if (!market) return Promise.resolve();
  const previous = kept.get(instrument.symbol);
  const entry: Kept = previous ?? {
    symbol: instrument.symbol,
    name: instrument.name,
    kind: instrument.assetClass === 'etf' ? 'etf' : 'stock',
    exchange: market.code,
    category: instrument.category,
    currency: instrument.currency,
    pricePrecision: instrument.pricePrecision,
    checked: false,
  };
  // Most recently used last, so the oldest are the ones dropped when the list is full.
  kept.delete(entry.symbol);
  kept.set(entry.symbol, entry);
  save();
  return entry.checked ? Promise.resolve() : check(entry);
}

/** Yahoo Finance's exchange code for an instrument the worldwide search added (its session id, upper-cased). */
function exchangeCodeOf(instrument: Instrument): string {
  return instrument.session.toUpperCase();
}

/** Test seam: forget the kept instruments (memory and storage). */
export function resetKeptInstruments(): void {
  kept.clear();
  checking.clear();
  try {
    storage()?.removeItem(ADDED_INSTRUMENTS_KEY);
  } catch {
    // Nothing to remove.
  }
}
