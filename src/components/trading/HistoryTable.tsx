import { formatPrice, formatQty } from '../../lib/format';
import { selectFills, useTradingStore } from '../../store';
import { EmptyState } from '../../ui';
import { Pnl } from './Pnl';
import { DirectionText, Fact, SymbolButton, TimeText, sideWord } from './tableParts';
import type { TableDensity } from './tableParts';
import { pricePrecisionOf, qtyPrecisionOf } from './ticketModel';

/** Props for {@link HistoryTable}. */
export interface HistoryTableProps {
  density: TableDensity;
}

/**
 * Paper executions, newest first, with the profit or loss each one realised and the
 * account's total realised profit and loss underneath.
 */
export function HistoryTable({ density }: HistoryTableProps) {
  const fills = useTradingStore(selectFills);
  const realized = useTradingStore((state) => state.account.realizedPnl);

  if (fills.length === 0) {
    return <EmptyState size="sm" icon="clock" title="No fills yet" description="Paper fills are listed here as your orders fill." />;
  }

  if (density === 'cards') {
    return (
      <div className="k-tcards-wrap">
        <ul className="k-tcards" aria-label="Fill history">
          {fills.map((fill) => (
            <li key={fill.id} className="k-tcard">
              <div className="k-tcard__head">
                <SymbolButton symbol={fill.symbol} />
                <span className="k-tcard__lead">
                  <DirectionText up={fill.side === 'buy'}>{sideWord(fill.side)}</DirectionText>{' '}
                  <span className="num">{formatQty(fill.qty, qtyPrecisionOf(fill.symbol))}</span> at{' '}
                  <span className="num">{formatPrice(fill.price, pricePrecisionOf(fill.symbol))}</span>
                </span>
              </div>
              <dl className="k-tcard__facts">
                <Fact label="Time">
                  <TimeText time={fill.time} />
                </Fact>
                <Fact label="Realised P&L">
                  <Pnl value={fill.realizedPnl} />
                </Fact>
              </dl>
            </li>
          ))}
        </ul>
        <p className="k-tcards__total">
          <span>Total realised P&amp;L</span>
          <Pnl value={realized} />
        </p>
      </div>
    );
  }

  return (
    <table className="k-ttable">
      <caption className="k-visually-hidden">Paper fills, newest first</caption>
      <thead>
        <tr>
          <th scope="col">Time</th>
          <th scope="col">Symbol</th>
          <th scope="col">Side</th>
          <th scope="col" className="k-ttable__num">
            Quantity
          </th>
          <th scope="col" className="k-ttable__num">
            Price
          </th>
          <th scope="col" className="k-ttable__num">
            Realised P&amp;L
          </th>
        </tr>
      </thead>
      <tbody>
        {fills.map((fill) => (
          <tr key={fill.id}>
            <td>
              <TimeText time={fill.time} />
            </td>
            <th scope="row">
              <SymbolButton symbol={fill.symbol} />
            </th>
            <td>
              <DirectionText up={fill.side === 'buy'}>{sideWord(fill.side)}</DirectionText>
            </td>
            <td className="k-ttable__num num">{formatQty(fill.qty, qtyPrecisionOf(fill.symbol))}</td>
            <td className="k-ttable__num num">{formatPrice(fill.price, pricePrecisionOf(fill.symbol))}</td>
            <td className="k-ttable__num">
              <Pnl value={fill.realizedPnl} />
            </td>
          </tr>
        ))}
      </tbody>
      <tfoot>
        <tr>
          <th scope="row" colSpan={5}>
            Total realised P&amp;L
          </th>
          <td className="k-ttable__num">
            <Pnl value={realized} />
          </td>
        </tr>
      </tfoot>
    </table>
  );
}
