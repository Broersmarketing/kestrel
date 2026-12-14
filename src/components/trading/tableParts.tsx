import type { MouseEvent, ReactNode } from 'react';
import { formatDateTime } from '../../lib/format';
import { useChartStore } from '../../store';
import type { OrderSide } from '../../store';
import { cx } from '../../ui';
import './tables.css';
import { SourceLogo } from '../common/SourceLogo';

/**
 * How a trading table is rendered: a full table, a table without its lower-priority columns, or
 * a list of cards for narrow containers.
 */
export type TableDensity = 'full' | 'compact' | 'cards';

/** A short message about the outcome of an action taken in the trading panel. */
export interface PanelNotice {
  tone: 'info' | 'warn';
  text: string;
}

/** Shows `symbol` on the chart (the order ticket follows the chart). */
export function chartSymbol(symbol: string): void {
  useChartStore.getState().setSymbol(symbol);
}

/** True when a click landed on a control inside a row, so the row itself should not react. */
export function isInteractiveTarget(event: MouseEvent<HTMLElement>): boolean {
  return event.target instanceof Element && event.target.closest('button, a, input, label') !== null;
}

/** The ticker as a button that charts the symbol; the keyboard route to what a row click does. */
export function SymbolButton({ symbol }: { symbol: string }) {
  return (
    <button type="button" className="k-ttable__symbol" aria-label={`Chart ${symbol}`} onClick={() => chartSymbol(symbol)}>
      {symbol}
      <SourceLogo symbol={symbol} />
    </button>
  );
}

/** 'Buy' / 'Sell' / 'Long' / 'Short' in the market-direction colour; the word carries the meaning. */
export function DirectionText({ up, children }: { up: boolean; children: ReactNode }) {
  return <span className={cx('k-direction', up ? 'k-direction--up' : 'k-direction--down')}>{children}</span>;
}

/** Display word for an order or fill side. */
export function sideWord(side: OrderSide): string {
  return side === 'buy' ? 'Buy' : 'Sell';
}

/** A local timestamp for an order or fill. */
export function TimeText({ time }: { time: number }) {
  return (
    <time className="num" dateTime={Number.isFinite(time) ? new Date(time).toISOString() : undefined}>
      {formatDateTime(time)}
    </time>
  );
}

/** One label / value pair of a card. */
export function Fact({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="k-tcard__fact">
      <dt>{label}</dt>
      <dd className="num">{children}</dd>
    </div>
  );
}
