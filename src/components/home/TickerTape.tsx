import { memo } from 'react';
import { getSymbol } from '../../data';
import { formatPrice } from '../../lib/format';
import { useQuote } from '../../store';
import type { SymbolInfo } from '../../types';
import { PriceChange, Skeleton } from '../../ui';
import { SourceLogo } from '../common/SourceLogo';
import { openInCharts } from './ChartPanel';

/** One symbol on the tape: its ticker, where the price comes from, the price and the day's change. */
const TapeItem = memo(function TapeItem({ info, inert }: { info: SymbolInfo; inert: boolean }) {
  const quote = useQuote(info.symbol);
  return (
    <li className="k-tape__item">
      <button type="button" className="k-tape__button" tabIndex={inert ? -1 : undefined} onClick={() => openInCharts(info.symbol)}>
        <span className="k-tape__symbol">
          {info.symbol}
          <SourceLogo symbol={info.symbol} />
        </span>
        {quote ? (
          <>
            <span className="k-tape__price num">{formatPrice(quote.price, info.pricePrecision)}</span>
            <PriceChange percent={quote.changePct} size="sm" />
          </>
        ) : (
          <Skeleton width={96} height={14} />
        )}
      </button>
    </li>
  );
});

/** Props for {@link TickerTape}. */
export interface TickerTapeProps {
  /** Tickers in tape order. Ones this browser does not know are left out. */
  symbols: readonly string[];
}

/**
 * A ticker tape of real quotes that drifts across the page: the same prices the watchlist shows,
 * refreshed the same way. Each one is a button that charts its symbol.
 *
 * The tape is drawn twice so the loop has no seam; the second copy is hidden from assistive
 * technology and from the keyboard. It stops under the pointer and while something on it has
 * focus, and with reduced motion it does not move at all: it becomes a row that scrolls sideways.
 */
export function TickerTape({ symbols }: TickerTapeProps) {
  const infos = symbols.map((symbol) => getSymbol(symbol)).filter((info): info is SymbolInfo => info !== undefined);
  if (infos.length === 0) return null;
  return (
    <section className="k-tape" aria-label="Prices right now" style={{ '--tape-items': infos.length } as React.CSSProperties}>
      <div className="k-tape__track">
        <ul className="k-tape__list">
          {infos.map((info) => (
            <TapeItem key={info.symbol} info={info} inert={false} />
          ))}
        </ul>
        <ul className="k-tape__list k-tape__list--copy" aria-hidden="true">
          {infos.map((info) => (
            <TapeItem key={info.symbol} info={info} inert />
          ))}
        </ul>
      </div>
    </section>
  );
}
