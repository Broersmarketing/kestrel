/**
 * Symbol search over the instrument universe (see world.ts for the worldwide search, which asks
 * Yahoo Finance).
 */
import type { AssetClass, SymbolInfo } from '../types';
import { findInstrument, getUniverseVersion, isBuiltInSymbol, isGeneratedUsListing, listSymbols } from './universe';

/** Lower-case and drop spaces, '/' and '-' so 'eur/usd', 'EUR USD' and 'btc-usd' all match. */
function normalise(text: string): string {
  return text.toLowerCase().replace(/[\s/-]+/g, '');
}

interface SearchEntry {
  readonly info: SymbolInfo;
  readonly ticker: string;
  /** Normalised exchange ticker when it differs from ours ('btcusdt' for BTC-PERP), else null. */
  readonly alias: string | null;
  /** Normalised name. */
  readonly name: string;
  /** Offsets in `name` at which a word of the original name starts. */
  readonly wordStarts: ReadonlySet<number>;
  /**
   * 0 for the hand-picked instruments and Binance's markets, 1 for the thousands of generated US
   * listings and for symbols found abroad: among equally good matches the hand-picked ones come
   * first, so "bitcoin" finds the coin before the dozens of funds named after it.
   */
  readonly tier: number;
}

function buildEntry(info: SymbolInfo): SearchEntry {
  const wordStarts = new Set<number>();
  let name = '';
  for (const word of info.name.split(/[\s/-]+/)) {
    const cleaned = normalise(word);
    if (!cleaned) continue;
    wordStarts.add(name.length);
    name += cleaned;
  }
  const ticker = normalise(info.symbol);
  const instrument = findInstrument(info.symbol);
  const alias = instrument && instrument.source === 'binance' ? normalise(instrument.ticker) : null;
  const tier = isGeneratedUsListing(info.symbol) || !isBuiltInSymbol(info.symbol) ? 1 : 0;
  return { info, ticker, alias: alias === ticker ? null : alias, name, wordStarts, tier };
}

let entries: SearchEntry[] = [];
/** The universe version `entries` was built from. */
let builtFor = -1;

/**
 * The search entries, one per symbol in display order. After the universe changed, only the
 * symbols added or refined since are indexed again (the universe keeps an unchanged symbol's
 * description object); the thousands of others keep their entry.
 */
function index(): readonly SearchEntry[] {
  const version = getUniverseVersion();
  if (builtFor === version) return entries;
  const symbols = listSymbols();
  const next: SearchEntry[] = new Array<SearchEntry>(symbols.length);
  for (let i = 0; i < symbols.length; i += 1) {
    const old = entries[i];
    next[i] = old !== undefined && old.info === symbols[i] ? old : buildEntry(symbols[i]);
  }
  entries = next;
  builtFor = version;
  return entries;
}

/** Rank of a match: lower is better, -1 means no match. */
function rank(entry: SearchEntry, query: string): number {
  if (entry.ticker === query || entry.alias === query) return 0;
  if (entry.ticker.startsWith(query) || entry.alias?.startsWith(query)) return 1;
  if (entry.ticker.includes(query)) return 2;
  let at = entry.name.indexOf(query);
  if (at < 0) return -1;
  while (at >= 0) {
    if (entry.wordStarts.has(at)) return 3;
    at = entry.name.indexOf(query, at + 1);
  }
  return 4;
}

/**
 * Ranked search over ticker and name: exact ticker, then ticker prefix, ticker substring, name
 * word prefix, name substring. Among equal matches the hand-picked instruments come before the
 * generated US listings and symbols found abroad; ties after that keep the universe's display order. Matching ignores case,
 * spaces and the characters '/' and '-', so 'eur/usd', 'btc-usd' and 'bank of' all work. A
 * perpetual is also found by its exchange ticker ('btcusdt' finds BTC-PERP).
 *
 * - An empty (or all-separator) query returns the universe in display order.
 * - `opts.assetClass` restricts results to one class ('all' or omitted: no restriction).
 * - `opts.limit` caps the number of results (omitted: no cap; 0 or negative: none).
 * Never throws: a non-string query is treated as empty.
 */
export function searchSymbols(query: string, opts?: { assetClass?: AssetClass | 'all'; limit?: number }): SymbolInfo[] {
  const indexed = index();
  const text = typeof query === 'string' ? normalise(query) : '';
  const assetClass = opts?.assetClass;
  const rawLimit = opts?.limit;
  const limit =
    typeof rawLimit === 'number' && !Number.isNaN(rawLimit) ? Math.max(0, Math.floor(rawLimit)) : Number.POSITIVE_INFINITY;

  const matches: { info: SymbolInfo; rank: number; tier: number; order: number }[] = [];
  for (let order = 0; order < indexed.length; order++) {
    const entry = indexed[order];
    if (assetClass && assetClass !== 'all' && entry.info.assetClass !== assetClass) continue;
    const score = text ? rank(entry, text) : 0;
    // Browsing (no query) keeps the display order as it is.
    if (score >= 0) matches.push({ info: entry.info, rank: score, tier: text ? entry.tier : 0, order });
  }
  matches.sort((a, b) => a.rank - b.rank || a.tier - b.tier || a.order - b.order);
  return (limit < matches.length ? matches.slice(0, limit) : matches).map((m) => m.info);
}
