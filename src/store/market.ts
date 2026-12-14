/**
 * The stores' only doorway to the market-data layer. Each helper swallows errors from that
 * layer, so a store action, a hydration pass or the quote ticker can never be crashed by it.
 */
import { forgetKeptSymbols, getQuote, getSymbol, keepSymbolsInUse, listSymbols, subscribeMarketData } from '../data';
import type { Quote, SymbolInfo } from '../types';

/** Loose shape of a ticker; used only when the universe cannot be consulted. */
const TICKER_SHAPE = /^[A-Z0-9][A-Z0-9._/-]{0,19}$/;

/** Case-insensitive instrument lookup. Returns undefined for unknown symbols, non-strings and lookup failures. */
export function findSymbol(symbol: unknown): SymbolInfo | undefined {
  if (typeof symbol !== 'string') return undefined;
  const trimmed = symbol.trim();
  if (trimmed === '') return undefined;
  try {
    return getSymbol(trimmed) ?? undefined;
  } catch {
    return undefined;
  }
}

/**
 * Resolves a symbol read from storage to its canonical ticker, or null if it should be dropped.
 * Unknown symbols are dropped. If the lookup itself FAILS (the data layer threw), a value that
 * merely looks like a ticker is kept uppercased rather than discarded, so a transient failure
 * cannot wipe the user's saved lists.
 */
export function resolveStoredSymbol(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (trimmed === '') return null;
  try {
    const info = getSymbol(trimmed);
    return info ? info.symbol : null;
  } catch {
    const upper = trimmed.toUpperCase();
    return TICKER_SHAPE.test(upper) ? upper : null;
  }
}

/** Every instrument in display order, or [] when the data layer is unavailable. */
export function symbolUniverse(): SymbolInfo[] {
  try {
    const all = listSymbols();
    return Array.isArray(all) ? all : [];
  } catch {
    return [];
  }
}

/** The latest quote for `symbol`, or null when none has arrived yet, for an unknown symbol, or on a failed lookup. */
export function quoteOrNull(symbol: string, now?: number): Quote | null {
  try {
    const quote = getQuote(symbol, now);
    return quote && typeof quote === 'object' && Number.isFinite(quote.price) ? quote : null;
  } catch {
    return null;
  }
}

/** Tells the data layer every symbol saved state refers to, so none of them is forgotten after a reload. */
export function keepSymbols(symbols: Iterable<string>): void {
  try {
    keepSymbolsInUse(symbols);
  } catch {
    // The symbols stay known for this visit.
  }
}

/** Has the data layer forget the listings it keeps in this browser: part of erasing everything. */
export function forgetKeptListings(): void {
  try {
    forgetKeptSymbols();
  } catch {
    // Nothing more can be done: storage itself is cleared by the caller.
  }
}

/** Calls `listener` whenever the data layer received new data. Returns an unsubscribe function. */
export function onMarketData(listener: () => void): () => void {
  try {
    const stop = subscribeMarketData(listener);
    return typeof stop === 'function' ? stop : () => {};
  } catch {
    return () => {};
  }
}
