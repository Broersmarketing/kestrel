/**
 * The market-data providers and which one serves each symbol.
 *
 * The wording here is what the UI shows next to prices, so it must stay accurate:
 *
 *  - Yahoo Finance, for US stocks, ETFs and indices, currency pairs and coins in US dollars:
 *    a symbol is described as real-time only while Yahoo's price stream is connected and
 *    delivering regular-hours prices (`isStreamLive('yahoo')`) AND has delivered one for that
 *    symbol on the current connection (`hasStreamDelivered`): the connection being live proves
 *    nothing about a ticker the stream does not recognise. Until then, they are fetched every 15
 *    seconds and described so. `listDataSources` describes the connection.
 *  - Yahoo Finance, for exchanges outside the US: Yahoo only has those prices with a delay set by
 *    each exchange, so they are always described as delayed, streamed or not.
 *  - Binance (futures and spot, each with its own stream): described as real-time only while that
 *    market's stream is connected and delivering (`isStreamLive(source)`). Whenever it is not,
 *    prices are fetched every few seconds and described so.
 *
 * Because the descriptions change with the state of the streams, read them when needed
 * (`getDataSource`, `listDataSources`, `dataSourcesOf`) and read them again after
 * `subscribeDataSources` reports a change (`getDataSourcesVersion` changes with every one of
 * them). `DATA_SOURCES` holds each provider's polled description.
 */
import type { AssetClass, DataSourceId, DataSourceInfo } from '../types';
import { getStreamStateVersion, hasStreamDelivered, isStreamLive, subscribeStreamState, yahooStreamId } from './stream';
import { findInstrument, getUniverseVersion, listSymbols } from './universe';
import type { Instrument } from './universe';

/** How often Binance quotes are fetched again. */
const BINANCE_REFRESH_MS = 3_000;
/** How often Yahoo quotes are fetched again. */
const YAHOO_REFRESH_MS = 15_000;

/** Every provider as it is when polled, by id. See {@link getDataSource} for the current description. */
export const DATA_SOURCES: Readonly<Record<DataSourceId, DataSourceInfo>> = Object.freeze({
  yahoo: Object.freeze({
    id: 'yahoo',
    kind: 'polled',
    name: 'Yahoo Finance',
    note: `${YAHOO_REFRESH_MS / 1000} s refresh`,
    label: `Yahoo Finance · ${YAHOO_REFRESH_MS / 1000} s refresh`,
    description: `Market data from Yahoo Finance. US stocks, ETFs and indices, currency pairs and coins are current when fetched, but they are fetched every ${YAHOO_REFRESH_MS / 1000} seconds rather than streamed right now, so the number on screen can be up to ${YAHOO_REFRESH_MS / 1000} seconds old. Not for trading decisions.`,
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

/**
 * Yahoo Finance for exchanges outside the US: delayed by the exchange, whatever the stream does.
 * Shown with those symbols; {@link listDataSources} describes Yahoo by its US prices.
 */
export const YAHOO_DELAYED: DataSourceInfo = Object.freeze({
  id: 'yahoo',
  kind: 'delayed',
  name: 'Yahoo Finance',
  note: 'delayed',
  label: 'Yahoo Finance · delayed',
  description:
    'Shares and funds on exchanges outside the US, and the Russell 2000 and VIX indices, from Yahoo Finance. Yahoo only has their prices with a delay set by each exchange, usually 15 minutes or more, so a price here is behind the exchange. Not for trading decisions.',
  refreshMs: YAHOO_REFRESH_MS,
});

/** Yahoo Finance's US prices while its stream is connected and delivering. */
const YAHOO_STREAMED: DataSourceInfo = Object.freeze({
  id: 'yahoo',
  kind: 'live',
  name: 'Yahoo Finance',
  note: 'real-time',
  label: 'Yahoo Finance · real-time',
  description: `Market data from Yahoo Finance, streamed: US stocks, ETFs and indices, currency pairs and coins update as they trade, during regular hours. If the stream drops, prices are fetched every ${YAHOO_REFRESH_MS / 1000} seconds instead and this label changes to say so. Not for trading decisions.`,
  refreshMs: YAHOO_REFRESH_MS,
});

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

const STREAMED: Readonly<Record<DataSourceId, DataSourceInfo>> = { yahoo: YAHOO_STREAMED, binance: BINANCE_STREAMED, 'binance-spot': BINANCE_SPOT_STREAMED };

function current(id: DataSourceId): DataSourceInfo {
  return isStreamLive(id) ? STREAMED[id] : DATA_SOURCES[id];
}

function currentFor(instrument: Instrument): DataSourceInfo {
  if (instrument.delayed) return YAHOO_DELAYED;
  if (instrument.source !== 'yahoo') return current(instrument.source);
  return hasStreamDelivered(yahooStreamId(instrument.ticker), 'yahoo') ? YAHOO_STREAMED : DATA_SOURCES.yahoo;
}

/**
 * Every provider as it is right now, in display order, one entry each. Yahoo Finance is described
 * by its connection for US prices (exchanges elsewhere, and the Russell 2000 and VIX, are always
 * {@link YAHOO_DELAYED}); a single symbol can still be polled while it is live (see
 * {@link getDataSource}). Returns a new array; the objects are shared and frozen.
 */
export function listDataSources(): DataSourceInfo[] {
  return [current('yahoo'), current('binance-spot'), current('binance')];
}

/**
 * Calls `listener` when a provider's or a symbol's description changes (a stream connected,
 * stopped delivering, or delivered a symbol's first price). Returns an unsubscribe function.
 */
export function subscribeDataSources(listener: () => void): () => void {
  return subscribeStreamState(listener);
}

/**
 * A number that changes whenever {@link subscribeDataSources} reports a change. Unlike the state
 * of each connection, it also changes when a single symbol's description does (its first streamed
 * price, or the end of its subscription), so it is the snapshot to pair with
 * {@link subscribeDataSources} for anything computed from {@link dataSourcesOf}.
 */
export function getDataSourcesVersion(): number {
  return getStreamStateVersion();
}

/**
 * The provider that serves `symbol`, as it is right now. Never throws: an unknown ticker gets the
 * default provider (Yahoo Finance) as it is when polled, which is what an error message about it
 * would name; nothing is streamed for it, so it is never described as real-time. The object keeps
 * its identity until the description changes, so it can be used as a `useSyncExternalStore`
 * snapshot with {@link subscribeDataSources}.
 */
export function getDataSource(symbol: string): DataSourceInfo {
  const instrument = findInstrument(symbol);
  return instrument ? currentFor(instrument) : DATA_SOURCES.yahoo;
}

/**
 * The descriptions behind a set of symbols, in display order and without repeats: Yahoo Finance
 * can appear up to three times, as real-time and as polled (US symbols whose prices the stream
 * has or has not delivered yet), and as delayed (elsewhere). Unknown tickers are ignored; an
 * empty result means none of the symbols is known.
 */
export function dataSourcesOf(symbols: Iterable<string>): DataSourceInfo[] {
  const used = new Set<DataSourceInfo>();
  for (const symbol of symbols) {
    const instrument = findInstrument(symbol);
    if (instrument) used.add(currentFor(instrument));
  }
  const order = [YAHOO_STREAMED, DATA_SOURCES.yahoo, YAHOO_DELAYED, current('binance-spot'), current('binance')];
  return order.filter((source) => used.has(source));
}

/** Which kinds of source an asset class's symbols use: Yahoo's US prices, Yahoo's delayed ones, or a Binance market. */
type SourceKind = DataSourceId | 'delayed';

let kindsByClass: { version: number; byClass: Map<AssetClass, Set<SourceKind>> } | null = null;

function sourceKindsByClass(): Map<AssetClass, Set<SourceKind>> {
  const version = getUniverseVersion();
  if (kindsByClass !== null && kindsByClass.version === version) return kindsByClass.byClass;
  const byClass = new Map<AssetClass, Set<SourceKind>>();
  for (const info of listSymbols()) {
    const instrument = findInstrument(info.symbol);
    if (!instrument) continue;
    let kinds = byClass.get(info.assetClass);
    if (!kinds) byClass.set(info.assetClass, (kinds = new Set()));
    kinds.add(instrument.delayed ? 'delayed' : instrument.source);
  }
  kindsByClass = { version, byClass };
  return byClass;
}

/**
 * The providers behind every symbol of an asset class ('all': every symbol), as they are right
 * now, in display order. Yahoo Finance's US prices are described by the connection, as in
 * {@link listDataSources}: a class holds thousands of symbols, most of them not on screen. Cheap
 * to call again and again: which providers each class uses is only gathered again after the
 * universe changed.
 */
export function dataSourcesOfClass(assetClass: AssetClass | 'all'): DataSourceInfo[] {
  const kinds = new Set<SourceKind>();
  for (const [cls, used] of sourceKindsByClass()) {
    if (assetClass === 'all' || cls === assetClass) for (const kind of used) kinds.add(kind);
  }
  const out: DataSourceInfo[] = [];
  if (kinds.has('yahoo')) out.push(current('yahoo'));
  if (kinds.has('delayed')) out.push(YAHOO_DELAYED);
  if (kinds.has('binance-spot')) out.push(current('binance-spot'));
  if (kinds.has('binance')) out.push(current('binance'));
  return out;
}
