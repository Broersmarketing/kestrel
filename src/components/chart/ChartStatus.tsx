import { useChartStore } from '../../store';
import { barsLabel } from './lib/labels';
import { EmptyState, Skeleton, Spinner } from '../../ui';
import { useChartView } from './viewStore';

/** Heights (percent) of the placeholder bars: a fixed, chart-like silhouette. */
const GHOST_BARS = [38, 46, 42, 55, 61, 52, 66, 72, 64, 58, 69, 78, 74, 63, 70, 82, 76, 68, 74, 86, 80, 71, 77, 88];

/**
 * Loading, error and empty states of the chart, laid over the plot.
 *
 * - Loading a new symbol: a chart-shaped skeleton (the canvas underneath is already cleared).
 * - Loading another interval of the same symbol: the previous bars stay, dimmed by the stage, with
 *   a small progress pill; the overlay blocks input so the stale view cannot be worked on.
 * - Error: the reason and a Retry button. Empty: an explanation and a way out.
 * - While an older page is being fetched: a small "Loading earlier bars" note at the left edge.
 */
export function ChartStatus() {
  const symbol = useChartStore((state) => state.symbol);
  const interval = useChartStore((state) => state.interval);
  const status = useChartView((state) => state.status);
  const error = useChartView((state) => state.error);
  const hasBars = useChartView((state) => state.candles.length > 0);
  const historyLoading = useChartView((state) => state.historyLoading);
  const retry = useChartView((state) => state.retry);
  const pricePane = useChartView((state) => state.layout?.panes[0]);

  if (status === 'loading') {
    return (
      <div className="k-chart-status" data-kind={hasBars ? 'refresh' : 'initial'}>
        {hasBars ? null : (
          <div className="k-chart-status__ghost" aria-hidden="true">
            {GHOST_BARS.map((height, index) => (
              <Skeleton key={index} width="100%" height={`${height}%`} />
            ))}
          </div>
        )}
        <div className="k-chart-status__pill" role="status">
          <Spinner size="sm" label="" />
          <span>
            Loading {symbol} {barsLabel(interval)}…
          </span>
        </div>
      </div>
    );
  }

  if (status === 'error') {
    return (
      <div className="k-chart-status" data-kind="message">
        <EmptyState
          tone="danger"
          icon="warning"
          title={`${symbol} could not be loaded`}
          description={error ?? 'The data source did not respond.'}
          action={{ label: 'Retry', icon: 'refresh', onClick: retry }}
        />
      </div>
    );
  }

  if (status === 'empty') {
    return (
      <div className="k-chart-status" data-kind="message">
        <EmptyState
          icon="chart"
          title={`No ${barsLabel(interval)} for ${symbol}`}
          description="The data source has no bars for this symbol at this interval. Reload, or switch to daily bars."
          action={{ label: 'Reload', icon: 'refresh', onClick: retry }}
          secondaryAction={interval === '1D' ? undefined : { label: 'Show 1 day bars', onClick: () => useChartStore.getState().setInterval('1D') }}
        />
      </div>
    );
  }

  if (!historyLoading) return null;
  return (
    // Physical offsets on purpose: they mirror the canvas geometry.
    <div className="k-chart-history" role="status" style={{ top: pricePane ? pricePane.top + pricePane.height / 2 : '40%', left: 8 }}>
      <Spinner size="sm" label="" />
      <span>Loading earlier bars</span>
    </div>
  );
}
