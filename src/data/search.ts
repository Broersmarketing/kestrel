/**
 * Symbol search over the instrument universe.
 */
import type { AssetClass, SymbolInfo } from '../types';
import { findInstrument, listSymbols } from './universe';

/** Lower-case and drop spaces, '/' and '-' so 'btc/usdt', 'BTC USDT' and 'btc-usdt' all match. */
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
  return { info, ticker, alias: alias === ticker ? null : alias, name, wordStarts };
}

let entries: readonly SearchEntry[] | null = null;

/** The search entries, one per symbol in display order, built on first use. */
function index(): readonly SearchEntry[] {
  entries ??= listSymbols().map(buildEntry);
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
 * word prefix, name substring. Ties keep the universe's display order. Matching ignores case,
 * spaces and the characters '/' and '-', so 'btc/usdt' and 'bitcoin cash' work. A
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

  const matches: { info: SymbolInfo; rank: number; order: number }[] = [];
  for (let order = 0; order < indexed.length; order++) {
    const entry = indexed[order];
    if (assetClass && assetClass !== 'all' && entry.info.assetClass !== assetClass) continue;
    const score = text ? rank(entry, text) : 0;
    if (score >= 0) matches.push({ info: entry.info, rank: score, order });
  }
  matches.sort((a, b) => a.rank - b.rank || a.order - b.order);
  return (limit < matches.length ? matches.slice(0, limit) : matches).map((m) => m.info);
}
