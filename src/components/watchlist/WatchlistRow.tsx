import { memo } from 'react';
import { formatPrice } from '../../lib/format';
import { useQuote } from '../../store';
import type { AssetClass, SymbolInfo } from '../../types';
import { FlashValue, IconButton, PriceChange, Skeleton, VisuallyHidden, priceDirection } from '../../ui';
import { Sparkline } from './Sparkline';
import { SourceLogo } from '../common/SourceLogo';
import { SymbolAvatar } from '../common/SymbolAvatar';

/** Short singular tag per asset class, shown next to the ticker. */
export const ASSET_TAGS: Record<AssetClass, string> = {
  stock: 'Stock',
  etf: 'ETF',
  forex: 'FX',
  crypto: 'Crypto',
  perp: 'Perp',
  index: 'Index',
};

/** Props for {@link WatchlistRow}. */
export interface WatchlistRowProps {
  info: SymbolInfo;
  /** 1-based position in the displayed order. */
  position: number;
  /** This is the symbol on the chart. */
  current: boolean;
  /** This row is the grid's single tab stop. */
  tabbable: boolean;
  /** The row's action menu is open. */
  menuOpen: boolean;
  /** Opens (or closes) the row's action menu, anchored to the pressed button. */
  onMenuButton: (symbol: string, button: HTMLElement) => void;
}

/**
 * One watchlist row. It subscribes to its own quote, so a one-second tick re-renders only the rows
 * whose price actually changed. Keyboard and pointer activation are handled by the grid through
 * event delegation (`data-symbol` identifies the row).
 */
export const WatchlistRow = memo(function WatchlistRow({ info, position, current, tabbable, menuOpen, onMenuButton }: WatchlistRowProps) {
  const quote = useQuote(info.symbol);
  const direction = quote ? priceDirection(quote.changePct, 2) : 'flat';
  const closed = quote !== null && !quote.marketOpen;

  return (
    <div
      role="row"
      className="k-wl__row"
      data-symbol={info.symbol}
      aria-rowindex={position + 1}
      aria-current={current ? 'true' : undefined}
      aria-busy={quote ? undefined : true}
      tabIndex={tabbable ? 0 : -1}
    >
      <div role="rowheader" className="k-wl__cell k-wl__cell--symbol">
        {/* The source's logo sits on the icon's corner, so every row's source lines up and a long ticker cannot push it out of view. */}
        <span className="k-wl__mark">
          <SymbolAvatar info={info} className="k-wl__avatar" />
          <SourceLogo symbol={info.symbol} size={12} className="k-wl__badge" />
        </span>
        <span className="k-wl__text">
          <span className="k-wl__line">
            <span className="k-wl__ticker">{info.symbol}</span>
            <span className="k-wl__tag">{ASSET_TAGS[info.assetClass]}</span>
            {closed ? <VisuallyHidden>, market closed</VisuallyHidden> : null}
          </span>
          <span className="k-wl__name" title={info.name}>
            {info.name}
          </span>
        </span>
      </div>
      <span className="k-wl__spark" aria-hidden="true">
        {quote ? <Sparkline symbol={info.symbol} direction={direction} /> : null}
        {/* The line shows the most recent session while the market is closed; the caption says so. */}
        {closed ? <span className="k-wl__closed">closed</span> : null}
      </span>
      <div role="gridcell" className="k-wl__cell k-wl__cell--last">
        {quote ? <FlashValue className="k-wl__price" value={formatPrice(quote.price, info.pricePrecision)} numeric={quote.price} /> : <Skeleton variant="text" width={56} />}
      </div>
      <div role="gridcell" className="k-wl__cell k-wl__cell--chg">
        {quote ? <PriceChange percent={quote.changePct} size="sm" /> : <Skeleton variant="text" width={48} />}
      </div>
      <div role="gridcell" className="k-wl__cell k-wl__cell--menu">
        <IconButton
          icon="more"
          size="sm"
          label={`Actions for ${info.symbol}`}
          className="k-wl__more"
          data-row-action=""
          aria-haspopup="menu"
          aria-expanded={menuOpen}
          tabIndex={tabbable ? 0 : -1}
          tooltipPlacement="left"
          onClick={(event) => onMenuButton(info.symbol, event.currentTarget)}
        />
      </div>
    </div>
  );
});
