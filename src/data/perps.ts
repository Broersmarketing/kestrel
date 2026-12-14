/**
 * Funding and reference prices of perpetual futures (Binance's premium index) for the contracts
 * that are being looked at: pushed every second while the stream is connected (see stream.ts),
 * and otherwise polled every few seconds.
 *
 * `getPerpInfo` never waits: it returns what is cached (null until the first answer arrives, and
 * always for an instrument that is not a perpetual) and marks the contract as wanted.
 */
import type { PerpInfo } from '../types';
import { markPriceStreamName, parsePremiumIndex, premiumIndexPath } from './binance';
import { notifyDataChanged, notifyDataChangedSoon, registerTask, want } from './scheduler';
import { onStreamEvent, wantStream } from './stream';
import { request } from './transport';
import { findInstrument, findInstrumentByTicker, requireInstrument } from './universe';

/** How often a wanted contract's funding figures are fetched again. */
export const PERP_INFO_POLL_MS = 5_000;
const WANTED_MS = 8_000;
const RETRY_MS = 15_000;
const TIMER_SLACK_MS = 150;

interface State {
  info: PerpInfo | null;
  inflight: boolean;
  startedAt: number;
  failedAt: number;
  /** When the stream last delivered these figures; 0 if it never did. */
  streamAt: number;
}

const states = new Map<string, State>();
const wanted = new Map<string, number>();

function same(a: PerpInfo | null, b: PerpInfo): boolean {
  return (
    a !== null &&
    Object.is(a.markPrice, b.markPrice) &&
    Object.is(a.indexPrice, b.indexPrice) &&
    Object.is(a.fundingRate, b.fundingRate) &&
    a.nextFundingTime === b.nextFundingTime
  );
}

/**
 * The latest funding figures of the perpetual `symbol`, or null: while none have arrived, and for
 * an instrument that is not a perpetual. Throws for an unknown symbol. The returned object is
 * frozen and keeps its identity until a figure changes, so it can be used as a
 * `useSyncExternalStore` snapshot with `subscribeMarketData`. Calling this keeps the contract
 * polled, so call it for as long as the figures are on screen.
 */
export function getPerpInfo(symbol: string): PerpInfo | null {
  const instrument = requireInstrument(symbol);
  if (instrument.assetClass !== 'perp') return null;
  wanted.set(instrument.symbol, Date.now());
  want();
  wantStream(markPriceStreamName(instrument.ticker));
  return states.get(instrument.symbol)?.info ?? null;
}

function stateOf(symbol: string): State {
  let state = states.get(symbol);
  if (!state) {
    state = { info: null, inflight: false, startedAt: 0, failedAt: 0, streamAt: 0 };
    states.set(symbol, state);
  }
  return state;
}

onStreamEvent((event, now, source) => {
  if (event.type !== 'markPrice' || source !== 'binance') return;
  const instrument = findInstrumentByTicker('binance', event.ticker);
  // The stream module keeps one mark-price stream open as its heartbeat; ignore what nobody reads.
  if (!instrument || !wanted.has(instrument.symbol)) return;
  const state = stateOf(instrument.symbol);
  state.streamAt = now;
  const info: PerpInfo = {
    symbol: instrument.symbol,
    markPrice: event.markPrice,
    indexPrice: event.indexPrice,
    fundingRate: event.fundingRate,
    nextFundingTime: event.nextFundingTime,
    time: event.time,
  };
  if (same(state.info, info)) return;
  state.info = Object.freeze(info);
  notifyDataChangedSoon();
});

registerTask((now) => {
  for (const [symbol, at] of wanted) {
    if (now - at > WANTED_MS) {
      wanted.delete(symbol);
      continue;
    }
    const instrument = findInstrument(symbol);
    if (!instrument) continue;
    const current = stateOf(symbol);
    // While the stream delivers this contract's figures there is nothing to fetch.
    if (now - current.streamAt < PERP_INFO_POLL_MS) continue;
    if (current.inflight || now - current.startedAt < PERP_INFO_POLL_MS - TIMER_SLACK_MS || now - current.failedAt < RETRY_MS) continue;
    current.inflight = true;
    current.startedAt = now;
    request(premiumIndexPath(instrument.ticker))
      .then(
        (json) => {
          const info = parsePremiumIndex(json, instrument.symbol);
          current.failedAt = 0;
          if (info === null || same(current.info, info)) return;
          current.info = Object.freeze(info);
          notifyDataChanged();
        },
        () => {
          current.failedAt = Date.now();
        },
      )
      .finally(() => {
        current.inflight = false;
      });
  }
});

/** Forget every cached funding figure. */
export function clearPerpCache(): void {
  states.clear();
  wanted.clear();
}
