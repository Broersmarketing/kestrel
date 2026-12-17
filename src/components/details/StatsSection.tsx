import type { ReactNode } from 'react';
import { formatCompact, formatPercent, formatPrice } from '../../lib/format';
import { useQuote } from '../../store';
import type { SymbolInfo, SymbolStats } from '../../types';
import { Button, Icon, Popover, PriceChange, Skeleton, Tooltip, VisuallyHidden } from '../../ui';
import { useSymbolStats } from './hooks';
import { RangeBar } from './RangeBar';

/** Props for {@link StatsSection}. */
export interface StatsSectionProps {
  info: SymbolInfo;
}

const PERFORMANCE_WINDOWS: readonly { key: keyof SymbolStats['perf']; short: string; long: string }[] = [
  { key: 'w1', short: '1W', long: '1 week' },
  { key: 'm1', short: '1M', long: '1 month' },
  { key: 'm3', short: '3M', long: '3 months' },
  { key: 'ytd', short: 'YTD', long: 'Year to date' },
  { key: 'y1', short: '1Y', long: '1 year' },
];

function noMarketCapReason(info: SymbolInfo): string {
  if (info.assetClass === 'forex') return 'Market capitalisation does not apply to currency pairs.';
  if (info.assetClass === 'index') return 'Market capitalisation does not apply to an index.';
  if (info.assetClass === 'perp') return 'Market capitalisation does not apply to a futures contract.';
  return 'Market capitalisation is not provided by this data source.';
}

/**
 * An em dash that explains itself: the reason shows as a tooltip on hover or keyboard focus, and
 * in a small popover on click or tap, so it is reachable with every input.
 */
function NotApplicable({ reason }: { reason: string }) {
  return (
    <Popover
      placement="top-start"
      aria-label="Why there is no value"
      className="k-details__why"
      trigger={
        <Tooltip content={reason} describeChild={false}>
          <button type="button" className="k-details__na" aria-label={`Not applicable. ${reason}`}>
            <span aria-hidden="true">—</span>
            <Icon name="info" size={12} />
          </button>
        </Tooltip>
      }
    >
      <p className="k-details__why-text">{reason}</p>
    </Popover>
  );
}

/** One labelled figure of a statistics grid, with an optional muted caption after the value. */
export function Stat({ label, caption, children }: { label: string; caption?: string; children: ReactNode }) {
  return (
    <div className="k-details__stat">
      <dt>{label}</dt>
      <dd>
        <span className="num">{children}</span>
        {caption ? <span className="k-details__stat-caption"> {caption}</span> : null}
      </dd>
    </div>
  );
}

/** Placeholder for a figure that is still loading. */
export const valueSkeleton = <Skeleton variant="text" width={64} />;

/**
 * Ranges, key statistics and performance of the charted instrument. Quote-based figures (day
 * range, open, previous close, volume) follow every tick; the slow statistics are computed off
 * the render path, show skeletons until they arrive and are refreshed once a minute.
 */
export function StatsSection({ info }: StatsSectionProps) {
  const quote = useQuote(info.symbol);
  const { state, retry } = useSymbolStats(info.symbol);
  const stats = state.status === 'ready' ? state.stats : null;
  const loading = state.status === 'loading';
  const precision = info.pricePrecision;
  const slow = (render: (ready: SymbolStats) => ReactNode): ReactNode => (stats ? render(stats) : loading ? valueSkeleton : '—');

  return (
    <>
      <section className="k-details__section" aria-labelledby={`k-details-ranges-${info.symbol}`}>
        <h3 id={`k-details-ranges-${info.symbol}`} className="k-details__heading">
          Ranges
        </h3>
        {quote ? (
          <RangeBar label="Day range" low={quote.dayLow} high={quote.dayHigh} current={quote.price} precision={precision} />
        ) : (
          <Skeleton height={40} />
        )}
        {stats && quote ? (
          <RangeBar label="52-week range" low={stats.week52Low} high={stats.week52High} current={quote.price} precision={precision} />
        ) : state.status === 'error' ? null : (
          <Skeleton height={40} />
        )}
      </section>

      <section className="k-details__section" aria-labelledby={`k-details-stats-${info.symbol}`} aria-busy={loading || undefined}>
        <h3 id={`k-details-stats-${info.symbol}`} className="k-details__heading">
          Key statistics
        </h3>
        {loading ? <VisuallyHidden role="status">Loading statistics</VisuallyHidden> : null}
        {state.status === 'error' ? (
          <div className="k-details__error" role="alert">
            <Icon name="warning" size={14} />
            <span>Some statistics could not be loaded from the data source.</span>
            <Button size="sm" variant="secondary" leadingIcon="refresh" onClick={retry}>
              Retry
            </Button>
          </div>
        ) : null}
        <dl className="k-details__stats">
          <Stat label="Open">{quote ? formatPrice(quote.dayOpen, precision) : valueSkeleton}</Stat>
          <Stat label="Previous close">{quote ? formatPrice(quote.prevClose, precision) : valueSkeleton}</Stat>
          <Stat label="Day volume" caption={info.assetClass === 'perp' ? 'coins' : undefined}>
            {quote ? formatCompact(quote.dayVolume) : valueSkeleton}
          </Stat>
          <Stat label="Average volume" caption="30 sessions">
            {slow((ready) => formatCompact(ready.avgVolume))}
          </Stat>
          <Stat label="Market cap">
            {slow((ready) => (ready.marketCap === null ? <NotApplicable reason={noMarketCapReason(info)} /> : `${formatCompact(ready.marketCap)} ${info.currency}`))}
          </Stat>
          <Stat label="30-day volatility" caption="annualised">
            {slow((ready) => formatPercent(ready.volatility30d, 1, false))}
          </Stat>
        </dl>
      </section>

      <section className="k-details__section" aria-labelledby={`k-details-perf-${info.symbol}`} aria-busy={loading || undefined}>
        <h3 id={`k-details-perf-${info.symbol}`} className="k-details__heading">
          Performance
        </h3>
        <dl className="k-details__perf">
          {PERFORMANCE_WINDOWS.map((window) => (
            <div key={window.key} className="k-details__perf-item">
              <dt>
                <span aria-hidden="true">{window.short}</span>
                <VisuallyHidden>{window.long}</VisuallyHidden>
              </dt>
              <dd>
                {slow((ready) => {
                  const value = ready.perf[window.key];
                  return value === null ? (
                    <>
                      <span aria-hidden="true">—</span>
                      <VisuallyHidden>Not available</VisuallyHidden>
                    </>
                  ) : (
                    <PriceChange percent={value} percentDigits={Math.abs(value) >= 100 ? 1 : 2} size="sm" />
                  );
                })}
              </dd>
            </div>
          ))}
        </dl>
      </section>
    </>
  );
}
