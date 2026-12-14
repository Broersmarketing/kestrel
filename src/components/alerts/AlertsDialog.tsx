import { useEffect, useState } from 'react';
import type { FormEvent } from 'react';
import { getSymbol } from '../../data';
import { formatDateTime, formatPrice } from '../../lib/format';
import {
  ALERT_CONDITIONS,
  ALERT_CONDITION_LABELS,
  MAX_ALERT_MESSAGE,
  getLatestQuote,
  useAlertsStore,
  useChartStore,
  useQuote,
  useUiStore,
} from '../../store';
import type { AlertCondition, PriceAlert } from '../../store';
import { Badge, Button, Dialog, EmptyState, IconButton, NumberField, Select, Switch, TextField } from '../../ui';
import { dataFreshnessPhrase } from '../chart/lib/labels';
import { canNotify, requestNotifyPermission } from './notify';
import './alerts.css';
import { SourceLogo } from '../common/SourceLogo';

const CONDITION_OPTIONS = ALERT_CONDITIONS.map((condition) => ({ value: condition, label: ALERT_CONDITION_LABELS[condition] }));

interface AlertRowProps {
  alert: PriceAlert;
}

/** One alert in the list: what it watches, its state, and remove / re-arm. */
function AlertRow({ alert }: AlertRowProps) {
  const precision = getSymbol(alert.symbol)?.pricePrecision ?? 2;
  const triggered = alert.status === 'triggered';
  const chartIt = (): void => {
    useChartStore.getState().setSymbol(alert.symbol);
    useUiStore.getState().closeDialog('alerts');
  };
  return (
    <li className="k-alert-row" data-status={alert.status}>
      <div className="k-alert-row__main">
        <button type="button" className="k-alert-row__symbol" onClick={chartIt} title={`Chart ${alert.symbol}`}>
          {alert.symbol}
          <SourceLogo symbol={alert.symbol} />
        </button>
        <span className="k-alert-row__rule">
          {ALERT_CONDITION_LABELS[alert.condition]} <span className="num">{formatPrice(alert.price, precision)}</span>
        </span>
        {triggered ? <Badge tone="warn">Triggered</Badge> : <Badge>Active</Badge>}
      </div>
      <div className="k-alert-row__meta">
        {alert.message ? <span className="k-alert-row__message">{alert.message}</span> : null}
        {triggered && alert.triggeredAt !== null ? (
          <span>
            Fired at <span className="num">{formatPrice(alert.triggeredPrice, precision)}</span>, {formatDateTime(alert.triggeredAt)}
          </span>
        ) : (
          <span>Created {formatDateTime(alert.createdAt)}</span>
        )}
      </div>
      <div className="k-alert-row__actions">
        {triggered ? (
          <Button size="sm" variant="ghost" leadingIcon="refresh" onClick={() => useAlertsStore.getState().rearmAlert(alert.id, getLatestQuote(alert.symbol)?.price ?? null)}>
            Re-arm
          </Button>
        ) : null}
        <IconButton size="sm" icon="trash" label={`Remove alert on ${alert.symbol}`} onClick={() => useAlertsStore.getState().removeAlert(alert.id)} />
      </div>
    </li>
  );
}

/**
 * Price alerts: a form that sets an alert on the charted symbol (condition, price, an optional
 * message and an optional desktop notification), and the list of every alert, active ones first.
 * Alerts are checked against the same quotes the app shows (see `startAlertMonitoring`).
 */
export function AlertsDialog() {
  const open = useUiStore((state) => state.alertsOpen);
  const closeDialog = useUiStore((state) => state.closeDialog);
  const symbol = useChartStore((state) => state.symbol);
  const alerts = useAlertsStore((state) => state.alerts);
  const quote = useQuote(open ? symbol : null);
  const precision = getSymbol(symbol)?.pricePrecision ?? 2;
  const minTick = getSymbol(symbol)?.minTick ?? 0.01;

  const [condition, setCondition] = useState<AlertCondition>('crossing');
  const [price, setPrice] = useState<number | null>(null);
  const [message, setMessage] = useState('');
  const [notify, setNotify] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [status, setStatus] = useState('');

  // Each opening (and each symbol) starts from the latest price.
  useEffect(() => {
    if (!open) return;
    setPrice(getLatestQuote(symbol)?.price ?? null);
    setMessage('');
    setError(null);
    setStatus('');
  }, [open, symbol]);

  const close = (): void => closeDialog('alerts');

  const create = (event?: FormEvent): void => {
    event?.preventDefault();
    if (price === null || !(price > 0)) {
      setError('Enter a price above zero.');
      return;
    }
    const result = useAlertsStore.getState().addAlert({ symbol, condition, price, message, notify, basePrice: getLatestQuote(symbol)?.price ?? null });
    if (!result.ok) {
      setError(result.error);
      return;
    }
    setError(null);
    setMessage('');
    setStatus(`Alert set: ${symbol} ${ALERT_CONDITION_LABELS[condition].toLowerCase()} ${formatPrice(price, precision)}.`);
  };

  const onNotifyChange = (checked: boolean): void => {
    setNotify(checked);
    if (checked && !canNotify()) void requestNotifyPermission();
  };

  const sorted = [...alerts].sort((a, b) => (a.status === b.status ? b.createdAt - a.createdAt : a.status === 'active' ? -1 : 1));
  const triggeredCount = alerts.filter((alert) => alert.status === 'triggered').length;

  return (
    <Dialog
      open={open}
      onClose={close}
      title="Price alerts"
      description={`Alerts watch the same prices the chart shows; ${symbol} uses ${dataFreshnessPhrase(symbol)}. They are checked while Kestrel is open.`}
      className="k-alerts-dialog"
    >
      <form className="k-alerts__form" onSubmit={create} aria-label={`New alert on ${symbol}`}>
        <h3 className="k-alerts__heading">
          New alert on {symbol}
          {quote ? (
            <span className="k-alerts__last">
              Last <span className="num">{formatPrice(quote.price, precision)}</span>
            </span>
          ) : null}
        </h3>
        <div className="k-alerts__fields">
          <Select label="Condition" options={CONDITION_OPTIONS} value={condition} onValueChange={(value) => setCondition(value as AlertCondition)} />
          <NumberField
            label="Price"
            value={price}
            onChange={(value) => {
              setPrice(value);
              setError(null);
            }}
            min={0}
            step={minTick}
            precision={precision}
            selectOnFocus
            error={error ?? undefined}
          />
        </div>
        <TextField label="Message (optional)" value={message} onValueChange={setMessage} maxLength={MAX_ALERT_MESSAGE} placeholder="Shown when the alert fires" fullWidth />
        <div className="k-alerts__submit">
          <Switch label="Desktop notification" checked={notify} onCheckedChange={onNotifyChange} />
          <Button type="submit" variant="primary" leadingIcon="bell">
            Create alert
          </Button>
        </div>
        <p className="k-alerts__status" role="status">
          {status}
        </p>
      </form>

      <div className="k-alerts__list-head">
        <h3 className="k-alerts__heading">All alerts</h3>
        {triggeredCount > 0 ? (
          <Button size="sm" variant="ghost" onClick={() => useAlertsStore.getState().clearTriggered()}>
            Clear triggered
          </Button>
        ) : null}
      </div>
      {sorted.length === 0 ? (
        <EmptyState size="sm" icon="bell" title="No alerts yet" description="Alerts you create show up here, and as dotted lines on their chart." />
      ) : (
        <ul className="k-alerts__list" aria-label="Alerts">
          {sorted.map((alert) => (
            <AlertRow key={alert.id} alert={alert} />
          ))}
        </ul>
      )}
    </Dialog>
  );
}
