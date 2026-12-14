/**
 * Market activity of perpetual futures from Binance's public statistics: 24-hour turnover and
 * trade count, open interest and its change over a day, long/short splits of accounts and of the
 * largest traders, taker buy/sell volume and the funding payments of the last week.
 *
 * Each figure is a separate request on its own schedule, matched to how often the exchange
 * updates it: turnover and open interest every 10 seconds, the 5-minute splits every minute, the
 * hourly figures and funding history every 5 minutes. Only the contracts being looked at are
 * fetched, and only while the tab is visible (see scheduler.ts).
 *
 * `getPerpMarketStats` never waits: it returns what is cached and marks the contract as wanted.
 */
import type { FundingPayment, LongShortSplit, PerpMarketStats } from '../types';
import {
  accountRatioPath,
  fundingHistoryPath,
  openInterestChange,
  openInterestHistoryPath,
  openInterestPath,
  parseFundingHistory,
  parseLongShort,
  parseOpenInterest,
  parseTakerVolume,
  parseTicker24h,
  takerVolumePath,
  ticker24hPath,
  topTraderRatioPath,
} from './binance';
import { notifyDataChanged, registerTask, want } from './scheduler';
import { request } from './transport';
import { findInstrument, requireInstrument } from './universe';

const SECOND = 1_000;
const MINUTE = 60 * SECOND;
const DAY = 24 * 60 * MINUTE;
const WANTED_MS = 8_000;
const RETRY_MS = 30_000;
const TIMER_SLACK_MS = 150;

interface Values {
  ticker: { quoteVolume: number | null; trades: number | null } | null;
  openInterest: number | null;
  /** The raw hourly history; the change is worked out against the latest open interest. */
  openInterestHistory: unknown;
  accounts: LongShortSplit | null;
  topTraders: LongShortSplit | null;
  taker: { buyVolume: number; sellVolume: number; ratio: number } | null;
  funding: FundingPayment[];
}

type Part = keyof Values;

interface PartSpec<K extends Part> {
  /** How often the figure is fetched again. */
  every: number;
  path: (ticker: string, now: number) => string;
  parse: (json: unknown) => Values[K];
}

const PARTS: { [K in Part]: PartSpec<K> } = {
  ticker: { every: 10 * SECOND, path: ticker24hPath, parse: parseTicker24h },
  openInterest: { every: 10 * SECOND, path: openInterestPath, parse: parseOpenInterest },
  openInterestHistory: { every: 5 * MINUTE, path: openInterestHistoryPath, parse: (json) => json },
  accounts: { every: MINUTE, path: accountRatioPath, parse: parseLongShort },
  topTraders: { every: MINUTE, path: topTraderRatioPath, parse: parseLongShort },
  taker: { every: 5 * MINUTE, path: takerVolumePath, parse: parseTakerVolume },
  funding: { every: 5 * MINUTE, path: (ticker, now) => fundingHistoryPath(ticker, now - 7 * DAY), parse: parseFundingHistory },
};

const PART_NAMES = Object.keys(PARTS) as Part[];

/** How often turnover and open interest are fetched again. */
export const PERP_STATS_FAST_MS = PARTS.ticker.every;

interface PartState {
  inflight: boolean;
  startedAt: number;
  failedAt: number;
  /** True once a request for this part has answered or failed. */
  settled: boolean;
}

interface State {
  values: Values;
  parts: Record<Part, PartState>;
  snapshot: PerpMarketStats | null;
}

const states = new Map<string, State>();
const wanted = new Map<string, number>();

function emptyValues(): Values {
  return { ticker: null, openInterest: null, openInterestHistory: null, accounts: null, topTraders: null, taker: null, funding: [] };
}

function stateOf(symbol: string): State {
  let state = states.get(symbol);
  if (!state) {
    const parts = {} as Record<Part, PartState>;
    for (const name of PART_NAMES) parts[name] = { inflight: false, startedAt: 0, failedAt: 0, settled: false };
    state = { values: emptyValues(), parts, snapshot: null };
    states.set(symbol, state);
  }
  return state;
}

function build(symbol: string, values: Values, now: number): PerpMarketStats {
  const openInterest = values.openInterest;
  return Object.freeze({
    symbol,
    quoteVolume24h: values.ticker?.quoteVolume ?? null,
    trades24h: values.ticker?.trades ?? null,
    openInterest,
    openInterestChange24h: openInterest === null ? null : openInterestChange(values.openInterestHistory, openInterest, now),
    accounts: values.accounts,
    topTraders: values.topTraders,
    takerBuySell: values.taker,
    fundingHistory: Object.freeze(values.funding.slice()),
  });
}

function sameSnapshot(a: PerpMarketStats | null, b: PerpMarketStats): boolean {
  return a !== null && JSON.stringify(a) === JSON.stringify(b);
}

/** Rebuilds the snapshot once every part has settled, and tells subscribers when it changed. */
function publish(symbol: string, state: State): void {
  if (!PART_NAMES.every((name) => state.parts[name].settled)) return;
  const next = build(symbol, state.values, Date.now());
  if (sameSnapshot(state.snapshot, next)) return;
  state.snapshot = next;
  notifyDataChanged();
}

/**
 * Market activity of the perpetual `symbol`: null while the first round of requests is still
 * answering, and always for an instrument that is not a perpetual. A figure the exchange did not
 * provide is null in the result. Throws for an unknown symbol. The returned object is frozen and
 * keeps its identity until a figure changes, so it can be used as a `useSyncExternalStore`
 * snapshot with `subscribeMarketData`. Calling this keeps the contract polled, so call it for as
 * long as the figures are on screen.
 */
export function getPerpMarketStats(symbol: string): PerpMarketStats | null {
  const instrument = requireInstrument(symbol);
  if (instrument.assetClass !== 'perp') return null;
  wanted.set(instrument.symbol, Date.now());
  want();
  return states.get(instrument.symbol)?.snapshot ?? null;
}

function fetchPart<K extends Part>(symbol: string, ticker: string, state: State, name: K, now: number): void {
  const spec = PARTS[name] as PartSpec<K>;
  const part = state.parts[name];
  if (part.inflight || now - part.startedAt < spec.every - TIMER_SLACK_MS || now - part.failedAt < RETRY_MS) return;
  part.inflight = true;
  part.startedAt = now;
  request(spec.path(ticker, now))
    .then(
      (json) => {
        part.failedAt = 0;
        state.values[name] = spec.parse(json);
      },
      () => {
        // A failed refresh keeps the figure already on screen.
        part.failedAt = Date.now();
      },
    )
    .finally(() => {
      part.inflight = false;
      part.settled = true;
      if (states.get(symbol) === state) publish(symbol, state);
    });
}

registerTask((now) => {
  for (const [symbol, at] of wanted) {
    if (now - at > WANTED_MS) {
      wanted.delete(symbol);
      continue;
    }
    const instrument = findInstrument(symbol);
    if (!instrument) continue;
    const state = stateOf(symbol);
    for (const name of PART_NAMES) fetchPart(symbol, instrument.ticker, state, name, now);
  }
});

/** Forget every cached market statistic of perpetuals. */
export function clearPerpStatsCache(): void {
  states.clear();
  wanted.clear();
}
