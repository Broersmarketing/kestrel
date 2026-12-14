import { useMemo } from 'react';
import { formatPrice, formatQty } from '../../lib/format';
import { ORDER_TYPE_LABELS, selectOrderHistory, selectWorkingOrders, useQuotes, useTradingStore } from '../../store';
import type { Order } from '../../store';
import type { Quote } from '../../types';
import { Badge, Button, Checkbox, EmptyState, IconButton, VisuallyHidden, cx } from '../../ui';
import { DirectionText, Fact, SymbolButton, TimeText, sideWord } from './tableParts';
import type { PanelNotice, TableDensity } from './tableParts';
import { pricePrecisionOf, qtyPrecisionOf } from './ticketModel';

/** How many recently cancelled or rejected orders the list shows when they are included. */
export const RECENT_CLOSED_ORDERS = 25;

/** Props for {@link OrdersTable}. */
export interface OrdersTableProps {
  density: TableDensity;
  /** Also list recently cancelled and rejected orders, with the reason for a rejection. */
  showClosed: boolean;
  onNotice: (notice: PanelNotice) => void;
}

interface OrderView {
  order: Order;
  working: boolean;
  pricePrecision: number;
  qty: string;
  /** The order's own limit / stop price, or null for a market order. */
  level: number | null;
  /** The price the engine compares the order with (the last price; ask / bid when the source has a book). */
  current: number | null;
  /** False while the instrument's session is closed, so the order cannot fill yet. */
  sessionOpen: boolean;
}

function toView(order: Order, quote: Quote | undefined): OrderView {
  const working = order.status === 'working';
  return {
    order,
    working,
    pricePrecision: pricePrecisionOf(order.symbol),
    qty: formatQty(order.qty, qtyPrecisionOf(order.symbol)),
    level: order.type === 'limit' ? (order.limitPrice ?? null) : order.type === 'stop' ? (order.stopPrice ?? null) : null,
    current: working && quote ? (order.side === 'buy' ? quote.ask : quote.bid) : null,
    sessionOpen: quote?.marketOpen ?? true,
  };
}

function StatusBadge({ view }: { view: OrderView }) {
  const { status } = view.order;
  if (status === 'working') {
    return view.sessionOpen ? (
      <Badge tone="accent" dot>
        Working
      </Badge>
    ) : (
      <Badge tone="info" icon="clock">
        Waiting for open
      </Badge>
    );
  }
  if (status === 'rejected') {
    return (
      <Badge tone="warn" icon="warning">
        Rejected
      </Badge>
    );
  }
  return <Badge>{status === 'cancelled' ? 'Cancelled' : 'Filled'}</Badge>;
}

/**
 * Working orders, newest first, with the price each one is waiting for and the latest quote
 * it is compared with. Recently cancelled and rejected orders can be included; a rejected order
 * shows the engine's reason.
 */
export function OrdersTable({ density, showClosed, onNotice }: OrdersTableProps) {
  const working = useTradingStore(selectWorkingOrders);
  const history = useTradingStore(selectOrderHistory);
  const symbols = useMemo(() => Array.from(new Set(working.map((order) => order.symbol))), [working]);
  const quotes = useQuotes(symbols);

  const views = useMemo(() => {
    const newestFirst = working.slice().reverse();
    const closed = showClosed
      ? history.filter((order) => order.status === 'cancelled' || order.status === 'rejected').slice(0, RECENT_CLOSED_ORDERS)
      : [];
    return [...newestFirst, ...closed].map((order) => toView(order, quotes[order.symbol]));
  }, [working, history, showClosed, quotes]);

  if (views.length === 0) {
    return (
      <EmptyState
        size="sm"
        icon="list"
        title="No working orders"
        description={
          showClosed
            ? 'Nothing was cancelled or rejected recently either.'
            : 'Limit and stop orders, and orders placed while a session is closed, wait here until they fill.'
        }
      />
    );
  }

  const cancel = (order: Order): void => {
    const result = useTradingStore.getState().cancelOrder(order.id);
    if (!result.ok) onNotice({ tone: 'warn', text: result.error });
  };

  const describe = (order: Order): string => `${ORDER_TYPE_LABELS[order.type].toLowerCase()} ${order.side} order for ${order.symbol}`;

  if (density === 'cards') {
    return (
      <ul className="k-tcards" aria-label="Orders">
        {views.map((view) => (
          <li key={view.order.id} className="k-tcard">
            <div className="k-tcard__head">
              <SymbolButton symbol={view.order.symbol} />
              <span className="k-tcard__lead">
                <DirectionText up={view.order.side === 'buy'}>{sideWord(view.order.side)}</DirectionText>{' '}
                {ORDER_TYPE_LABELS[view.order.type].toLowerCase()} <span className="num">{view.qty}</span>
              </span>
              <StatusBadge view={view} />
            </div>
            <dl className="k-tcard__facts">
              <Fact label="Placed">
                <TimeText time={view.order.createdAt} />
              </Fact>
              <Fact label={view.order.type === 'stop' ? 'Stop price' : 'Limit price'}>
                {view.level === null ? 'At market' : formatPrice(view.level, view.pricePrecision)}
              </Fact>
              {view.working ? <Fact label="Price now">{formatPrice(view.current, view.pricePrecision)}</Fact> : null}
            </dl>
            {view.order.rejectReason ? <p className="k-tcard__reason">{view.order.rejectReason}</p> : null}
            {view.working ? (
              <div className="k-tcard__actions">
                <Button size="sm" aria-label={`Cancel ${describe(view.order)}`} onClick={() => cancel(view.order)}>
                  Cancel order
                </Button>
              </div>
            ) : null}
          </li>
        ))}
      </ul>
    );
  }

  const full = density === 'full';
  const columns = full ? 9 : 8;
  return (
    <table className={cx('k-ttable', !full && 'k-ttable--compact')}>
      <caption className="k-visually-hidden">
        {showClosed ? 'Working orders, then recently cancelled and rejected orders' : 'Working orders, newest first'}
      </caption>
      <thead>
        <tr>
          <th scope="col">Placed</th>
          <th scope="col">Symbol</th>
          <th scope="col">Side</th>
          <th scope="col">Type</th>
          <th scope="col" className="k-ttable__num">
            Quantity
          </th>
          <th scope="col" className="k-ttable__num">
            Price
          </th>
          {full ? (
            <th scope="col" className="k-ttable__num">
              Quote now
            </th>
          ) : null}
          <th scope="col">Status</th>
          <th scope="col" className="k-ttable__actions">
            <VisuallyHidden>Actions</VisuallyHidden>
          </th>
        </tr>
      </thead>
      {views.map((view) => (
        // One body per order keeps an order and its rejection reason together.
        <tbody key={view.order.id} className={view.working ? undefined : 'k-ttable__group--closed'}>
          <tr>
            <td>
              <TimeText time={view.order.createdAt} />
            </td>
            <th scope="row">
              <SymbolButton symbol={view.order.symbol} />
            </th>
            <td>
              <DirectionText up={view.order.side === 'buy'}>{sideWord(view.order.side)}</DirectionText>
            </td>
            <td>{ORDER_TYPE_LABELS[view.order.type]}</td>
            <td className="k-ttable__num num">{view.qty}</td>
            <td className="k-ttable__num num">{view.level === null ? <span className="k-ttable__muted">Market</span> : formatPrice(view.level, view.pricePrecision)}</td>
            {full ? (
              <td className="k-ttable__num num">
                {view.current === null ? (
                  formatPrice(null)
                ) : (
                  <>
                    <VisuallyHidden>Price now </VisuallyHidden>
                    {formatPrice(view.current, view.pricePrecision)}
                  </>
                )}
              </td>
            ) : null}
            <td>
              <StatusBadge view={view} />
            </td>
            <td className="k-ttable__actions">
              {!view.working ? null : full ? (
                <Button size="sm" aria-label={`Cancel ${describe(view.order)}`} onClick={() => cancel(view.order)}>
                  Cancel
                </Button>
              ) : (
                <IconButton size="sm" variant="secondary" icon="close" label={`Cancel ${describe(view.order)}`} onClick={() => cancel(view.order)} />
              )}
            </td>
          </tr>
          {view.order.rejectReason ? (
            <tr className="k-ttable__detail">
              <td colSpan={columns}>{view.order.rejectReason}</td>
            </tr>
          ) : null}
        </tbody>
      ))}
    </table>
  );
}

/** Props for {@link OrdersToolbar}. */
export interface OrdersToolbarProps {
  showClosed: boolean;
  onShowClosedChange: (show: boolean) => void;
  /** Number of working orders; "Cancel all" is disabled at 0. */
  workingCount: number;
  onCancelAll: () => void;
}

/** Controls of the orders list: include closed orders, and cancel everything that is working. */
export function OrdersToolbar({ showClosed, onShowClosedChange, workingCount, onCancelAll }: OrdersToolbarProps) {
  return (
    <div className="k-ttools" role="group" aria-label="Order list options">
      <Checkbox checked={showClosed} onCheckedChange={onShowClosedChange} label="Show cancelled and rejected" />
      <Button size="sm" disabled={workingCount === 0} onClick={onCancelAll}>
        Cancel all
      </Button>
    </div>
  );
}
