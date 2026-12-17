import { useEffect } from 'react';
import { getSymbol } from '../../data';
import { formatMoneySigned, formatPrice, formatQty } from '../../lib/format';
import { ORDER_TYPE_LABELS, onFill, onOrderEvent } from '../../store';
import type { Fill, Order } from '../../store';
import { toast } from '../../ui';
import type { ToastOptions } from '../../ui';

function quantity(symbol: string, qty: number): string {
  return formatQty(qty, getSymbol(symbol)?.qtyPrecision ?? 0);
}

function price(symbol: string, value: number): string {
  return formatPrice(value, getSymbol(symbol)?.pricePrecision ?? 2);
}

/** "Buy 2 ETHUSDT, limit 3,900.00" / "Sell 0.5 BTCUSDT at market". */
function describeOrder(order: Order): string {
  const base = `${order.side === 'buy' ? 'Buy' : 'Sell'} ${quantity(order.symbol, order.qty)} ${order.symbol}`;
  if (order.type === 'limit' && order.limitPrice !== undefined) return `${base}, ${ORDER_TYPE_LABELS.limit.toLowerCase()} ${price(order.symbol, order.limitPrice)}`;
  if (order.type === 'stop' && order.stopPrice !== undefined) return `${base}, ${ORDER_TYPE_LABELS.stop.toLowerCase()} ${price(order.symbol, order.stopPrice)}`;
  return `${base} at market`;
}

/** The toast for an execution, e.g. "Bought 2 ETHUSDT at 3,900.00 – paper fill". */
export function fillToast(fill: Fill): ToastOptions {
  const verb = fill.side === 'buy' ? 'Bought' : 'Sold';
  const options: ToastOptions = {
    title: `${verb} ${quantity(fill.symbol, fill.qty)} ${fill.symbol} at ${price(fill.symbol, fill.price)} – paper fill`,
    tone: 'success',
  };
  if (Math.abs(fill.realizedPnl) >= 0.005) options.description = `Realised paper P&L ${formatMoneySigned(fill.realizedPnl)}`;
  return options;
}

/** The toast for an order that was refused, in the danger tone with the engine's reason. */
export function rejectionToast(order: Order): ToastOptions {
  return {
    title: `Order rejected: ${describeOrder(order)}`,
    description: order.rejectReason ?? 'The paper order could not be accepted.',
    tone: 'danger',
  };
}

/** The toast for an order that was accepted and is waiting. */
export function placedToast(order: Order): ToastOptions {
  return {
    title: `Order placed: ${describeOrder(order)}`,
    description: order.type === 'market' ? 'Waiting for the market to open.' : 'Working until the price reaches it.',
  };
}

/** The toast for one or several cancelled orders. */
export function cancelledToast(orders: readonly Order[]): ToastOptions {
  if (orders.length === 1) return { title: `Order cancelled: ${describeOrder(orders[0])}` };
  return { title: `${orders.length} orders cancelled`, description: 'Nothing was filled for them.' };
}

/**
 * Turns paper-trading events into toasts for as long as it is mounted: every paper fill,
 * rejected orders (danger tone, with the reason), orders placed and waiting, and cancellations
 * (a batch cancelled together is reported once). Renders nothing.
 */
export function TradeToasts() {
  useEffect(() => {
    let cancelled: Order[] = [];
    let flushing = false;
    let active = true;

    const stopFills = onFill((fill) => toast(fillToast(fill)));
    const stopOrders = onOrderEvent((event) => {
      if (event.kind === 'rejected') toast(rejectionToast(event.order));
      else if (event.kind === 'placed') toast(placedToast(event.order));
      else {
        // "Cancel all" emits one event per order in the same turn: report them together.
        cancelled.push(event.order);
        if (flushing) return;
        flushing = true;
        queueMicrotask(() => {
          flushing = false;
          const batch = cancelled;
          cancelled = [];
          if (active && batch.length > 0) toast(cancelledToast(batch));
        });
      }
    });
    return () => {
      active = false;
      stopFills();
      stopOrders();
    };
  }, []);
  return null;
}
