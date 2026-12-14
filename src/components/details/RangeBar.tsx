import { formatPrice } from '../../lib/format';

/** Props for {@link RangeBar}. */
export interface RangeBarProps {
  /** What the range covers, e.g. "Day range". */
  label: string;
  low: number;
  high: number;
  /** The current price, marked on the track. */
  current: number;
  /** Price decimals of the instrument. */
  precision: number;
}

/** Position of `current` between `low` and `high` as 0..1. A zero-width range puts the marker in the middle. */
export function rangeRatio(low: number, high: number, current: number): number {
  const span = high - low;
  if (!Number.isFinite(span) || span <= 0 || !Number.isFinite(current)) return 0.5;
  return Math.min(1, Math.max(0, (current - low) / span));
}

/**
 * A low-to-high track with a marker at the current price. Exposed to assistive technology as one
 * image with a full sentence ("Day range 228.10 to 232.40, current 231.40"); the low and high are
 * also printed at the ends of the track.
 */
export function RangeBar({ label, low, high, current, precision }: RangeBarProps) {
  const percent = `${Math.round(rangeRatio(low, high, current) * 1000) / 10}%`;
  const lowText = formatPrice(low, precision);
  const highText = formatPrice(high, precision);
  return (
    <div className="k-range" role="img" aria-label={`${label} ${lowText} to ${highText}, current ${formatPrice(current, precision)}`}>
      <div className="k-range__label">{label}</div>
      <div className="k-range__track">
        <span className="k-range__fill" style={{ inlineSize: percent }} />
        <span className="k-range__marker" style={{ insetInlineStart: percent }} />
      </div>
      <div className="k-range__ends">
        <span>
          <span className="k-range__end-label">Low</span> <span className="num">{lowText}</span>
        </span>
        <span>
          <span className="k-range__end-label">High</span> <span className="num">{highText}</span>
        </span>
      </div>
    </div>
  );
}
