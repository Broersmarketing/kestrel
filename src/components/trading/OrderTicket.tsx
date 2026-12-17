import { useEffect, useId, useMemo, useRef, useState } from 'react';
import type { FormEvent, ReactNode, RefObject } from 'react';
import { useShallow } from 'zustand/react/shallow';
import { getSymbol, nextSessionChange } from '../../data';
import { formatDateTime, formatMoney, formatPrice, formatQty } from '../../lib/format';
import {
  ORDER_TYPES,
  ORDER_TYPE_LABELS,
  accountSummary,
  getLatestQuote,
  previewOrder,
  useChartStore,
  useQuote,
  useQuotes,
  useTradingStore,
  useUiStore,
} from '../../store';
import type { Fill, OrderDraft, OrderField, OrderSide, OrderType, PlaceOrderOutcome, TradingState } from '../../store';
import type { Quote, SymbolInfo } from '../../types';
import { Badge, Button, EmptyState, Icon, NumberField, SegmentedControl, cx, focusAndReveal, mergeRefs } from '../../ui';
import type { IconName, SegmentOption } from '../../ui';
import { useDataSource } from '../common/useDataSource';
import {
  ASSET_CLASS_TAGS,
  QUICK_SIZE_FRACTIONS,
  immediateFillPrice,
  orderTypeHelp,
  positionLabel,
  projectOrder,
  quantityStep,
  quantityUnit,
  sizeForBuyingPower,
  submitLabel,
  suggestedPrice,
  tickAdjusted,
  tradableAlternative,
} from './ticketModel';
import { useTicketStore } from './ticketStore';
import './OrderTicket.css';

/** Props for {@link OrderTicket}. */
export interface OrderTicketProps {
  /** Hide the visible "Order ticket" heading (it still names the form), e.g. inside a titled drawer. */
  hideHeading?: boolean;
  /** Receives the quantity input, so a container can send focus to it. */
  quantityRef?: RefObject<HTMLInputElement | null>;
  className?: string;
}

const SIDE_OPTIONS: readonly SegmentOption<OrderSide>[] = [
  { value: 'buy', label: 'Buy', icon: 'arrow-up', tone: 'up' },
  { value: 'sell', label: 'Sell', icon: 'arrow-down', tone: 'down' },
];

const TYPE_OPTIONS: readonly SegmentOption<OrderType>[] = ORDER_TYPES.map((type) => ({
  value: type,
  label: ORDER_TYPE_LABELS[type],
}));

const NO_FILLS: Fill[] = [];
const EM_DASH = '—';

/**
 * The paper-trading order ticket for the charted symbol: side, order type, quantity with quick
 * sizes, limit / stop price, a live estimate and inline validation. Every check and every figure
 * comes from the paper-trading engine, evaluated against the same quotes the ticket
 * shows. View-only instruments (indices, and listings abroad in other currencies) get an
 * explanation and a tradable alternative instead of the form.
 *
 * It also consumes `orderTicketPrefill` from the interface store: the values are applied, the
 * request is cleared and focus moves to the quantity field.
 */
export function OrderTicket({ hideHeading = false, quantityRef, className }: OrderTicketProps) {
  const symbolId = useChartStore((state) => state.symbol);
  const info = useMemo(() => getSymbol(symbolId), [symbolId]);
  const prefill = useUiStore((state) => state.orderTicketPrefill);
  const headingId = useId();
  const qtyRef = useRef<HTMLInputElement | null>(null);
  const qtyRefs = useMemo(() => mergeRefs(qtyRef, quantityRef), [quantityRef]);
  const focusPending = useRef(false);

  useEffect(() => {
    if (!prefill) return;
    const chart = useChartStore.getState();
    if (prefill.symbol && prefill.symbol !== chart.symbol) chart.setSymbol(prefill.symbol);
    useTicketStore.getState().applyPrefill(prefill);
    useUiStore.getState().clearOrderTicketPrefill();
    focusPending.current = true;
  }, [prefill]);

  // A prefill may change the charted symbol, which replaces the form (or creates it, coming from
  // a view-only symbol). The focus request is therefore honoured on the first render that shows
  // the symbol the store has settled on and has a quantity field.
  useEffect(() => {
    if (!focusPending.current || !qtyRef.current) return;
    if (useChartStore.getState().symbol !== symbolId) return;
    focusPending.current = false;
    focusAndReveal(qtyRef.current);
  });

  return (
    <div className={cx('k-ticket', className)}>
      <h3 id={headingId} className={cx('k-ticket__heading', hideHeading && 'k-visually-hidden')}>
        Order ticket
      </h3>
      {!info ? (
        <EmptyState size="sm" icon="search" title="No symbol to trade" description="Choose a symbol on the chart to open a paper order for it." />
      ) : !info.tradable ? (
        <>
          <TicketInstrument info={info} />
          <ViewOnlyNotice info={info} />
        </>
      ) : (
        <TicketForm key={info.symbol} info={info} headingId={headingId} qtyRef={qtyRefs} qtyInput={qtyRef} />
      )}
    </div>
  );
}

/* ---------- Instrument header ---------- */

/** 'Closes 22:00' when the session changes today, 'Opens Dec 14, 15:30' otherwise (local time). */
function sessionNote(info: SymbolInfo, open: boolean): string {
  const change = nextSessionChange(info.session);
  if (!change) return open ? 'Trades around the clock' : '';
  const when = formatDateTime(change.at);
  const [day, time] = when.split(', ');
  const today = formatDateTime(Date.now()).split(', ')[0];
  return `${change.opens ? 'Opens' : 'Closes'} ${time && day === today ? time : when}`;
}

function TicketInstrument({ info }: { info: SymbolInfo }) {
  const quote = useQuote(info.symbol);
  const sourceLabel = useDataSource(info.symbol).label;
  const open = quote?.marketOpen ?? false;
  // Recomputed when the session flips; between flips the next change does not move.
  const note = useMemo(() => sessionNote(info, open), [info, open]);
  return (
    <div className="k-ticket__instrument">
      <div className="k-ticket__identity">
        <div className="k-ticket__name-row">
          <span className="k-ticket__ticker">{info.symbol}</span>
          <Badge>{ASSET_CLASS_TAGS[info.assetClass]}</Badge>
        </div>
        <span className="k-ticket__name">{info.name}</span>
      </div>
      <div className="k-ticket__market">
        <dl className="k-ticket__quote">
          <div className="k-ticket__quote-side">
            <dt>Last price</dt>
            <dd className="num">{formatPrice(quote?.price, info.pricePrecision)}</dd>
          </div>
        </dl>
        <span className="k-ticket__source">{sourceLabel}</span>
      </div>
      <p className="k-ticket__session">
        {quote ? (
          <Badge tone={open ? 'info' : 'warn'} dot>
            {open ? 'Session open' : 'Session closed'}
          </Badge>
        ) : null}
        {note ? <span className="k-ticket__session-note">{note}</span> : null}
      </p>
    </div>
  );
}

/* ---------- View-only instruments ---------- */

function ViewOnlyNotice({ info }: { info: SymbolInfo }) {
  const alternative = useMemo(() => tradableAlternative(info), [info]);
  const reason =
    info.assetClass === 'index'
      ? 'Indices can be charted but not paper-traded.'
      : info.currency !== 'USD'
        ? `${info.symbol} is priced in ${info.currency}, and the paper account counts every price as US dollars, so it can be charted but not paper-traded.`
        : `${info.symbol} can be charted but not paper-traded.`;
  const suggestion = !alternative
    ? ''
    : alternative.related
      ? info.assetClass === 'index'
        ? ` ${alternative.symbol.symbol} (${alternative.symbol.name}) is a tradable fund that follows the same market.`
        : ` ${alternative.symbol.symbol} is the same company listed in US dollars on ${alternative.symbol.exchange}, and can be paper-traded.`
      : ` To practise, try ${alternative.symbol.symbol} (${alternative.symbol.name}), a tradable fund.`;
  return (
    <EmptyState
      size="sm"
      title={`${info.symbol} is view-only`}
      description={reason + suggestion}
      action={
        alternative
          ? {
              label: `Chart ${alternative.symbol.symbol}`,
              icon: 'chart',
              onClick: () => {
                useChartStore.getState().setSymbol(alternative.symbol.symbol);
              },
            }
          : undefined
      }
    />
  );
}

/* ---------- The form ---------- */

interface TicketStatus {
  tone: 'success' | 'error';
  text: string;
  /** Changes with every message so a repeated text is announced again. */
  id: number;
}

interface TicketFormProps {
  info: SymbolInfo;
  headingId: string;
  qtyRef: (node: HTMLInputElement | null) => void;
  qtyInput: RefObject<HTMLInputElement | null>;
}

function confirmation(outcome: Extract<PlaceOrderOutcome, { ok: true }>, info: SymbolInfo, sessionOpen: boolean): string {
  const { order, fills, adjustments } = outcome;
  const qty = formatQty(order.qty, info.qtyPrecision);
  const price = (value: number | undefined): string => formatPrice(value, info.pricePrecision);
  const rounded = adjustments
    .map((adjustment) => ` The ${adjustment.field === 'limitPrice' ? 'limit' : 'stop'} price was rounded to ${price(adjustment.to)}.`)
    .join('');
  const fill = fills[0];
  if (fill) {
    return `Paper order filled: ${order.side === 'buy' ? 'bought' : 'sold'} ${qty} ${order.symbol} at ${price(fill.price)}.${rounded}`;
  }
  const side = order.side === 'buy' ? 'buy' : 'sell';
  if (order.type === 'market') {
    return `Paper market ${side} for ${qty} ${order.symbol} is waiting. It will fill when the market opens.`;
  }
  const level = order.type === 'limit' ? order.limitPrice : order.stopPrice;
  const waits = sessionOpen ? '' : ' It will be evaluated when the market opens.';
  return `Paper ${order.type} ${side} for ${qty} ${order.symbol} at ${price(level)} is working.${waits}${rounded}`;
}

function TicketForm({ info, headingId, qtyRef, qtyInput }: TicketFormProps) {
  const { side, type, qty, limitPrice, stopPrice } = useTicketStore(
    useShallow((state) => ({
      side: state.side,
      type: state.type,
      qty: state.qty,
      limitPrice: state.limitPrice,
      stopPrice: state.stopPrice,
    })),
  );
  const account = useTradingStore((state) => state.account);
  const positions = useTradingStore((state) => state.positions);
  const orders = useTradingStore((state) => state.orders);
  const quoteSymbols = useMemo(() => [info.symbol, ...Object.keys(positions)], [info.symbol, positions]);
  const quotes = useQuotes(quoteSymbols);
  const quote: Quote | null = quotes[info.symbol] ?? null;

  const [attempted, setAttempted] = useState(false);
  const [status, setStatus] = useState<TicketStatus | null>(null);
  const limitRef = useRef<HTMLInputElement | null>(null);
  const stopRef = useRef<HTMLInputElement | null>(null);
  const sizesId = useId();

  // Suggest a price for the chosen order type from the current quote. A field the user has
  // edited is left alone; an untouched one follows the symbol, the side and the type.
  useEffect(() => {
    if (type === 'market') return;
    const latest = getLatestQuote(info.symbol);
    if (!latest) return;
    const price = suggestedPrice(type, side, latest, info);
    if (price !== null) useTicketStore.getState().suggestPrice(type === 'limit' ? 'limitPrice' : 'stopPrice', price);
  }, [info, type, side]);

  const tradingState = useMemo<TradingState>(
    () => ({ account, positions, orders, fills: NO_FILLS, seq: 0 }),
    [account, positions, orders],
  );
  const draft = useMemo<OrderDraft>(() => {
    const next: OrderDraft = { symbol: info.symbol, side, type, qty: qty ?? Number.NaN };
    if (type === 'limit' && limitPrice !== null) next.limitPrice = limitPrice;
    if (type === 'stop' && stopPrice !== null) next.stopPrice = stopPrice;
    return next;
  }, [info.symbol, side, type, qty, limitPrice, stopPrice]);

  const preview = useMemo(() => previewOrder(tradingState, draft, { symbol: info, quotes }), [tradingState, draft, info, quotes]);
  const projection = useMemo(
    () => (preview.ok ? projectOrder(tradingState, preview.draft, preview.estimatedPrice, quotes) : null),
    [preview, tradingState, quotes],
  );

  // Quick sizes: what a share of buying power pays for at the price this order would be checked at.
  const sizing = useMemo(() => {
    const smallest = Number(`1e-${Math.max(0, info.qtyPrecision)}`);
    const context = { symbol: info, quotes };
    let probe = previewOrder(tradingState, { ...draft, qty: smallest }, context);
    if (!probe.ok) probe = previewOrder(tradingState, { symbol: info.symbol, side, type: 'market', qty: smallest }, context);
    const buyingPower = accountSummary(tradingState, quotes).buyingPower;
    return { price: probe.ok ? probe.estimatedPrice : null, buyingPower };
  }, [tradingState, draft, info, quotes, side]);

  const position = Object.hasOwn(positions, info.symbol) ? positions[info.symbol] : undefined;
  const closesPosition = position !== undefined && (position.qty > 0 ? side === 'sell' : side === 'buy');
  const unit = quantityUnit(info.assetClass, qty ?? 2);

  const activePrice = type === 'limit' ? limitPrice : type === 'stop' ? stopPrice : null;
  const priceField = type === 'limit' ? 'limitPrice' : 'stopPrice';
  const rounding = type === 'market' ? null : tickAdjusted(activePrice, info);

  const error = preview.ok ? null : preview;
  const fieldError = (field: OrderField, value: number | null): string | undefined =>
    error && error.field === field && (attempted || value !== null) ? error.message : undefined;
  const qtyError = fieldError('qty', qty);
  const priceError = type === 'market' ? undefined : fieldError(priceField, activePrice);
  const formError = error && error.field !== 'qty' && error.field !== 'limitPrice' && error.field !== 'stopPrice' ? error.message : null;

  const sessionOpen = quote?.marketOpen ?? false;
  const immediate =
    quote && preview.ok && type !== 'market'
      ? immediateFillPrice({ side, type, limitPrice: preview.draft.limitPrice, stopPrice: preview.draft.stopPrice }, quote)
      : null;

  const announce = (tone: TicketStatus['tone'], text: string): void => {
    setStatus((previous) => ({ tone, text, id: (previous?.id ?? 0) + 1 }));
  };

  const focusField = (field: OrderField): void => {
    const target = field === 'qty' ? qtyInput.current : field === 'limitPrice' ? limitRef.current : field === 'stopPrice' ? stopRef.current : null;
    if (target) focusAndReveal(target);
  };

  const handleSubmit = (event: FormEvent<HTMLFormElement>): void => {
    event.preventDefault();
    if (!preview.ok) {
      setAttempted(true);
      focusField(preview.field);
      announce('error', `Order not placed. ${preview.message}`);
      return;
    }
    const outcome = useTradingStore.getState().placeOrder(draft);
    if (!outcome.ok) {
      setAttempted(true);
      focusField(outcome.field);
      announce('error', `Order not placed. ${outcome.message}`);
      return;
    }
    setAttempted(false);
    announce('success', confirmation(outcome, info, sessionOpen));
  };

  const setQuantity = (value: number): void => {
    useTicketStore.getState().setQty(value);
    if (qtyInput.current) focusAndReveal(qtyInput.current);
  };

  const estimateRows: { label: string; value: string; numeric: boolean }[] = [
    { label: 'Estimated fill price', value: preview.ok ? formatPrice(preview.estimatedPrice, info.pricePrecision) : EM_DASH, numeric: true },
    { label: 'Order value', value: preview.ok ? formatMoney(preview.estimatedValue) : EM_DASH, numeric: true },
    { label: 'Buying power after', value: projection ? formatMoney(projection.buyingPowerAfter) : EM_DASH, numeric: true },
    { label: 'Resulting position', value: projection ? positionLabel(projection.resultingQty, info) : EM_DASH, numeric: false },
  ];

  return (
    <form className="k-ticket__form" aria-labelledby={headingId} noValidate onSubmit={handleSubmit}>
      <div className="k-ticket__column">
        <TicketInstrument info={info} />
        <SegmentedControl<OrderSide>
          aria-label="Side"
          options={SIDE_OPTIONS}
          value={side}
          onChange={(next) => useTicketStore.getState().setSide(next)}
          fullWidth
        />

        <div className="k-ticket__group">
          <SegmentedControl<OrderType>
            aria-label="Order type"
            options={TYPE_OPTIONS}
            value={type}
            onChange={(next) => useTicketStore.getState().setType(next)}
            fullWidth
          />
          <p className="k-ticket__help">
            {orderTypeHelp(type, side)}
          </p>
        </div>
      </div>

      <div className="k-ticket__column">
        <div className="k-ticket__group">
          <NumberField
            ref={qtyRef}
            label="Quantity"
            name="quantity"
            value={qty}
            onChange={(value) => useTicketStore.getState().setQty(value)}
            min={0}
            step={quantityStep(info, quote?.prevClose)}
            unit={unit}
            grouping
            required
            selectOnFocus
            placeholder="0"
            error={qtyError}
            incrementLabel="Increase quantity"
            decrementLabel="Decrease quantity"
          />
          <div className="k-ticket__sizes" role="group" aria-labelledby={sizesId}>
            <span id={sizesId} className="k-ticket__sizes-label">
              Buying power
            </span>
            <div className="k-ticket__chips">
              {QUICK_SIZE_FRACTIONS.map((fraction) => {
                const size = sizing.price === null ? 0 : sizeForBuyingPower(sizing.buyingPower, sizing.price, fraction, info.qtyPrecision);
                const percent = `${Math.round(fraction * 100)}%`;
                return (
                  <Button
                    key={fraction}
                    size="sm"
                    className="k-ticket__chip"
                    disabled={size <= 0}
                    aria-label={`${percent} of buying power`}
                    onClick={() => setQuantity(size)}
                  >
                    {percent}
                  </Button>
                );
              })}
              {closesPosition && position ? (
                <Button
                  size="sm"
                  className="k-ticket__chip"
                  aria-label={`Position size: ${formatQty(Math.abs(position.qty), info.qtyPrecision)} ${quantityUnit(info.assetClass, position.qty)}`}
                  onClick={() => setQuantity(Math.abs(position.qty))}
                >
                  Position
                </Button>
              ) : null}
            </div>
          </div>
        </div>

        {type !== 'market' ? (
          <NumberField
            key={type}
            ref={type === 'limit' ? limitRef : stopRef}
            label={type === 'limit' ? 'Limit price' : 'Stop price'}
            name={priceField}
            value={activePrice}
            onChange={(value) => useTicketStore.getState().editPrice(priceField, value)}
            min={0}
            step={info.minTick}
            precision={info.pricePrecision}
            grouping
            required
            selectOnFocus
            error={priceError}
            hint={
              rounding !== null
                ? `Will be rounded to ${formatPrice(rounding, info.pricePrecision)}, the nearest ${formatPrice(info.minTick, info.pricePrecision)} tick.`
                : undefined
            }
            incrementLabel={`Increase ${type} price`}
            decrementLabel={`Decrease ${type} price`}
          />
        ) : null}

        {quote && !sessionOpen ? (
          <TicketNotice icon="clock">Market closed - this order will wait and fill when the market opens.</TicketNotice>
        ) : null}
        {immediate !== null ? (
          <TicketNotice icon="info">
            {type === 'limit'
              ? `This limit is already marketable: it would fill ${sessionOpen ? 'immediately' : 'as soon as the market opens'} at the last price (${formatPrice(immediate, info.pricePrecision)} now), not at your limit.`
              : `This stop is already reached: it would trigger ${sessionOpen ? 'immediately' : 'as soon as the market opens'} and fill at the last price (${formatPrice(immediate, info.pricePrecision)} now).`}
          </TicketNotice>
        ) : null}

        <dl className="k-ticket__estimate" aria-label="Order estimate">
          {estimateRows.map((row) => (
            <div key={row.label} className="k-ticket__estimate-row">
              <dt>{row.label}</dt>
              <dd className={row.numeric ? 'num' : undefined}>{row.value}</dd>
            </div>
          ))}
        </dl>

        {formError ? (
          <p className="k-ticket__form-error" role="alert">
            <Icon name="warning" size={14} />
            <span>{formError}</span>
          </p>
        ) : null}

        <div className="k-ticket__submit">
          <Button type="submit" variant={side === 'buy' ? 'buy' : 'sell'} size="lg" fullWidth>
            {submitLabel(side, type, qty, activePrice, info)}
          </Button>
          <div className="k-ticket__status" role="status" aria-live="polite" data-tone={status?.tone}>
            {status ? (
              <p key={status.id} className="k-ticket__status-line">
                <Icon name={status.tone === 'success' ? 'check' : 'warning'} size={14} />
                <span>{status.text}</span>
              </p>
            ) : null}
          </div>
        </div>
      </div>
    </form>
  );
}

function TicketNotice({ icon, children }: { icon: IconName; children: ReactNode }) {
  return (
    <p className="k-ticket__notice">
      <Icon name={icon} size={14} className="k-ticket__notice-icon" />
      <span>{children}</span>
    </p>
  );
}
