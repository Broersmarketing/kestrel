import { useMemo } from 'react';
import { getSymbol } from '../../data';
import { formatMoney, formatPrice, formatQty } from '../../lib/format';
import { useChartStore, usePositionRows, useTradingStore, useUiStore } from '../../store';
import type { PositionRow } from '../../store';
import type { SymbolInfo } from '../../types';
import { Badge, Button, EmptyState, IconButton, VisuallyHidden, cx } from '../../ui';
import { Pnl } from './Pnl';
import { DirectionText, Fact, SymbolButton, chartSymbol, isInteractiveTarget } from './tableParts';
import type { PanelNotice, TableDensity } from './tableParts';
import { ASSET_CLASS_TAGS, quantityUnit } from './ticketModel';

/** Props for {@link PositionsTable}. */
export interface PositionsTableProps {
  density: TableDensity;
  /** Receives outcomes worth telling the user about (a close that has to wait, a refusal). */
  onNotice: (notice: PanelNotice) => void;
}

interface PositionView {
  row: PositionRow;
  symbol: string;
  info: SymbolInfo | undefined;
  long: boolean;
  /** 'Long 10' / 'Short 0.25'. */
  size: string;
  unit: string;
  pricePrecision: number;
}

function toView(row: PositionRow): PositionView {
  const { position } = row;
  const info = getSymbol(position.symbol);
  const size = Math.abs(position.qty);
  return {
    row,
    symbol: position.symbol,
    info,
    long: position.qty > 0,
    size: formatQty(size, info?.qtyPrecision ?? 8),
    unit: quantityUnit(info?.assetClass ?? 'stock', size),
    pricePrecision: info?.pricePrecision ?? 2,
  };
}

/**
 * Open positions, valued at the latest quote of every held symbol: side and size,
 * average price, mark, market value and unrealised profit or loss. A position can be closed at
 * market, sent to the order ticket, or shown on the chart by activating its row.
 */
export function PositionsTable({ density, onNotice }: PositionsTableProps) {
  const rows = usePositionRows();
  const charted = useChartStore((state) => state.symbol);
  const views = useMemo(() => rows.map(toView), [rows]);

  if (views.length === 0) {
    return <EmptyState size="sm" icon="wallet" title="No open positions" description="Place a paper order to get started." />;
  }

  const close = (view: PositionView): void => {
    const outcome = useTradingStore.getState().closePosition(view.symbol);
    if (!outcome.ok) {
      // 'order' means a closing order is already queued: that is information, not a failure.
      onNotice({ tone: outcome.field === 'order' ? 'info' : 'warn', text: outcome.message });
    } else if (outcome.fills.length === 0) {
      onNotice({
        tone: 'info',
        text: `The closing order for ${view.symbol} is waiting. It will fill when the market opens.`,
      });
    }
  };

  const trade = (view: PositionView): void => {
    useUiStore.getState().prefillOrderTicket({
      symbol: view.symbol,
      side: view.long ? 'sell' : 'buy',
      qty: Math.abs(view.row.position.qty),
    });
  };

  if (density === 'cards') {
    return (
      <ul className="k-tcards" aria-label="Open positions">
        {views.map((view) => (
          <li key={view.symbol} className="k-tcard" aria-current={view.symbol === charted ? 'true' : undefined}>
            <div className="k-tcard__head">
              <SymbolButton symbol={view.symbol} />
              {view.info ? <Badge>{ASSET_CLASS_TAGS[view.info.assetClass]}</Badge> : null}
              <span className="k-tcard__lead">
                <DirectionText up={view.long}>{view.long ? 'Long' : 'Short'}</DirectionText>{' '}
                <span className="num">{view.size}</span> {view.unit}
              </span>
            </div>
            <dl className="k-tcard__facts">
              <Fact label="Avg price">{formatPrice(view.row.position.avgPrice, view.pricePrecision)}</Fact>
              <Fact label="Last price">{formatPrice(view.row.mark, view.pricePrecision)}</Fact>
              <Fact label="Market value">{formatMoney(view.row.marketValue)}</Fact>
              <Fact label="Unrealised P&L">
                <Pnl value={view.row.unrealizedPnl} percent={view.row.unrealizedPct} />
              </Fact>
            </dl>
            <div className="k-tcard__actions">
              <Button size="sm" aria-label={`Close ${view.symbol} position`} onClick={() => close(view)}>
                Close position
              </Button>
              <Button size="sm" variant="ghost" leadingIcon="trade" aria-label={`Trade ${view.symbol}`} onClick={() => trade(view)}>
                Trade
              </Button>
            </div>
          </li>
        ))}
      </ul>
    );
  }

  const full = density === 'full';
  return (
    <table className={cx('k-ttable', !full && 'k-ttable--compact')}>
      <caption className="k-visually-hidden">Open positions, valued at the last prices received</caption>
      <thead>
        <tr>
          <th scope="col">Symbol</th>
          <th scope="col">Position</th>
          <th scope="col" className="k-ttable__num">
            Avg price
          </th>
          <th scope="col" className="k-ttable__num">
            Last price
          </th>
          {full ? (
            <th scope="col" className="k-ttable__num">
              Market value
            </th>
          ) : null}
          <th scope="col" className="k-ttable__num">
            Unrealised P&amp;L
          </th>
          <th scope="col" className="k-ttable__actions">
            <VisuallyHidden>Actions</VisuallyHidden>
          </th>
        </tr>
      </thead>
      <tbody>
        {views.map((view) => (
          <tr
            key={view.symbol}
            className="k-ttable__row--link"
            aria-current={view.symbol === charted ? 'true' : undefined}
            onClick={(event) => {
              if (!isInteractiveTarget(event)) chartSymbol(view.symbol);
            }}
          >
            <th scope="row">
              <span className="k-ttable__ident">
                <SymbolButton symbol={view.symbol} />
                {full && view.info ? <Badge>{ASSET_CLASS_TAGS[view.info.assetClass]}</Badge> : null}
              </span>
            </th>
            <td>
              <DirectionText up={view.long}>{view.long ? 'Long' : 'Short'}</DirectionText> <span className="num">{view.size}</span>
            </td>
            <td className="k-ttable__num num">{formatPrice(view.row.position.avgPrice, view.pricePrecision)}</td>
            <td className="k-ttable__num num">{formatPrice(view.row.mark, view.pricePrecision)}</td>
            {full ? <td className="k-ttable__num num">{formatMoney(view.row.marketValue)}</td> : null}
            <td className="k-ttable__num">
              <Pnl value={view.row.unrealizedPnl} percent={view.row.unrealizedPct} />
            </td>
            <td className="k-ttable__actions">
              <span className="k-ttable__buttons">
                <Button size="sm" aria-label={`Close ${view.symbol} position`} onClick={() => close(view)}>
                  Close
                </Button>
                {full ? (
                  <Button size="sm" variant="ghost" aria-label={`Trade ${view.symbol}`} onClick={() => trade(view)}>
                    Trade
                  </Button>
                ) : (
                  <IconButton size="sm" icon="trade" label={`Trade ${view.symbol}`} onClick={() => trade(view)} />
                )}
              </span>
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}
