import { formatPrice } from '../../lib/format';
import { useQuote, useUiStore } from '../../store';
import type { OrderSide } from '../../store';
import type { SymbolInfo } from '../../types';
import { Button, Icon, useId } from '../../ui';

/** Props for {@link TradeActions}. */
export interface TradeActionsProps {
  info: SymbolInfo;
  /** Called after the order ticket was prefilled. */
  onTrade?: () => void;
}

function viewOnlyReason(info: SymbolInfo): string {
  if (info.assetClass === 'index') return 'Indices are view-only: they can be charted but not paper-traded.';
  if (info.currency !== 'USD') return `View-only: it is priced in ${info.currency}, and the paper account counts every price as US dollars.`;
  return 'This instrument is view-only: it cannot be paper-traded.';
}

/**
 * Buy and Sell shortcuts that prefill the paper order ticket, each showing the last price a
 * market order would fill at. Instruments that cannot be paper-traded show the buttons disabled
 * next to a visible reason.
 */
export function TradeActions({ info, onTrade }: TradeActionsProps) {
  const quote = useQuote(info.symbol);
  const noteId = useId();
  const precision = info.pricePrecision;

  const trade = (side: OrderSide): void => {
    useUiStore.getState().prefillOrderTicket({ symbol: info.symbol, side });
    onTrade?.();
  };

  const disabled = !info.tradable || !quote;
  const last = quote ? formatPrice(quote.price, precision) : null;

  return (
    <section className="k-details__section" aria-label="Paper trade shortcuts">
      <div className="k-details__trade-row">
        <Button
          variant="buy"
          size="lg"
          fullWidth
          className="k-details__trade"
          disabled={disabled}
          aria-describedby={noteId}
          aria-label={last ? `Paper buy ${info.symbol}, last price ${last}` : `Paper buy ${info.symbol}`}
          onClick={() => trade('buy')}
        >
          <span className="k-details__trade-side">Buy</span>
          <span className="k-details__trade-price num">{last ?? '—'}</span>
        </Button>
        <Button
          variant="sell"
          size="lg"
          fullWidth
          className="k-details__trade"
          disabled={disabled}
          aria-describedby={noteId}
          aria-label={last ? `Paper sell ${info.symbol}, last price ${last}` : `Paper sell ${info.symbol}`}
          onClick={() => trade('sell')}
        >
          <span className="k-details__trade-side">Sell</span>
          <span className="k-details__trade-price num">{last ?? '—'}</span>
        </Button>
      </div>
      <p id={noteId} className="k-details__note">
        {info.tradable ? (
          'Opens the paper order ticket. Paper orders fill at the last price shown with pretend money; no real orders are placed.'
        ) : (
          <>
            <Icon name="lock" size={12} />
            {viewOnlyReason(info)}
          </>
        )}
      </p>
    </section>
  );
}
