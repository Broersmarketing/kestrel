import { useMemo } from 'react';
import { getSymbol } from '../../data';
import { useChartStore, useUiStore } from '../../store';
import type { SymbolInfo } from '../../types';
import { EmptyState, ScrollArea, useId } from '../../ui';
import { AboutInstrument } from './AboutInstrument';
import { DetailsHeader } from './DetailsHeader';
import { MarketActivitySection } from './MarketActivitySection';
import { PerpSection } from './PerpSection';
import { PriceBlock } from './PriceBlock';
import { StatsSection } from './StatsSection';
import { TradeActions } from './TradeActions';
import './DetailsPanel.css';

/** Props for {@link DetailsPanel}. */
export interface DetailsPanelProps {
  /** Fires after a Buy / Sell shortcut prefilled the order ticket, so the shell can reveal the trading panel. */
  onTrade?: () => void;
}

function lookUp(symbol: string): SymbolInfo | undefined {
  try {
    return getSymbol(symbol);
  } catch {
    return undefined;
  }
}

/**
 * Details of the charted symbol: identity and watchlist star, last price with the day
 * change and session status, Buy and Sell shortcuts into the paper order
 * ticket, mark price, funding and market activity (open interest, long/short splits) for a
 * perpetual, day and 52-week ranges, key statistics,
 * performance and reference facts. Self-contained
 * (stores, quotes and the data layer); fills its parent and scrolls internally. Every
 * figure comes from the data source named next to the price.
 */
export function DetailsPanel({ onTrade }: DetailsPanelProps) {
  const symbol = useChartStore((state) => state.symbol);
  const info = useMemo(() => lookUp(symbol), [symbol]);
  const headingId = useId();

  if (!info) {
    return (
      <section className="k-details" aria-label="Symbol details">
        <h2 className="k-visually-hidden">Symbol details</h2>
        <EmptyState
          size="sm"
          icon="search"
          title="No details for this symbol"
          description={symbol ? `“${symbol}” is not in the symbol list.` : 'Choose a symbol to see its details.'}
          action={{ label: 'Search symbols', icon: 'search', onClick: () => useUiStore.getState().openDialog('symbolSearch') }}
        />
      </section>
    );
  }

  return (
    <section className="k-details" aria-label="Symbol details">
      <ScrollArea className="k-details__scroll" key={info.symbol}>
        <DetailsHeader info={info} headingId={headingId} />
        <PriceBlock info={info} />
        <TradeActions info={info} onTrade={onTrade} />
        {info.assetClass === 'perp' ? <PerpSection info={info} /> : null}
        {info.assetClass === 'perp' ? <MarketActivitySection info={info} /> : null}
        <StatsSection info={info} />
        <AboutInstrument info={info} />
      </ScrollArea>
    </section>
  );
}
