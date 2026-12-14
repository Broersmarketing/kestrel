/**
 * The quote service: one shared one-second ticker that re-reads the data layer's latest quotes
 * for exactly the symbols something is subscribed to. Reading is also what tells the data layer
 * which symbols to keep polling from the data source.
 *
 *  - Reference-counted: every hook or service subscription adds a reference per symbol; only
 *    referenced symbols are recomputed on a tick, and the ticker stops when nothing is referenced.
 *  - No waiting: a symbol's quote is read during `subscribeQuotes` (and on the first
 *    `getLatestQuote`). It is null until the data source has answered for that symbol; the
 *    listeners are notified as soon as it arrives.
 *  - Change detection: a recomputed quote replaces the cached one, and listeners are notified,
 *    only if its market data changed (price, bid, ask, session state or day statistics). An
 *    unchanged quote keeps its object identity, so React hooks do not re-render; this is what
 *    keeps a watchlist of closed markets completely idle. As a consequence the `time` of a quote
 *    served by this module is the moment its values last changed, not the current time.
 *  - Visibility: the ticker pauses while `document.hidden` and, when the tab becomes visible
 *    again, refreshes immediately before resuming.
 *
 * Quotes come from the data layer (src/data) and may be delayed; see `DATA_SOURCE` there.
 */
import { useMemo, useSyncExternalStore } from 'react';
import type { Quote } from '../types';
import { reportListenerError } from './emitter';
import { onMarketData, quoteOrNull } from './market';

/** Milliseconds between ticks. */
export const QUOTE_TICK_MS = 1000;

/** Called with the latest quotes of a subscription's symbols whenever at least one of them changed. */
export type QuoteListener = (quotes: Record<string, Quote>) => void;

interface CacheEntry {
  quote: Quote;
  /** Wall-clock time the entry was last recomputed. */
  at: number;
}

interface Subscription {
  symbols: readonly string[];
  notify: () => void;
}

const NO_QUOTES: Record<string, Quote> = Object.freeze({});

const cache = new Map<string, CacheEntry>();
const refCounts = new Map<string, number>();
const subscriptions = new Set<Subscription>();
let timer: ReturnType<typeof setInterval> | null = null;
let visibilityBound = false;
let stopMarketData: (() => void) | null = null;
/** Bumped by `resetQuoteService` so unsubscribe functions from before a reset become no-ops. */
let generation = 0;

function normalizeSymbol(symbol: unknown): string {
  return typeof symbol === 'string' ? symbol.trim().toUpperCase() : '';
}

function normalizeSymbols(symbols: readonly string[]): string[] {
  const out: string[] = [];
  if (!Array.isArray(symbols)) return out;
  for (const symbol of symbols) {
    const key = normalizeSymbol(symbol);
    if (key !== '' && !out.includes(key)) out.push(key);
  }
  return out;
}

/**
 * True when two quotes carry the same market data. `time` is deliberately NOT compared: the data
 * layer stamps every quote with the moment it was asked for, so a quote for a closed session
 * would otherwise look new on every tick although nothing in it moved.
 */
function sameQuote(a: Quote, b: Quote): boolean {
  // Object.is, not ===: day figures are NaN until they have loaded, and NaN must equal NaN here.
  return (
    Object.is(a.price, b.price) &&
    Object.is(a.bid, b.bid) &&
    Object.is(a.ask, b.ask) &&
    a.marketOpen === b.marketOpen &&
    Object.is(a.dayVolume, b.dayVolume) &&
    Object.is(a.dayHigh, b.dayHigh) &&
    Object.is(a.dayLow, b.dayLow) &&
    Object.is(a.dayOpen, b.dayOpen) &&
    Object.is(a.prevClose, b.prevClose)
  );
}

/** Recomputes one symbol. Returns true when the cached quote was replaced by a different one. */
function refresh(symbol: string, now: number): boolean {
  const next = quoteOrNull(symbol, now);
  if (next === null) return false;
  const entry = cache.get(symbol);
  if (entry && sameQuote(entry.quote, next)) {
    entry.at = now;
    return false;
  }
  cache.set(symbol, { quote: next, at: now });
  return true;
}

function isHidden(): boolean {
  return typeof document !== 'undefined' && document.hidden === true;
}

function tick(): void {
  if (refCounts.size === 0) return;
  const now = Date.now();
  const changed = new Set<string>();
  for (const symbol of Array.from(refCounts.keys())) {
    if (refresh(symbol, now)) changed.add(symbol);
  }
  if (changed.size === 0) return;
  for (const subscription of Array.from(subscriptions)) {
    if (!subscriptions.has(subscription)) continue;
    if (!subscription.symbols.some((symbol) => changed.has(symbol))) continue;
    try {
      subscription.notify();
    } catch (error) {
      reportListenerError(error);
    }
  }
}

function onVisibilityChange(): void {
  if (isHidden()) {
    if (timer !== null) clearInterval(timer);
    timer = null;
    return;
  }
  if (refCounts.size === 0) return;
  tick();
  if (timer === null) timer = setInterval(tick, QUOTE_TICK_MS);
}

function startTicker(): void {
  if (refCounts.size === 0) return;
  if (!visibilityBound && typeof document !== 'undefined') {
    document.addEventListener('visibilitychange', onVisibilityChange);
    visibilityBound = true;
  }
  if (timer === null && !isHidden()) timer = setInterval(tick, QUOTE_TICK_MS);
  // Pick up fresh data the moment it arrives instead of on the next tick.
  if (stopMarketData === null) stopMarketData = onMarketData(tick);
}

function stopTicker(): void {
  if (timer !== null) clearInterval(timer);
  timer = null;
  stopMarketData?.();
  stopMarketData = null;
  if (visibilityBound && typeof document !== 'undefined') {
    document.removeEventListener('visibilitychange', onVisibilityChange);
  }
  visibilityBound = false;
}

function addSubscription(symbols: readonly string[], notify: () => void): () => void {
  const subscription: Subscription = { symbols, notify };
  subscriptions.add(subscription);
  const now = Date.now();
  for (const symbol of symbols) {
    const count = refCounts.get(symbol) ?? 0;
    refCounts.set(symbol, count + 1);
    if (count === 0) {
      const entry = cache.get(symbol);
      if (!entry || now - entry.at >= QUOTE_TICK_MS) refresh(symbol, now);
    }
  }
  startTicker();

  let active = true;
  const createdIn = generation;
  return () => {
    if (!active) return;
    active = false;
    if (createdIn !== generation) return;
    subscriptions.delete(subscription);
    for (const symbol of symbols) {
      const count = (refCounts.get(symbol) ?? 1) - 1;
      if (count <= 0) refCounts.delete(symbol);
      else refCounts.set(symbol, count);
    }
    if (refCounts.size === 0) stopTicker();
  };
}

function collect(symbols: readonly string[]): Record<string, Quote> {
  const out: Record<string, Quote> = {};
  for (const symbol of symbols) {
    const quote = getLatestQuote(symbol);
    if (quote) out[symbol] = quote;
  }
  return out;
}

/**
 * The latest quote for `symbol` (case-insensitive), or null for an unknown symbol.
 *  - For a subscribed symbol this is the value of the last tick (no computation).
 *  - For a symbol nobody is subscribed to, the quote is computed on demand and reused for up to
 *    one tick interval, so calling this in a render loop is cheap.
 * The returned object keeps its identity for as long as its market data is unchanged, and its
 * `time` is when that data last changed (use a clock, not `quote.time`, to show the current time).
 */
export function getLatestQuote(symbol: string): Quote | null {
  const key = normalizeSymbol(symbol);
  if (key === '') return null;
  const entry = cache.get(key);
  if (entry && refCounts.has(key)) return entry.quote;
  const now = Date.now();
  if (entry && now - entry.at < QUOTE_TICK_MS) return entry.quote;
  refresh(key, now);
  return cache.get(key)?.quote ?? null;
}

/**
 * Subscribes to quote changes for `symbols` (case-insensitive; repeats and blanks are ignored).
 *  - Each symbol's first quote is computed before this function returns, so `getLatestQuote`
 *    has a value immediately. The listener is NOT called for that initial value.
 *  - On every tick in which at least one of the symbols changed, `listener` is called once with
 *    the latest quotes of all the subscription's symbols (unknown symbols are simply absent).
 *  - Returns an unsubscribe function; calling it more than once is harmless. The shared ticker
 *    runs only while at least one subscription exists.
 */
export function subscribeQuotes(symbols: readonly string[], listener: QuoteListener): () => void {
  const list = normalizeSymbols(symbols);
  return addSubscription(list, () => listener(collect(list)));
}

const noopUnsubscribe = (): void => {};

/**
 * Hook: the latest quote for `symbol`, or null when the symbol is empty or unknown. The value is
 * available on the first render. The component re-renders only when that symbol's quote actually
 * changes. Safe under StrictMode: the subscription is released on unmount.
 */
export function useQuote(symbol: string | null | undefined): Quote | null {
  const key = normalizeSymbol(symbol);
  const source = useMemo(
    () => ({
      subscribe: (onChange: () => void) => (key === '' ? noopUnsubscribe : addSubscription([key], onChange)),
      getSnapshot: () => (key === '' ? null : getLatestQuote(key)),
    }),
    [key],
  );
  return useSyncExternalStore(source.subscribe, source.getSnapshot, source.getSnapshot);
}

/**
 * Hook: the latest quotes for several symbols, keyed by uppercase ticker (unknown symbols are
 * absent). The returned record keeps its identity until one of ITS symbols' quotes changes, so
 * it is safe as a `useMemo` / `useEffect` dependency. The symbol list is compared by content, so
 * passing a new array with the same symbols on every render does not resubscribe.
 */
export function useQuotes(symbols: readonly string[]): Record<string, Quote> {
  const key = normalizeSymbols(symbols).join('|');
  const source = useMemo(() => {
    const list = key === '' ? [] : key.split('|');
    let last: Record<string, Quote> = NO_QUOTES;
    return {
      subscribe: (onChange: () => void) => (list.length === 0 ? noopUnsubscribe : addSubscription(list, onChange)),
      getSnapshot: (): Record<string, Quote> => {
        const next: Record<string, Quote> = {};
        let count = 0;
        let same = true;
        for (const symbol of list) {
          const quote = getLatestQuote(symbol);
          if (!quote) continue;
          next[symbol] = quote;
          count += 1;
          if (last[symbol] !== quote) same = false;
        }
        if (same && count === Object.keys(last).length) return last;
        last = count === 0 ? NO_QUOTES : next;
        return last;
      },
    };
  }, [key]);
  return useSyncExternalStore(source.subscribe, source.getSnapshot, source.getSnapshot);
}

/** Diagnostic snapshot of the service, mainly for tests. */
export function quoteServiceStats(): { symbols: string[]; subscriptions: number; ticking: boolean } {
  return { symbols: Array.from(refCounts.keys()), subscriptions: subscriptions.size, ticking: timer !== null };
}

/**
 * Stops the ticker and forgets every subscription and cached quote. Existing unsubscribe
 * functions stay safe to call. Intended for tests and for a full data reset.
 */
export function resetQuoteService(): void {
  generation += 1;
  stopTicker();
  subscriptions.clear();
  refCounts.clear();
  cache.clear();
}
