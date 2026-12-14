import { memo, useMemo, useSyncExternalStore } from 'react';
import { getMarketDataVersion, getSparkline, subscribeMarketData } from '../../data';
import { cx } from '../../ui';

const WIDTH = 48;
const HEIGHT = 20;
const PAD = 2;
const POINTS = 24;

/** Direction used to colour a sparkline (the sign of the day change). */
export type SparkDirection = 'up' | 'down' | 'flat';

/** Props for {@link Sparkline}. */
export interface SparklineProps {
  symbol: string;
  direction: SparkDirection;
  className?: string;
}

function readSparkline(symbol: string): readonly number[] {
  try {
    return getSparkline(symbol, POINTS);
  } catch {
    return [];
  }
}

/** Maps prices onto the SVG box as a polyline `points` string. A flat or missing series is a mid line. */
export function sparklinePoints(values: readonly number[], width = WIDTH, height = HEIGHT, pad = PAD): string {
  const finite = values.filter((value) => Number.isFinite(value));
  const mid = height / 2;
  if (finite.length < 2) return `${pad},${mid} ${width - pad},${mid}`;
  let min = finite[0];
  let max = finite[0];
  for (const value of finite) {
    if (value < min) min = value;
    if (value > max) max = value;
  }
  const span = max - min;
  const step = (width - pad * 2) / (finite.length - 1);
  return finite
    .map((value, index) => {
      const x = pad + index * step;
      const y = span === 0 ? mid : pad + (1 - (value - min) / span) * (height - pad * 2);
      return `${Math.round(x * 100) / 100},${Math.round(y * 100) / 100}`;
    })
    .join(' ');
}

/**
 * A tiny line of the current (or most recent) session for one symbol, from the same request that
 * delivers its quote. Decorative: it is hidden from assistive technology, and the day change next
 * to it carries the same direction as text. A flat line is shown until the data has arrived.
 */
export const Sparkline = memo(function Sparkline({ symbol, direction, className }: SparklineProps) {
  // Re-read whenever the data layer received something new; the string only changes when the series did.
  const version = useSyncExternalStore(subscribeMarketData, getMarketDataVersion, getMarketDataVersion);
  const points = useMemo(() => sparklinePoints(readSparkline(symbol)), [symbol, version]);
  return (
    <svg
      className={cx('k-spark', `k-spark--${direction}`, className)}
      viewBox={`0 0 ${WIDTH} ${HEIGHT}`}
      width={WIDTH}
      height={HEIGHT}
      aria-hidden="true"
      focusable="false"
    >
      <polyline points={points} fill="none" strokeWidth="1.25" strokeLinejoin="round" strokeLinecap="round" />
    </svg>
  );
});
