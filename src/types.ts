/**
 * Shared market-data contracts. Every module (data engine, chart, stores, UI) imports
 * these types from here. Do not redefine them elsewhere.
 *
 * All timestamps are unix epoch MILLISECONDS in UTC.
 */

/** 'crypto' is spot crypto; 'perp' is a crypto perpetual future (USDT-margined). */
export type AssetClass = 'stock' | 'etf' | 'forex' | 'crypto' | 'perp' | 'index';

export const ASSET_CLASSES: readonly AssetClass[] = ['stock', 'etf', 'forex', 'crypto', 'perp', 'index'];

export const ASSET_CLASS_LABELS: Record<AssetClass, string> = {
  stock: 'Stocks',
  etf: 'ETFs',
  forex: 'Forex',
  crypto: 'Crypto',
  perp: 'Perps',
  index: 'Indices',
};

/**
 * The regular hours of a stock exchange outside the US, named after the exchange's code on Yahoo
 * Finance in lower case ('ams' Euronext Amsterdam, 'ger' Xetra, 'lse' London, 'jpx' Tokyo, …).
 * Hours and time zones are in src/data/sessions.ts.
 */
export type ExchangeSessionId =
  | 'ams'
  | 'par'
  | 'bru'
  | 'lis'
  | 'ise'
  | 'mil'
  | 'mce'
  | 'ger'
  | 'lse'
  | 'ebs'
  | 'vie'
  | 'sto'
  | 'hel'
  | 'cph'
  | 'osl'
  | 'wse'
  | 'tor'
  | 'sao'
  | 'mex'
  | 'jpx'
  | 'hkg'
  | 'shh'
  | 'shz'
  | 'ksc'
  | 'tai'
  | 'nsi'
  | 'bse'
  | 'ses'
  | 'asx'
  | 'nze'
  | 'jnb'
  | 'tlv'
  | 'sau';

/**
 * Regular trading hours, in exchange time (see src/data/sessions.ts):
 *  - 'us-equity': Mon–Fri 09:30–16:00 New York time
 *  - 'fx':        Sun 17:00 – Fri 17:00 New York time, continuous
 *  - 'crypto':    always open
 *  - an exchange outside the US ({@link ExchangeSessionId}): its own hours in its own time zone
 */
export type SessionId = 'us-equity' | 'fx' | 'crypto' | ExchangeSessionId;

export interface SymbolInfo {
  /** Unique id and display ticker, e.g. 'AAPL', 'EURUSD', 'BTCUSDT', 'BTC-PERP', 'SPX'. Uppercase, no spaces. */
  symbol: string;
  /** Human name, e.g. 'Apple Inc.' */
  name: string;
  assetClass: AssetClass;
  /** Display venue label, e.g. 'NASDAQ', 'FX', 'CRYPTO', 'BINANCE', 'INDEX'. Descriptive only. */
  exchange: string;
  /** Quote currency code, e.g. 'USD', 'JPY', 'USDT'. */
  currency: string;
  /** Decimals used when formatting a price for this symbol. */
  pricePrecision: number;
  /** Smallest price increment (10^-pricePrecision). */
  minTick: number;
  session: SessionId;
  /** False for instruments that cannot be paper-traded (cash indices). */
  tradable: boolean;
  /** Decimals allowed in an order quantity (0 for shares, up to 4 for crypto, 0 for fx units). */
  qtyPrecision: number;
  /** Short sector / category label for the details panel, e.g. 'Technology', 'Major pair'. */
  category: string;
}

export interface Candle {
  /** Bar OPEN time, unix ms UTC. Strictly increasing within a series. */
  time: number;
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number;
}

export type Interval = '1m' | '5m' | '15m' | '1h' | '4h' | '1D' | '1W';

export const INTERVALS: readonly Interval[] = ['1m', '5m', '15m', '1h', '4h', '1D', '1W'];

/** Nominal bar duration. Real bars can be shorter at a session boundary. */
export const INTERVAL_MS: Record<Interval, number> = {
  '1m': 60_000,
  '5m': 300_000,
  '15m': 900_000,
  '1h': 3_600_000,
  '4h': 14_400_000,
  '1D': 86_400_000,
  '1W': 604_800_000,
};

export const INTERVAL_LABELS: Record<Interval, string> = {
  '1m': '1 minute',
  '5m': '5 minutes',
  '15m': '15 minutes',
  '1h': '1 hour',
  '4h': '4 hours',
  '1D': '1 day',
  '1W': '1 week',
};

export function isIntraday(interval: Interval): boolean {
  return interval !== '1D' && interval !== '1W';
}

/** Time-range presets shown under the chart. Each picks an interval and a look-back window. */
export type RangePreset = '1D' | '5D' | '1M' | '3M' | '6M' | 'YTD' | '1Y' | '5Y' | 'ALL';

export interface RangePresetDef {
  id: RangePreset;
  label: string;
  /** Spoken label for assistive tech. */
  ariaLabel: string;
  interval: Interval;
  /** Calendar look-back in days. `null` for YTD (from Jan 1 UTC) and ALL (everything available). */
  days: number | null;
}

export const RANGE_PRESETS: readonly RangePresetDef[] = [
  { id: '1D', label: '1D', ariaLabel: '1 day', interval: '5m', days: 1 },
  { id: '5D', label: '5D', ariaLabel: '5 days', interval: '15m', days: 5 },
  { id: '1M', label: '1M', ariaLabel: '1 month', interval: '1h', days: 30 },
  { id: '3M', label: '3M', ariaLabel: '3 months', interval: '4h', days: 91 },
  { id: '6M', label: '6M', ariaLabel: '6 months', interval: '1D', days: 182 },
  { id: 'YTD', label: 'YTD', ariaLabel: 'Year to date', interval: '1D', days: null },
  { id: '1Y', label: '1Y', ariaLabel: '1 year', interval: '1D', days: 365 },
  { id: '5Y', label: '5Y', ariaLabel: '5 years', interval: '1W', days: 1826 },
  { id: 'ALL', label: 'All', ariaLabel: 'All available history', interval: '1W', days: null },
];

/**
 * A point-in-time snapshot for one symbol, from the market-data source. How fresh it is depends on
 * the source and its stream (see {@link DataSourceInfo}): real-time, polled, or delayed by the exchange.
 * Fields the source has not supplied (yet) are NaN; formatters render NaN as a dash.
 */
export interface Quote {
  symbol: string;
  /** Last traded price the source reports. */
  price: number;
  /** Best bid / ask. Equal to `price` when the source provides no order book. */
  bid: number;
  ask: number;
  /** Time this quote describes, unix ms. */
  time: number;
  /** Close of the previous completed session. */
  prevClose: number;
  /** price - prevClose */
  change: number;
  /** change / prevClose * 100 */
  changePct: number;
  /** Open / high / low / cumulative volume of the current (or most recent) session. */
  dayOpen: number;
  dayHigh: number;
  dayLow: number;
  dayVolume: number;
  marketOpen: boolean;
}

/** Slower-moving statistics for the symbol details panel. */
export interface SymbolStats {
  symbol: string;
  week52High: number;
  week52Low: number;
  /** Average daily volume over the last ~30 sessions. */
  avgVolume: number;
  /** Market capitalisation in quote currency. `null` when not meaningful or not provided by the source. */
  marketCap: number | null;
  /** Percentage performance over look-back windows; `null` if history is too short. */
  perf: { w1: number | null; m1: number | null; m3: number | null; ytd: number | null; y1: number | null };
  /** Annualised realised volatility (percent) from the last ~30 daily returns. */
  volatility30d: number;
}

/**
 * Funding and reference prices of a perpetual future, as the exchange reports them. Fields the
 * exchange did not supply are NaN (or null for the time).
 */
export interface PerpInfo {
  symbol: string;
  /** The exchange's mark price (used there for margin and liquidation). */
  markPrice: number;
  /** The spot index the contract tracks. */
  indexPrice: number;
  /** Funding rate for the current funding period, as a fraction (0.0001 = 0.01 %). */
  fundingRate: number;
  /** When funding is next exchanged, unix ms. */
  nextFundingTime: number | null;
  /** When the exchange produced these figures, unix ms. */
  time: number;
}

/** How the long and short sides of a perpetual are split, as reported by the exchange. */
export interface LongShortSplit {
  /** Share on the long side, as a fraction (0.67 = 67 %). */
  long: number;
  /** Share on the short side, as a fraction. */
  short: number;
  /** long ÷ short. */
  ratio: number;
  /** Start of the period the exchange measured, unix ms. */
  time: number;
}

/** One funding payment that has been settled, unix ms and fraction (0.0001 = 0.01 %). */
export interface FundingPayment {
  time: number;
  rate: number;
}

/**
 * Market activity of a perpetual future, from the exchange's public statistics. Each figure is
 * fetched separately and is null until it arrives (or when the exchange does not provide it), so
 * some can be on screen while others are still loading.
 */
export interface PerpMarketStats {
  symbol: string;
  /** Turnover over the last 24 hours, in the quote currency (USDT). */
  quoteVolume24h: number | null;
  /** Number of trades over the last 24 hours. */
  trades24h: number | null;
  /** Open interest: contracts outstanding, in the base asset (BTC for BTC-PERP). */
  openInterest: number | null;
  /** Change of open interest over about the last 24 hours, in percent. */
  openInterestChange24h: number | null;
  /** Long and short split of all accounts holding a position (latest 5-minute reading). */
  accounts: LongShortSplit | null;
  /** Long and short split of the largest traders' positions (latest 5-minute reading). */
  topTraders: LongShortSplit | null;
  /** Volume bought vs sold by takers (aggressive orders) over the last 24 complete hours. */
  takerBuySell: { buyVolume: number; sellVolume: number; ratio: number } | null;
  /** Funding payments settled over the last 7 days, oldest first. Empty until loaded. */
  fundingHistory: readonly FundingPayment[];
}

/**
 * The market-data providers the app reads from: Yahoo Finance, Binance USDⓈ-M futures ('binance',
 * the perpetuals) and Binance spot ('binance-spot').
 */
export type DataSourceId = 'yahoo' | 'binance' | 'binance-spot';

/** Describes where a symbol's prices come from. The UI must surface `label` wherever prices are shown. */
export interface DataSourceInfo {
  id: DataSourceId;
  /**
   * 'delayed': real market data that lags the exchange.
   * 'polled':  current exchange data, fetched every few seconds rather than streamed.
   * 'live':    a real-time stream that is connected and delivering right now. A source is only
   *            ever described this way while that is true.
   */
  kind: 'delayed' | 'polled' | 'live';
  /** The provider, e.g. 'Yahoo Finance'. */
  name: string;
  /** How fresh the prices are, in a word or two: 'delayed', '3 s refresh', 'real-time'. */
  note: string;
  /** Short badge text: `name · note`, e.g. 'Yahoo Finance · delayed'. */
  label: string;
  /** One-sentence plain-language explanation for tooltips and the about dialog. */
  description: string;
  /** How often quotes are fetched again when they are polled, in ms. For a 'live' source: when its stream stops. */
  refreshMs: number;
}
