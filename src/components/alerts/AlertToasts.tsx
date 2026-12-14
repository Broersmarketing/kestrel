import { useEffect } from 'react';
import { getSymbol } from '../../data';
import { formatPrice } from '../../lib/format';
import { describeAlert, onAlertTriggered, useChartStore, useUiStore } from '../../store';
import { toast } from '../../ui';
import { showDesktopNotification } from './notify';

/**
 * Announces fired price alerts: a toast that stays until dismissed (with a button that charts the
 * symbol), plus a desktop notification for alerts that asked for one. Renders nothing.
 */
export function AlertToasts() {
  useEffect(
    () =>
      onAlertTriggered((alert, price) => {
        const precision = getSymbol(alert.symbol)?.pricePrecision ?? 2;
        const title = `Alert: ${describeAlert(alert, formatPrice(alert.price, precision))}`;
        const description = alert.message || `Last price ${formatPrice(price, precision)}.`;
        const charted = useChartStore.getState().symbol === alert.symbol;
        toast({
          id: `alert-${alert.id}`,
          tone: 'warn',
          title,
          description,
          duration: 0,
          action: charted
            ? { label: 'Alerts', onClick: () => useUiStore.getState().openDialog('alerts') }
            : { label: `Chart ${alert.symbol}`, onClick: () => useChartStore.getState().setSymbol(alert.symbol) },
        });
        if (alert.notify) showDesktopNotification(title, description, alert.id);
      }),
    [],
  );
  return null;
}
