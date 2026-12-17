import { formatPrice } from '../../lib/format';
import { useQuote } from '../../store';
import type { SymbolInfo } from '../../types';
import { Badge, FlashValue, PriceChange, Skeleton } from '../../ui';
import { useDataSource } from '../common/useDataSource';

/** Props for {@link PriceBlock}. */
export interface PriceBlockProps {
  info: SymbolInfo;
}

/**
 * The headline of the details panel: last price, change against the previous close and the
 * data-source badge. The price follows every quote tick.
 */
export function PriceBlock({ info }: PriceBlockProps) {
  const quote = useQuote(info.symbol);
  const source = useDataSource(info.symbol);

  if (!quote) {
    return (
      <div className="k-details__price-block" aria-busy="true">
        <Skeleton width={150} height={30} />
        <Skeleton variant="text" width={120} />
        <Badge icon="clock" title={source.description}>
          {source.label}
        </Badge>
      </div>
    );
  }

  return (
    <div className="k-details__price-block">
      <div className="k-details__price-line">
        <FlashValue className="k-details__price" value={formatPrice(quote.price, info.pricePrecision)} numeric={quote.price} />
        <span className="k-details__currency">{info.currency}</span>
        <Badge icon="clock" className="k-details__source" title={source.description}>
          {source.label}
        </Badge>
      </div>
      <div className="k-details__change-line">
        <PriceChange change={quote.change} percent={quote.changePct} precision={info.pricePrecision} />
        <span className="k-details__vs">vs previous close</span>
      </div>
    </div>
  );
}
