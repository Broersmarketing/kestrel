/**
 * The two Binance markets and which one serves each symbol.
 *
 * The wording here is what the UI shows next to prices, so it must stay accurate: a market is
 * described as real-time only while its stream is connected and delivering
 * (`isStreamLive(source)`). Whenever it is not, prices are fetched every few seconds and described
 * so.
 *
 * Because the descriptions change with the state of the streams, read them when needed
 * (`getDataSource`, `listDataSources`, `dataSourcesOf`) and read them again after
 * `subscribeDataSources` reports a change (`getDataSourcesVersion` changes with every one of
 * them). `DATA_SOURCES` holds each market's polled description.
 */
import type { AssetClass, DataSourceId, DataSourceInfo } from '../types';
import { getStreamStateVersion, isStreamLive, subscribeStreamState } from './stream';
import { findInstrument, listSymbols } from './universe';

/** How often Binance quotes are fetched again. */
const BINANCE_REFRESH_MS = 3_000;

/** Every provider as it is when polled, by id. See {@link getDataSource} for the current description. */
export const DATA_SOURCES: Readonly<Record<DataSourceId, DataSourceInfo>> = Object.freeze({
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

const STREAMED: Readonly<Record<DataSourceId, DataSourceInfo>> = { binance: BINANCE_STREAMED, 'binance-spot': BINANCE_SPOT_STREAMED };

function current(id: DataSourceId): DataSourceInfo {
  return isStreamLive(id) ? STREAMED[id] : DATA_SOURCES[id];
}

/** Both markets as they are right now, in display order. Returns a new array; the objects are shared and frozen. */
export function listDataSources(): DataSourceInfo[] {
  return [current('binance-spot'), current('binance')];
}

/**
 * Calls `listener` when a market's description changes (its stream connected or stopped
 * delivering). Returns an unsubscribe function.
 */
export function subscribeDataSources(listener: () => void): () => void {
  return subscribeStreamState(listener);
}

/** A number that changes whenever {@link subscribeDataSources} reports a change. */
export function getDataSourcesVersion(): number {
  return getStreamStateVersion();
}

/**
 * The market that serves `symbol`, as it is right now. Never throws: an unknown ticker gets the
 * spot market as it is when polled, which is what an error message about it would name; nothing
 * is streamed for it, so it is never described as real-time. The object keeps its identity until
 * the description changes, so it can be used as a `useSyncExternalStore` snapshot with
 * {@link subscribeDataSources}.
 */
export function getDataSource(symbol: string): DataSourceInfo {
  const instrument = findInstrument(symbol);
  return instrument ? current(instrument.source) : DATA_SOURCES['binance-spot'];
}

/**
 * The descriptions behind a set of symbols, in display order and without repeats. Unknown tickers
 * are ignored; an empty result means none of the symbols is known.
 */
export function dataSourcesOf(symbols: Iterable<string>): DataSourceInfo[] {
  const used = new Set<DataSourceId>();
  for (const symbol of symbols) {
    const instrument = findInstrument(symbol);
    if (instrument) used.add(instrument.source);
  }
  return listDataSources().filter((source) => used.has(source.id));
}

let sourcesByClass: Map<AssetClass, Set<DataSourceId>> | null = null;

/** The markets behind every symbol of an asset class ('all': every symbol), as they are right now, in display order. */
export function dataSourcesOfClass(assetClass: AssetClass | 'all'): DataSourceInfo[] {
  if (sourcesByClass === null) {
    sourcesByClass = new Map();
    for (const info of listSymbols()) {
      const source = findInstrument(info.symbol)?.source;
      if (!source) continue;
      let used = sourcesByClass.get(info.assetClass);
      if (!used) sourcesByClass.set(info.assetClass, (used = new Set()));
      used.add(source);
    }
  }
  const wanted = new Set<DataSourceId>();
  for (const [cls, used] of sourcesByClass) {
    if (assetClass === 'all' || cls === assetClass) for (const source of used) wanted.add(source);
  }
  return listDataSources().filter((source) => wanted.has(source.id));
}
