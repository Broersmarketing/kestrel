/**
 * Pure helpers behind the order ticket and the trading tables: copy, quick sizes, suggested
 * prices and the projection of an order onto the account. Every figure is derived with the
 * paper-trading engine's own helpers (accountSummary, matchPrice, alignToTick, ...), so the
 * ticket can never disagree with what the engine does when the order is placed.
 */
import { getSymbol, listSymbols } from '../../data';
import { formatPrice, formatQty } from '../../lib/format';
import { accountSummary, alignToTick, matchPrice, roundMoney, roundQty } from '../../store';
import type { Order, OrderDraft, OrderSide, OrderType, Position, QuoteMap, TradingState } from '../../store';
import type { AssetClass, Quote, SymbolInfo } from '../../types';

/** Order types that carry a price. */
export type PricedOrderType = Exclude<OrderType, 'market'>;

/** Singular tag shown next to a ticker. */
export const ASSET_CLASS_TAGS: Record<AssetClass, string> = {
  stock: 'Stock',
  etf: 'ETF',
  forex: 'FX',
  crypto: 'Crypto',
  perp: 'Perp',
  index: 'Index',
};

/** Fractions of buying power offered as quick sizes. */
export const QUICK_SIZE_FRACTIONS: readonly number[] = [0.25, 0.5, 1];

/** Largest number of decimals a quantity can carry (the engine's own quantity resolution). */
const MAX_QTY_DECIMALS = 8;

/** What a quantity of this instrument counts: shares, units (forex) or coins (crypto, spot or perpetual). */
export function quantityUnit(assetClass: AssetClass, qty: number = 2): string {
  const single = Math.abs(qty) === 1;
  if (assetClass === 'forex') return single ? 'unit' : 'units';
  if (assetClass === 'crypto' || assetClass === 'perp') return single ? 'coin' : 'coins';
  return single ? 'share' : 'shares';
}

/**
 * Amount the quantity steppers move by. Shares step by 1 and forex by 1,000 units; crypto (spot and perpetual) steps
 * by the power of ten worth roughly 100 of the quote currency at `referencePrice` (0.001 for a
 * six-figure coin, 1,000 for a sub-dollar one), never finer than the instrument's precision.
 */
export function quantityStep(symbol: Pick<SymbolInfo, 'assetClass' | 'qtyPrecision'>, referencePrice?: number | null): number {
  if (symbol.assetClass === 'forex') return 1000;
  if (symbol.assetClass !== 'crypto' && symbol.assetClass !== 'perp') return 1;
  const finest = -Math.max(0, Math.round(symbol.qtyPrecision));
  if (referencePrice == null || !Number.isFinite(referencePrice) || referencePrice <= 0) return Number(`1e${finest}`);
  const exponent = Math.min(6, Math.max(finest, Math.round(Math.log10(100 / referencePrice))));
  return Number(`1e${exponent}`);
}

/** One-line explanation of an order type for the chosen side, in the engine's terms. */
export function orderTypeHelp(type: OrderType, side: OrderSide): string {
  const buy = side === 'buy';
  if (type === 'market') {
    return 'Fills right away at the last price while the market is open.';
  }
  if (type === 'limit') {
    return buy
      ? 'Waits until the price is at or below your limit price, then fills.'
      : 'Waits until the price is at or above your limit price, then fills.';
  }
  return buy
    ? 'Triggers when the price rises to your stop price, then fills at the price at that moment.'
    : 'Triggers when the price falls to your stop price, then fills at the price at that moment.';
}

/**
 * Starting price for a limit or stop field, taken from the current quote so that the order rests
 * instead of executing at once: a limit sits on its own side of the price (one tick below it for
 * a buy, one tick above for a sell, or at the bid / ask when the source provides a book) and a
 * stop sits one tick beyond the price that would trigger it.
 */
export function suggestedPrice(
  type: PricedOrderType,
  side: OrderSide,
  quote: Pick<Quote, 'bid' | 'ask'>,
  symbol: Pick<SymbolInfo, 'minTick' | 'pricePrecision'>,
): number | null {
  const buy = side === 'buy';
  const hasBook = quote.ask > quote.bid;
  const limit = buy ? (hasBook ? quote.bid : quote.bid - symbol.minTick) : hasBook ? quote.ask : quote.ask + symbol.minTick;
  const raw = type === 'limit' ? limit : buy ? quote.ask + symbol.minTick : quote.bid - symbol.minTick;
  if (!Number.isFinite(raw)) return null;
  const aligned = alignToTick(raw, symbol);
  return Number.isFinite(aligned) && aligned > 0 ? aligned : null;
}

/** The price moved onto the instrument's tick grid, or null when it is already on it (or unusable). */
export function tickAdjusted(price: number | null, symbol: Pick<SymbolInfo, 'minTick' | 'pricePrecision'>): number | null {
  if (price === null || !Number.isFinite(price) || price <= 0) return null;
  const aligned = alignToTick(price, symbol);
  if (!(aligned > 0)) return null;
  return Math.abs(aligned - price) > 1e-12 * Math.max(1, Math.abs(price)) ? aligned : null;
}

/**
 * Largest quantity, rounded DOWN to the instrument's precision, that `fraction` of
 * `buyingPower` pays for at `price`. 0 when nothing is affordable.
 */
export function sizeForBuyingPower(buyingPower: number, price: number, fraction: number, qtyPrecision: number): number {
  if (!(buyingPower > 0) || !(price > 0) || !(fraction > 0)) return 0;
  const factor = 10 ** Math.min(MAX_QTY_DECIMALS, Math.max(0, Math.round(qtyPrecision)));
  const qty = Math.floor(((buyingPower * fraction) / price) * factor + 1e-9) / factor;
  return qty > 0 ? roundQty(qty) : 0;
}

/**
 * The price a limit or stop order would execute at if the session were open right now, or null
 * when it would rest. Uses the engine's own matching rule, so "marketable" means exactly what the
 * engine means by it.
 */
export function immediateFillPrice(order: Pick<Order, 'side' | 'type' | 'limitPrice' | 'stopPrice'>, quote: Quote): number | null {
  if (order.type === 'market') return null;
  return matchPrice(order, { ...quote, marketOpen: true });
}

/** The account after a hypothetical fill of `order` at `price`. */
export interface OrderProjection {
  /** Signed position in the order's symbol after the fill (0 = flat). */
  resultingQty: number;
  /** Buying power after the fill, valued at the same quotes. */
  buyingPowerAfter: number;
}

/**
 * Projects a fill onto the account: cash moves by quantity x price and the position is netted,
 * then the engine's `accountSummary` values the result at `quotes`.
 */
export function projectOrder(
  state: Pick<TradingState, 'account' | 'positions'>,
  order: Pick<OrderDraft, 'symbol' | 'side' | 'qty'>,
  price: number,
  quotes: QuoteMap,
): OrderProjection {
  const held = Object.hasOwn(state.positions, order.symbol) ? state.positions[order.symbol].qty : 0;
  const signed = order.side === 'buy' ? order.qty : -order.qty;
  const resultingQty = roundQty(held + signed);
  const positions: Record<string, Position> = { ...state.positions };
  if (resultingQty === 0) delete positions[order.symbol];
  else {
    positions[order.symbol] = {
      symbol: order.symbol,
      qty: resultingQty,
      avgPrice: price,
      openedAt: 0,
      cost: roundMoney(resultingQty * price),
    };
  }
  const account = { ...state.account, cash: roundMoney(state.account.cash - signed * price) };
  return { resultingQty, buyingPowerAfter: accountSummary({ account, positions }, quotes).buyingPower };
}

/** 'Long 10 shares' / 'Short 0.5 coins' / 'Flat'. */
export function positionLabel(qty: number, symbol: Pick<SymbolInfo, 'assetClass' | 'qtyPrecision'>): string {
  if (qty === 0) return 'Flat';
  const size = Math.abs(qty);
  return `${qty > 0 ? 'Long' : 'Short'} ${formatQty(size, symbol.qtyPrecision)} ${quantityUnit(symbol.assetClass, size)}`;
}

/**
 * Explicit label of the submit button: 'Buy 10 AAPL at market', 'Sell 0.5 BTCUSDT limit 98,400.00'.
 * A missing quantity or price is simply left out.
 */
export function submitLabel(
  side: OrderSide,
  type: OrderType,
  qty: number | null,
  price: number | null,
  symbol: Pick<SymbolInfo, 'symbol' | 'minTick' | 'pricePrecision'>,
): string {
  const verb = side === 'buy' ? 'Buy' : 'Sell';
  const size = qty !== null && Number.isFinite(qty) && qty > 0 ? ` ${formatQty(qty, MAX_QTY_DECIMALS)}` : '';
  if (type === 'market') return `${verb}${size} ${symbol.symbol} at market`;
  const usable = price !== null && Number.isFinite(price) && price > 0;
  const at = usable ? ` ${formatPrice(alignToTick(price, symbol), symbol.pricePrecision)}` : '';
  return `${verb}${size} ${symbol.symbol} ${type}${at}`;
}

/** Tradable funds that follow the same market as a view-only index. */
const INDEX_PROXIES: Readonly<Record<string, string>> = { SPX: 'SPY', NDX: 'QQQ', RUT: 'IWM', DJI: 'SPY' };
/** Offered when an index has no fund that follows it. */
const FALLBACK_PROXY = 'SPY';

/** A tradable instrument to offer in place of a view-only one. */
export interface TradableAlternative {
  symbol: SymbolInfo;
  /** True when it follows the same market as the instrument it replaces. */
  related: boolean;
}

/**
 * Words that say how a company is incorporated or listed rather than which company it is, so they
 * differ between listings of one company: 'Toyota Motor Corporation' and 'Toyota Motor Corp',
 * 'The Toronto-Dominion Bank' and 'Toronto Dominion Bank (The)', 'Shell plc' and 'Shell PLC ADR'.
 */
const NOT_THE_NAME =
  /\b(the|adrs?|ads|american depositary (shares?|receipts?)|depositary (shares?|receipts?)|sponsored|unsponsored|corporation|corp|incorporated|inc|company|co|plc|limited|ltd|holdings?|n v|nv|s a|sa|s p a|spa|ag|se|a s|asa|ab|oyj|k k|gmbh)\b/g;

/** A company name without those words or punctuation, for matching listings of one company: 'toronto dominion bank'. */
function companyKey(name: string): string {
  return name
    .toLowerCase()
    .replace(/[.,()/&-]/g, ' ')
    .replace(/\s+/g, ' ')
    .replace(NOT_THE_NAME, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/** The same company's tradable listing in US dollars (ASML for ASML.AS), or undefined. */
function dollarListing(symbol: Pick<SymbolInfo, 'symbol'>): SymbolInfo | undefined {
  const info = getSymbol(symbol.symbol);
  if (!info || info.assetClass === 'index' || info.currency === 'USD') return undefined;
  const key = companyKey(info.name);
  if (key === '') return undefined;
  // Every listing is compared by its own key rather than looked up through the symbol search: that
  // matches a query against names as they are written, so 'amazon com' would never find
  // 'Amazon.com, Inc.', nor 'johnson johnson' 'Johnson & Johnson'. A key's first word is a word of
  // the name it came from, which rules nearly every listing out before its key is worked out.
  const firstWord = key.split(' ', 1)[0];
  return listSymbols().find(
    (candidate) =>
      candidate.symbol !== info.symbol &&
      candidate.assetClass === info.assetClass &&
      candidate.tradable &&
      candidate.currency === 'USD' &&
      candidate.name.toLowerCase().includes(firstWord) &&
      companyKey(candidate.name) === key,
  );
}

/**
 * Suggests a tradable instrument for a view-only one, or null when there is none: the fund that
 * follows an index (SPY for SPX), the same company's US dollar listing for a share listed abroad
 * (ASML for ASML.AS), or SPY to practise with.
 */
export function tradableAlternative(symbol: Pick<SymbolInfo, 'symbol'>): TradableAlternative | null {
  const sameCompany = dollarListing(symbol);
  if (sameCompany) return { symbol: sameCompany, related: true };
  const mapped = Object.hasOwn(INDEX_PROXIES, symbol.symbol) ? INDEX_PROXIES[symbol.symbol] : undefined;
  for (const candidate of [mapped, FALLBACK_PROXY]) {
    if (!candidate) continue;
    const info = getSymbol(candidate);
    if (info?.tradable) return { symbol: info, related: candidate === mapped };
  }
  return null;
}

/** Price precision of a ticker (2 when the instrument is unknown). */
export function pricePrecisionOf(symbol: string): number {
  return getSymbol(symbol)?.pricePrecision ?? 2;
}

/** Quantity precision of a ticker (the engine's full resolution when the instrument is unknown). */
export function qtyPrecisionOf(symbol: string): number {
  return getSymbol(symbol)?.qtyPrecision ?? MAX_QTY_DECIMALS;
}
