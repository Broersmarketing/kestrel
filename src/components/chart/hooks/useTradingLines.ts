import { useEffect, useMemo } from 'react';
import { useStore } from 'zustand';
import type { PriceLine } from '../../../chart';
import { getSymbol } from '../../../data';
import { formatPrice, formatQty } from '../../../lib/format';
import { ALERT_CONDITION_LABELS, ORDER_TYPE_LABELS, selectWorkingOrders, useAlertsStore, useChartPrefsStore, useChartStore, useTradingStore } from '../../../store';
import type { ChartViewStore } from '../viewStore';

/** Colour of price alert lines: the selection accent, which neither direction colour uses. */
function alertColor(theme: { selection: string }): string {
  return theme.selection;
}

/**
 * Shows the paper-trading state of the charted symbol on the price pane: the open position as a
 * solid line ("Long 10 @ 231.40") and each working limit or stop order as a dashed one
 * ("Buy limit 5"), coloured by side with the theme's up / down colours. Active price alerts on the
 * symbol are dotted lines ("Alert: crossing 231.40"). The chart settings can hide either group.
 */
export function useTradingLines(store: ChartViewStore): void {
  const chart = useStore(store, (state) => state.chart);
  const theme = useStore(store, (state) => state.theme);
  const symbol = useChartStore((state) => state.symbol);
  const position = useTradingStore((state) => state.positions[symbol]);
  const working = useTradingStore(selectWorkingOrders);
  const alerts = useAlertsStore((state) => state.alerts);
  const showTrading = useChartPrefsStore((state) => state.showTradingLines);
  const showAlerts = useChartPrefsStore((state) => state.showAlertLines);

  const lines = useMemo<PriceLine[]>(() => {
    if (!theme) return [];
    const info = getSymbol(symbol);
    const pricePrecision = info?.pricePrecision ?? 2;
    const qtyPrecision = info?.qtyPrecision ?? 0;
    const out: PriceLine[] = [];
    if (showAlerts) {
      for (const alert of alerts) {
        if (alert.symbol !== symbol || alert.status !== 'active') continue;
        out.push({
          id: `alert:${alert.id}`,
          price: alert.price,
          color: alertColor(theme),
          label: `Alert: ${ALERT_CONDITION_LABELS[alert.condition].toLowerCase()}`,
          lineStyle: 'dotted',
        });
      }
    }
    if (!showTrading) return out;
    if (position && position.qty !== 0) {
      const long = position.qty > 0;
      out.push({
        id: `position:${symbol}`,
        price: position.avgPrice,
        color: long ? theme.up : theme.down,
        label: `${long ? 'Long' : 'Short'} ${formatQty(Math.abs(position.qty), qtyPrecision)} @ ${formatPrice(position.avgPrice, pricePrecision)}`,
        lineStyle: 'solid',
      });
    }
    for (const order of working) {
      if (order.symbol !== symbol) continue;
      const price = order.type === 'limit' ? order.limitPrice : order.type === 'stop' ? order.stopPrice : undefined;
      if (price === undefined || !Number.isFinite(price)) continue; // a queued market order has no price level
      const buy = order.side === 'buy';
      out.push({
        id: `order:${order.id}`,
        price,
        color: buy ? theme.up : theme.down,
        label: `${buy ? 'Buy' : 'Sell'} ${ORDER_TYPE_LABELS[order.type].toLowerCase()} ${formatQty(order.qty, qtyPrecision)}`,
        lineStyle: 'dashed',
      });
    }
    return out;
  }, [theme, symbol, position, working, alerts, showTrading, showAlerts]);

  useEffect(() => {
    chart?.setPriceLines(lines);
  }, [chart, lines]);
}
