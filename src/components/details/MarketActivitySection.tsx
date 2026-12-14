import type { ReactNode } from 'react';
import { formatCompact, formatPercent, formatPrice } from '../../lib/format';
import { useQuote } from '../../store';
import type { LongShortSplit, PerpMarketStats, SymbolInfo } from '../../types';
import { Icon, Popover } from '../../ui';
import { useDataSource } from '../common/useDataSource';
import { usePerpInfo, usePerpMarketStats } from './hooks';
import { Stat, valueSkeleton } from './StatsSection';

/** Props for {@link MarketActivitySection}. */
export interface MarketActivitySectionProps {
  /** A perpetual future (asset class 'perp'). */
  info: SymbolInfo;
}

/** The coin a perpetual is quoted in contracts of: 'BTC' for BTC-PERP. */
function baseAsset(symbol: string): string {
  return symbol.replace(/-PERP$/, '');
}

/** One long/short reading as a two-coloured bar with both shares and the ratio written out. */
function SplitBar({ label, split, loading }: { label: string; split: LongShortSplit | null; loading: boolean }) {
  const longPct = split ? split.long / (split.long + split.short) : 0;
  return (
    <div className="k-details__split">
      <div className="k-details__split-head">
        <span className="k-details__split-label">{label}</span>
        <span className="num k-details__split-ratio">{split ? `${formatPrice(split.ratio, 2)} ratio` : loading ? valueSkeleton : '—'}</span>
      </div>
      {split ? (
        <>
          <div className="k-details__split-bar" aria-hidden="true">
            <span className="k-details__split-long" style={{ inlineSize: `${longPct * 100}%` }} />
            <span className="k-details__split-short" />
          </div>
          <div className="k-details__split-legend num">
            <span className="k-details__split-legend-long">{formatPercent(longPct * 100, 1, false)} long</span>
            <span className="k-details__split-legend-short">{formatPercent((1 - longPct) * 100, 1, false)} short</span>
          </div>
        </>
      ) : null}
    </div>
  );
}

/**
 * How actively a perpetual trades and how traders are positioned: 24-hour turnover and trade
 * count, open interest (in USDT and in contracts) and its change over a day, taker buy/sell
 * volume, and the long/short split of all accounts and of the largest traders. Every figure comes
 * from the exchange's public statistics; turnover and open interest are refreshed every 10
 * seconds, the splits every minute.
 */
export function MarketActivitySection({ info }: MarketActivitySectionProps) {
  const stats = usePerpMarketStats(info.symbol);
  const perp = usePerpInfo(info.symbol);
  const quote = useQuote(info.symbol);
  const source = useDataSource(info.symbol);
  const headingId = `k-details-activity-${info.symbol}`;
  const base = baseAsset(info.symbol);
  const loading = stats === null;
  const value = (pick: (ready: PerpMarketStats) => string): ReactNode => (stats ? pick(stats) : valueSkeleton);
  const price = perp?.markPrice ?? quote?.price ?? null;
  const openInterestValue = stats?.openInterest != null && price !== null ? stats.openInterest * price : null;

  return (
    <section className="k-details__section" aria-labelledby={headingId} aria-busy={loading ? true : undefined}>
      <h3 id={headingId} className="k-details__heading k-details__heading--with-help">
        Market activity
        <Popover
          placement="top-end"
          aria-label="About market activity"
          className="k-details__why"
          trigger={
            <button type="button" className="k-details__help" aria-label="About these figures">
              <Icon name="info" size={12} />
            </button>
          }
        >
          <p className="k-details__why-text">
            Open interest is the number of contracts held open, valued at the mark price. Taker buy ÷ sell compares volume from orders that bought straight from the
            book with volume from orders that sold into it; above 1 means more aggressive buying. The long/short splits are the exchange’s own readings, updated every
            five minutes: “accounts” counts every account with a position, “top traders” weighs the largest positions. Figures from {source.name}.
          </p>
        </Popover>
      </h3>
      <dl className="k-details__stats">
        <Stat label="24h turnover" caption="USDT">
          {value((ready) => formatCompact(ready.quoteVolume24h))}
        </Stat>
        <Stat label="24h trades">{value((ready) => formatCompact(ready.trades24h))}</Stat>
        <Stat label="Open interest" caption="USDT">
          {stats ? formatCompact(openInterestValue) : valueSkeleton}
        </Stat>
        <Stat label="Open interest" caption={base}>
          {value((ready) => formatCompact(ready.openInterest, info.qtyPrecision))}
        </Stat>
        <Stat label="OI change, 24h">{value((ready) => formatPercent(ready.openInterestChange24h, 2))}</Stat>
        <Stat label="Taker buy ÷ sell" caption="24h">
          {value((ready) => (ready.takerBuySell ? formatPrice(ready.takerBuySell.ratio, 3) : '—'))}
        </Stat>
      </dl>
      <SplitBar label="Accounts long / short" split={stats?.accounts ?? null} loading={loading} />
      <SplitBar label="Top traders long / short" split={stats?.topTraders ?? null} loading={loading} />
    </section>
  );
}
