import { useEffect, useRef } from 'react';
import { getDataSource, getSymbol } from '../../data';
import { formatPercent, formatPrice } from '../../lib/format';
import { useChartStore, useQuote } from '../../store';
import type { Quote } from '../../types';
import { useDataSource } from '../common/useDataSource';

/** Shortest time between two title updates. */
const TITLE_INTERVAL_MS = 1000;

/**
 * "AAPL 231.40 +0.52% – Kestrel (real-time)"; without a quote just the ticker. The note in brackets
 * is the symbol's data source's ("real-time", "15 s refresh", "3 s refresh", "delayed").
 */
export function formatDocumentTitle(symbol: string, quote: Quote | null): string {
  const suffix = `Kestrel (${getDataSource(symbol).note})`;
  if (!quote) return `${symbol} – ${suffix}`;
  const precision = getSymbol(symbol)?.pricePrecision ?? 2;
  return `${symbol} ${formatPrice(quote.price, precision)} ${formatPercent(quote.changePct)} – ${suffix}`;
}

/**
 * Keeps the browser tab title on the charted symbol's last price and day change, with how fresh it is. Updates are
 * spaced at least a second apart, and the original title is restored on unmount. Renders nothing.
 */
export function DocumentTitle() {
  const symbol = useChartStore((state) => state.symbol);
  const quote = useQuote(symbol);
  // Read only so the title is rewritten when the source's note changes (a stream connects or stops).
  const source = useDataSource(symbol);
  const lastWrite = useRef(0);

  useEffect(() => {
    const original = document.title;
    return () => {
      document.title = original;
    };
  }, []);

  useEffect(() => {
    const title = formatDocumentTitle(symbol, quote);
    const write = (): void => {
      lastWrite.current = Date.now();
      if (document.title !== title) document.title = title;
    };
    const wait = TITLE_INTERVAL_MS - (Date.now() - lastWrite.current);
    if (wait <= 0) {
      write();
      return;
    }
    const timer = window.setTimeout(write, wait);
    return () => window.clearTimeout(timer);
  }, [symbol, quote, source]);

  return null;
}
