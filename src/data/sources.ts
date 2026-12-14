/**
 * The market-data providers and which one serves each symbol.
 *
 * The wording here is what the UI shows next to prices, so it must stay accurate:
 *
 *  - Yahoo Finance prices can lag the exchange. They are never described as live or real-time.
 *  - Binance prices (futures and spot, each with its own stream) are described as real-time only
 *    while that market's stream is connected and delivering (`isStreamLive(source)`). Whenever it
 *    is not, they are fetched every few seconds and described so.
 *
 * Because Binance's descriptions change with the state of the streams, read them when needed
 * (`getDataSource`, `listDataSources`, `dataSourcesOf`) and read it again after
 * `subscribeDataSources` reports a change. `DATA_SOURCES` holds each provider's polled description.
 */
import type { DataSourceId, DataSourceInfo } from '../types';
import { isStreamLive, subscribeStreamState } from './stream';
import type { StreamSource } from './stream';
import { findInstrument } from './universe';

/** How often Binance quotes are fetched again. */
const BINANCE_REFRESH_MS = 3_000;
/** How often Yahoo quotes are fetched again. */
const YAHOO_REFRESH_MS = 15_000;

/** Every provider as it is when polled, by id. See {@link getDataSource} for the current description. */
export const DATA_SOURCES: Readonly<Record<DataSourceId, DataSourceInfo>> = Object.freeze({
  yahoo: Object.freeze({
    id: 'yahoo',
    kind: 'delayed',
    name: 'Yahoo Finance',
    note: 'delayed',
    label: 'Yahoo Finance · delayed',
    description:
      'Market data from Yahoo Finance. Prices are polled every few seconds and can be delayed by 15 minutes or more depending on the exchange. Not for trading decisions.',
    refreshMs: YAHOO_REFRESH_MS,
  }),
  binance: Object.freeze({
    id: 'binance',
    kind: 'polled',
    name: 'Binance',
    note: `${BINANCE_REFRESH_MS / 1000} s refresh`,
    label: `Binance · ${BINANCE_REFRESH_MS / 1000} s refresh`,
    description: `Perpetual futures data from Binance (USDT-margined contracts). Prices are the exchange's current prices, fetched every ${BINANCE_REFRESH_MS / 1000} seconds rather than streamed, so the number on screen can be a few seconds old. Not for trading decisions.`,
    refreshMs: BINANCE_REFRESH_MS,
  }),
  'binance-spot': Object.freeze({
    id: 'binance-spot',
    kind: 'polled',
    name: 'Binance Spot',
    note: `${BINANCE_REFRESH_MS / 1000} s refresh`,
    label: `Binance Spot · ${BINANCE_REFRESH_MS / 1000} s refresh`,
    description: `Spot market data from Binance (coins traded against USDT). Prices are the exchange's current prices, fetched every ${BINANCE_REFRESH_MS / 1000} seconds rather than streamed, so the number on screen can be a few seconds old. Not for trading decisions.`,
    refreshMs: BINANCE_REFRESH_MS,
  }),
} satisfies Record<DataSourceId, DataSourceInfo>);

/** Binance while its stream is connected and delivering. */
const BINANCE_STREAMED: DataSourceInfo = Object.freeze({
  id: 'binance',
  kind: 'live',
  name: 'Binance',
  note: 'real-time',
  label: 'Binance · real-time',
  description: `Perpetual futures data from Binance (USDT-margined contracts), streamed from the exchange: prices update as trades happen, several times a second. If the stream drops, prices are fetched every ${BINANCE_REFRESH_MS / 1000} seconds instead and this label changes to say so. Not for trading decisions.`,
  refreshMs: BINANCE_REFRESH_MS,
});

/** Binance spot while its stream is connected and delivering. */
const BINANCE_SPOT_STREAMED: DataSourceInfo = Object.freeze({
  id: 'binance-spot',
  kind: 'live',
  name: 'Binance Spot',
  note: 'real-time',
  label: 'Binance Spot · real-time',
  description: `Spot market data from Binance (coins traded against USDT), streamed from the exchange: prices update as trades happen, about every two seconds. If the stream drops, prices are fetched every ${BINANCE_REFRESH_MS / 1000} seconds instead and this label changes to say so. Not for trading decisions.`,
  refreshMs: BINANCE_REFRESH_MS,
});

const STREAMED: Readonly<Record<StreamSource, DataSourceInfo>> = { binance: BINANCE_STREAMED, 'binance-spot': BINANCE_SPOT_STREAMED };

function current(id: DataSourceId): DataSourceInfo {
  return id !== 'yahoo' && isStreamLive(id) ? STREAMED[id] : DATA_SOURCES[id];
}

/**
 * Every provider as it is right now, in display order. Returns a new array; the objects are
 * shared and frozen.
 */
export function listDataSources(): DataSourceInfo[] {
  return [current('yahoo'), current('binance-spot'), current('binance')];
}

/**
 * Calls `listener` when a provider's description changes (a Binance stream connected or stopped
 * delivering). Returns an unsubscribe function.
 */
export function subscribeDataSources(listener: () => void): () => void {
  return subscribeStreamState(listener);
}

/**
 * The provider that serves `symbol`, as it is right now. Never throws: an unknown ticker gets the
 * default provider (Yahoo Finance), which is what an error message about it would name. The
 * object keeps its identity until the description changes, so it can be used as a
 * `useSyncExternalStore` snapshot with {@link subscribeDataSources}.
 */
export function getDataSource(symbol: string): DataSourceInfo {
  return current(findInstrument(symbol)?.source ?? 'yahoo');
}

/**
 * The providers behind a set of symbols, in display order and without repeats. Unknown tickers
 * are ignored; an empty result means none of the symbols is known.
 */
export function dataSourcesOf(symbols: Iterable<string>): DataSourceInfo[] {
  const used = new Set<DataSourceId>();
  for (const symbol of symbols) {
    const source = findInstrument(symbol)?.source;
    if (source) used.add(source);
  }
  return listDataSources().filter((source) => used.has(source.id));
}
