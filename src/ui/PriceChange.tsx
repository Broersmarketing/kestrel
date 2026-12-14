import type { HTMLAttributes, Ref } from 'react';
import { direction, formatPercent, formatSigned } from '../lib/format';
import { cx } from './cx';
import './PriceChange.css';

/** Props for {@link PriceChange}. */
export interface PriceChangeProps extends Omit<HTMLAttributes<HTMLSpanElement>, 'children'> {
  /** Absolute change in price units. Omit to show only the percentage. */
  change?: number | null;
  /** Change in percent units (1.25 means 1.25%). Omit to show only the absolute change. */
  percent?: number | null;
  /** Decimals for the absolute change (the symbol's price precision). Default 2. */
  precision?: number;
  /** Decimals for the percentage. Default 2. */
  percentDigits?: number;
  /** Show the ▲ / ▼ / – glyph before the numbers. Default true. */
  showArrow?: boolean;
  /** Text size: sm 12px, md 13px, lg 16px. Default 'md'. */
  size?: 'sm' | 'md' | 'lg';
  ref?: Ref<HTMLSpanElement>;
}

/** Direction a {@link PriceChange} is showing. */
export type PriceDirection = 'up' | 'down' | 'flat';

/**
 * Direction of a change after rounding to the digits that will be displayed, so a move that
 * renders as "0.00" is flat rather than a coloured zero.
 */
export function priceDirection(value: number | null | undefined, digits = 2): PriceDirection {
  const sign = direction(value, 0.5 * 10 ** -Math.max(0, digits) - 1e-12);
  return sign > 0 ? 'up' : sign < 0 ? 'down' : 'flat';
}

/**
 * The one shared way to show a price move. Direction is carried three ways (arrow glyph, explicit
 * +/− sign and the --up/--down colour), so it survives colour blindness and monochrome displays.
 *
 * Renders e.g. "▲ +1.25 (+0.52%)", "▼ −0.40%", "– 0.00 (0.00%)", or "—" when no value is known.
 * Direction comes from `change`, or from `percent` when `change` is not given.
 */
export function PriceChange({ change, percent, precision = 2, percentDigits = 2, showArrow = true, size = 'md', className, ref, ...rest }: PriceChangeProps) {
  const hasChange = change !== null && change !== undefined && Number.isFinite(change);
  const hasPercent = percent !== null && percent !== undefined && Number.isFinite(percent);
  const showChange = change !== undefined;
  const showPercent = percent !== undefined;

  if (!hasChange && !hasPercent) {
    return (
      <span ref={ref} className={cx('k-change', 'k-change--flat', `k-change--${size}`, 'num', className)} data-direction="flat" {...rest}>
        —
      </span>
    );
  }

  const dir = hasChange ? priceDirection(change, precision) : priceDirection(percent, percentDigits);
  const glyph = dir === 'up' ? '▲' : dir === 'down' ? '▼' : '–';
  const changeText = showChange ? formatSigned(change, precision) : null;
  const percentText = showPercent ? formatPercent(percent, percentDigits) : null;

  return (
    <span ref={ref} className={cx('k-change', `k-change--${dir}`, `k-change--${size}`, 'num', className)} data-direction={dir} {...rest}>
      {showArrow ? (
        <span className="k-change__arrow" aria-hidden="true">
          {glyph}
        </span>
      ) : null}
      {changeText !== null ? <span className="k-change__value">{changeText}</span> : null}
      {percentText !== null ? <span className="k-change__percent">{changeText !== null ? `(${percentText})` : percentText}</span> : null}
    </span>
  );
}
