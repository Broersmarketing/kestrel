import type { ReactNode } from 'react';
import { formatMoney } from '../../lib/format';
import { useAccountSummary } from '../../store';
import { PriceChange, cx } from '../../ui';
import { Pnl } from './Pnl';
import './AccountSummary.css';

/** Props for {@link AccountSummary}. */
export interface AccountSummaryProps {
  /** 'row' is one line that scrolls sideways when it runs out of room; 'grid' wraps into columns. */
  layout?: 'row' | 'grid';
  className?: string;
}

interface Stat {
  key: string;
  label: string;
  value: ReactNode;
}

/**
 * The paper account at a glance: equity, cash, buying power, unrealised and realised profit and
 * loss, and the return on the starting balance. Every figure comes from the engine's account
 * summary, revalued whenever the quote of a held symbol changes.
 */
export function AccountSummary({ layout = 'row', className }: AccountSummaryProps) {
  const summary = useAccountSummary();
  const stats: Stat[] = [
    { key: 'equity', label: 'Equity', value: formatMoney(summary.equity) },
    { key: 'cash', label: 'Cash', value: formatMoney(summary.cash) },
    { key: 'buying-power', label: 'Buying power', value: formatMoney(summary.buyingPower) },
    { key: 'unrealised', label: 'Unrealised P&L', value: <Pnl value={summary.unrealizedPnl} /> },
    { key: 'realised', label: 'Realised P&L', value: <Pnl value={summary.realizedPnl} /> },
    { key: 'return', label: 'Return', value: <PriceChange percent={summary.returnPct} /> },
  ];
  const row = layout === 'row';
  return (
    <div
      className={cx('k-account', `k-account--${layout}`, className)}
      role="group"
      aria-label="Account summary"
      // A row that scrolls sideways has to be reachable from the keyboard.
      tabIndex={row ? 0 : undefined}
    >
      <dl className="k-account__list">
        {stats.map((stat) => (
          <div key={stat.key} className="k-account__stat" data-stat={stat.key}>
            <dt className="k-account__label">{stat.label}</dt>
            <dd className="k-account__value num">{stat.value}</dd>
          </div>
        ))}
      </dl>
    </div>
  );
}
