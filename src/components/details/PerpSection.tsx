import type { ReactNode } from 'react';
import { formatClock, formatDuration, formatPercent, formatPrice } from '../../lib/format';
import { useQuote } from '../../store';
import type { SymbolInfo } from '../../types';
import { Icon, Popover } from '../../ui';
import { useDataSource } from '../common/useDataSource';
import { FundingHistory } from './FundingHistory';
import { useMinuteNow, usePerpInfo, usePerpMarketStats } from './hooks';
import { Stat, valueSkeleton } from './StatsSection';

/** Props for {@link PerpSection}. */
export interface PerpSectionProps {
  /** A perpetual future (asset class 'perp'). */
  info: SymbolInfo;
}

/** Mark and index prices are quoted finer than the contract's tick. */
const EXTRA_DECIMALS = 2;

/**
 * What only a perpetual future has: the exchange's mark price and the spot index it tracks, how
 * far the last price sits from that index, the current funding rate and when funding is next
 * exchanged, and the funding payments of the last week. The live figures come from the exchange:
 * pushed every second while its stream is connected, otherwise refreshed every few seconds; the
 * funding history is refreshed every few minutes. A note says that paper trading ignores funding.
 */
export function PerpSection({ info }: PerpSectionProps) {
  const perp = usePerpInfo(info.symbol);
  const market = usePerpMarketStats(info.symbol);
  const quote = useQuote(info.symbol);
  const now = useMinuteNow();
  const source = useDataSource(info.symbol);
  const headingId = `k-details-perp-${info.symbol}`;
  const precision = info.pricePrecision + EXTRA_DECIMALS;
  const value = (render: (ready: NonNullable<typeof perp>) => string): ReactNode => (perp ? render(perp) : valueSkeleton);
  // Positive: the contract trades above the spot index.
  const premium = perp && quote && perp.indexPrice > 0 ? ((quote.price - perp.indexPrice) / perp.indexPrice) * 100 : null;
  const nextFunding = perp?.nextFundingTime ?? null;
  const untilFunding = nextFunding === null ? null : nextFunding - Math.max(now, Date.now());

  return (
    <section className="k-details__section" aria-labelledby={headingId} aria-busy={perp ? undefined : true}>
      <h3 id={headingId} className="k-details__heading k-details__heading--with-help">
        Perpetual contract
        <Popover
          placement="top-end"
          aria-label="About perpetual contracts"
          className="k-details__why"
          trigger={
            <button type="button" className="k-details__help" aria-label="About these figures">
              <Icon name="info" size={12} />
            </button>
          }
        >
          <p className="k-details__why-text">
            A perpetual is a futures contract without an expiry date. Its price is kept near the coin’s spot price by funding: when the rate is positive, holders of long
            positions pay holders of short positions at the next funding time, and the other way round when it is negative. Figures from {source.name}; paper trading
            here ignores funding.
          </p>
        </Popover>
      </h3>
      <dl className="k-details__stats">
        <Stat label="Mark price">{value((ready) => formatPrice(ready.markPrice, precision))}</Stat>
        <Stat label="Index price" caption="spot">
          {value((ready) => formatPrice(ready.indexPrice, precision))}
        </Stat>
        <Stat label="Premium to index">{perp ? formatPercent(premium, 3) : valueSkeleton}</Stat>
        <Stat label="Funding rate">{value((ready) => formatPercent(ready.fundingRate * 100, 4))}</Stat>
        <Stat label="Next funding" caption={untilFunding !== null && untilFunding > 0 ? `in ${formatDuration(untilFunding)}` : undefined}>
          {value((ready) => (ready.nextFundingTime === null ? '—' : formatClock(ready.nextFundingTime).slice(0, 5)))}
        </Stat>
      </dl>
      <h4 className="k-details__subheading">Funding, last 7 days</h4>
      <FundingHistory payments={market?.fundingHistory ?? []} loading={market === null} />
    </section>
  );
}
