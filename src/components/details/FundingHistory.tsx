import { formatDateTime, formatPercent } from '../../lib/format';
import type { FundingPayment } from '../../types';
import { Skeleton } from '../../ui';
import { Stat } from './StatsSection';

const HOUR = 3_600_000;
const WIDTH = 240;
const HEIGHT = 40;
const GAP = 1;

/** Typical time between two payments (median of the gaps), or null with fewer than two payments. */
export function fundingInterval(payments: readonly FundingPayment[]): number | null {
  const gaps: number[] = [];
  for (let i = 1; i < payments.length; i += 1) gaps.push(payments[i].time - payments[i - 1].time);
  if (gaps.length === 0) return null;
  gaps.sort((a, b) => a - b);
  // Settlement times carry a few milliseconds of jitter: round to the hour.
  return Math.max(1, Math.round(gaps[Math.floor(gaps.length / 2)] / HOUR)) * HOUR;
}

/** Average rate per payment and what it adds up to over a year, both as fractions. */
export function fundingSummary(payments: readonly FundingPayment[]): { average: number; annualised: number | null; interval: number | null } | null {
  if (payments.length === 0) return null;
  const average = payments.reduce((sum, payment) => sum + payment.rate, 0) / payments.length;
  const interval = fundingInterval(payments);
  return { average, interval, annualised: interval === null ? null : average * ((365 * 24 * HOUR) / interval) };
}

/**
 * The funding payments of the last week as a strip of bars around a zero line (above: longs paid
 * shorts; below: shorts paid longs), with the average rate and its annualised equivalent. The
 * strip is described in its accessible name; each bar shows its time and rate on hover.
 */
export function FundingHistory({ payments, loading }: { payments: readonly FundingPayment[]; loading: boolean }) {
  const summary = fundingSummary(payments);
  if (loading) return <Skeleton width="100%" height={HEIGHT} />;
  if (!summary) return <p className="k-details__note">No funding history from the exchange.</p>;

  const rates = payments.map((payment) => payment.rate);
  const extent = Math.max(...rates.map(Math.abs), 1e-9);
  const highest = Math.max(...rates);
  const lowest = Math.min(...rates);
  const mid = HEIGHT / 2;
  const slot = WIDTH / payments.length;
  const barWidth = Math.max(1, slot - GAP);
  const hours = summary.interval === null ? null : Math.round(summary.interval / HOUR);
  const label =
    `Funding over the last 7 days: ${payments.length} payments, from ${formatPercent(lowest * 100, 4)} to ${formatPercent(highest * 100, 4)}, ` +
    `average ${formatPercent(summary.average * 100, 4)}.`;

  return (
    <div className="k-details__funding">
      <svg className="k-details__funding-chart" viewBox={`0 0 ${WIDTH} ${HEIGHT}`} preserveAspectRatio="none" role="img" aria-label={label}>
        <line x1={0} x2={WIDTH} y1={mid} y2={mid} className="k-details__funding-zero" />
        {payments.map((payment, i) => {
          const size = Math.max(1, (Math.abs(payment.rate) / extent) * (mid - 1));
          const y = payment.rate >= 0 ? mid - size : mid;
          return (
            <rect
              key={payment.time}
              x={i * slot + GAP / 2}
              y={y}
              width={barWidth}
              height={size}
              className={payment.rate >= 0 ? 'k-details__funding-bar k-details__funding-bar--pos' : 'k-details__funding-bar k-details__funding-bar--neg'}
            >
              <title>{`${formatDateTime(payment.time)}: ${formatPercent(payment.rate * 100, 4)}`}</title>
            </rect>
          );
        })}
      </svg>
      <dl className="k-details__stats">
        <Stat label="7-day average" caption={hours === null ? undefined : `every ${hours} h`}>
          {formatPercent(summary.average * 100, 4)}
        </Stat>
        <Stat label="Annualised">{formatPercent(summary.annualised === null ? null : summary.annualised * 100, 2)}</Stat>
      </dl>
    </div>
  );
}
