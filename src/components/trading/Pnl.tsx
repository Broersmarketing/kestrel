import { formatMoneySigned, formatPercent } from '../../lib/format';
import { cx, priceDirection } from '../../ui';
import './Pnl.css';

/** Props for {@link Pnl}. */
export interface PnlProps {
  /** Profit or loss in account currency. */
  value: number;
  /** Optional percentage shown in brackets after the amount (already in percent units). */
  percent?: number;
  className?: string;
}

/**
 * A profit-and-loss amount. Direction is carried three ways (arrow glyph, explicit sign and the
 * up / down colour), so it never rests on colour alone; an amount that rounds to zero is flat.
 */
export function Pnl({ value, percent, className }: PnlProps) {
  const direction = priceDirection(value, 2);
  const glyph = direction === 'up' ? '▲' : direction === 'down' ? '▼' : '–';
  return (
    <span className={cx('k-pnl', `k-pnl--${direction}`, 'num', className)} data-direction={direction}>
      <span className="k-pnl__arrow" aria-hidden="true">
        {glyph}
      </span>
      <span>{formatMoneySigned(value)}</span>
      {percent !== undefined ? <span className="k-pnl__percent">({formatPercent(percent)})</span> : null}
    </span>
  );
}
