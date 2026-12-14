/**
 * Limits of paper trading and the plain-language rule list shown in the trading
 * panel's help popover. The engine (./engine.ts) implements exactly these rules.
 */
import { formatMoney } from '../../lib/format';

/** Cash a new or reset account starts with, in USD. */
export const STARTING_CASH = 100_000;

/** Maximum number of orders that can be working at once. */
export const MAX_WORKING_ORDERS = 50;

/** Orders kept in the account (working + history). The oldest non-working orders are dropped first. */
export const MAX_ORDER_HISTORY = 500;

/** Fills kept in the account. The oldest are dropped first. */
export const MAX_FILL_HISTORY = 500;

/** Largest quantity a single order accepts. */
export const MAX_ORDER_QTY = 1_000_000_000;

/**
 * The rules of paper trading, one sentence each, in the order a newcomer needs them. Shown
 * verbatim by the UI, so every entry is complete, user-facing copy.
 */
export const TRADING_RULES: readonly string[] = [
  'This is paper trading: prices are real market prices (delayed, from Yahoo Finance; for crypto perpetuals, from Binance: streamed in real time, or refreshed every few seconds while the stream is not connected), but no real money or real orders are involved.',
  `The account starts with ${formatMoney(STARTING_CASH, 'USD', 0)} of pretend cash. There are no fees or commissions.`,
  'Every instrument is treated as if it were priced in US dollars, one to one, including perpetuals quoted in USDT. This is a simplification: no currency conversion is applied.',
  'Indices are view-only and cannot be traded.',
  'Crypto perpetuals are paper-traded like any other symbol: no leverage, no funding payments and no liquidation. A real futures account behaves differently.',
  'Market orders fill at once at the last price while the market is open. The data sources provide no bid and ask, so there is no spread; real fills would usually be slightly worse.',
  'A limit buy fills when the price is at or below your limit; a limit sell fills when the price is at or above it. A limit that is already marketable fills immediately at the last price.',
  'A stop buy triggers when the price rises to your stop price; a stop sell triggers when it falls to your stop price. Both fill at the price at that moment, which can be worse than the stop price.',
  'Orders only fill while the instrument’s market is open. Orders placed while it is closed stay working and are evaluated when it opens.',
  'Orders are good-till-cancelled and always fill in full. Prices arrive every few seconds (several times a second for perpetuals while their stream is connected) and only while this tab is visible, so a price that is touched briefly between two updates, or while the tab is hidden, may be missed.',
  'Positions are netted per symbol: buying against a short reduces it, and an order larger than the position flips it, opening the remainder at the fill price.',
  'Average price is the quantity-weighted average of the open quantity. Profit or loss is realised whenever a position is reduced or closed.',
  'Positions are valued at the last price. Equity is cash plus the value of open positions.',
  'Buying power is equity minus the total value of open positions, long and short. There is no leverage.',
  'An order is rejected if the part of it that adds exposure costs more than your buying power, both when you place it and again when it is about to fill. Orders that only reduce or close a position are always accepted.',
  `Prices are rounded to the instrument’s tick size and quantities must respect its quantity precision. Up to ${MAX_WORKING_ORDERS} orders can be working at once.`,
];
