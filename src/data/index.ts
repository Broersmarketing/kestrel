/**
 * Public API of the market-data layer. Everything outside src/data imports from here only.
 *
 * All prices, volumes and statistics are real market data from one of two providers:
 *
 *  - Yahoo Finance for stocks, ETFs, forex, coins in US dollars and indices: its chart API, fetched
 *    through a same-origin proxy (see vite.config.ts), and its price stream, opened straight from
 *    the browser. Both are unofficial. US exchanges, currencies and coins are current; exchanges
 *    outside the US are delayed by Yahoo (usually 15 minutes or more).
 *  - Binance's public spot and futures APIs for its spot pairs and crypto perpetuals, called
 *    directly from the browser. Prices are the exchange's current prices: pushed over its
 *    WebSocket streams while those are connected, and otherwise fetched every few seconds.
 *
 * Nothing is generated locally: when a provider cannot be reached the functions report that
 * (null, an empty list, a rejection) and the UI shows an error or a loading state instead of
 * numbers. `getDataSource(symbol)` carries the wording the UI uses for each provider; for Binance
 * it says "real-time" only while the stream is delivering (`subscribeDataSources` reports changes).
 *
 *  - universe.ts   the instruments, their provider and its ticker; search.ts ranks them
 *  - usListings.generated.ts  every US-listed stock and ETF (npm run update:stocks)
 *  - world.ts      shares and funds on exchanges outside the US, found through Yahoo's search
 *  - exchanges.ts  those exchanges: venue, currency, trading hours
 *  - sources.ts    the providers and how their prices may be described
 *  - transport.ts  requests per provider, concurrency limits, reachability status
 *  - yahoo.ts      Yahoo request paths, response parsing and stream decoding (pure)
 *  - binance.ts    Binance request paths and response parsing (pure)
 *  - scheduler.ts  demand-driven polling: only what is on screen is refreshed
 *  - stream.ts     the WebSocket streams (Binance futures, Binance spot, Yahoo): only what is on screen is subscribed
 *  - quotes.ts     quotes and sparklines
 *  - stats.ts      session figures, 52-week range, performance, volatility
 *  - perps.ts      mark price, index price and funding of perpetuals
 *  - perpStats.ts  turnover, open interest, long/short splits and funding history of perpetuals
 *  - series.ts     chart bars with history paging and a refreshed tail
 *  - sessions.ts   regular trading hours as a calendar
 *
 * Functions that take a symbol throw an Error for a ticker that is not in the universe, except
 * `getSymbol` (returns undefined), `getDataSource` (falls back to the default provider),
 * `searchSymbols` (never throws) and the async loaders (reject).
 */
import { clearPerpCache } from './perps';
import { clearPerpStatsCache } from './perpStats';
import { clearQuoteCache } from './quotes';
import { stopScheduler } from './scheduler';
import { clearSeriesCache } from './series';
import { clearStatsCache } from './stats';
import { resetStream } from './stream';
import { resetTransportState } from './transport';
import { resetAddedInstruments } from './universe';
import { resetKeptInstruments } from './world';

export { DATA_SOURCES, YAHOO_DELAYED, dataSourcesOf, dataSourcesOfClass, getDataSource, getDataSourcesVersion, listDataSources, subscribeDataSources } from './sources';
export type { StreamSocket, StreamSocketFactory, StreamSource } from './stream';
export { isStreamLive, setStreamSocketFactory } from './stream';
export { listSymbols, getSymbol, getUniverseVersion, subscribeUniverse } from './universe';
export { logoUrl } from './logos';
export { coinOfBase } from './coinCodes';
export { searchSymbols } from './search';
export { adoptSymbol, canSearchWorldwide, forgetKeptSymbols, isListingAbroad, keepSymbolsInUse, searchWorldwide } from './world';
export type { WorldExchange } from './exchanges';
export { listWorldExchanges } from './exchanges';
export type { CandleRequest } from './series';
export { fetchCandles, getCandles, getLiveCandle, getHistoryStart } from './series';
export { getQuote, getSparkline, retryQuotesNow } from './quotes';
export { getPerpInfo, PERP_INFO_POLL_MS } from './perps';
export { getPerpMarketStats, PERP_STATS_FAST_MS } from './perpStats';
export { fetchStats, getStats } from './stats';
export type { SessionSpec } from './sessions';
export { getSessionSpec, isMarketOpen, nextSessionChange, SESSION_HOURS } from './sessions';
export { getMarketDataVersion, subscribeMarketData, setPollingEnabled, runTasksNow } from './scheduler';
export type { DataStatus, DataTransport } from './transport';
export { DataError, getDataStatus, subscribeDataStatus, setDataTransport } from './transport';

/**
 * Forget every cached quote, statistic, funding figure, perpetual statistic and bar, and stop
 * polling until data is read again. With `instruments`, also forget the symbols added through the
 * worldwide search (tests).
 */
export function resetDataCaches(options?: { instruments?: boolean }): void {
  if (options?.instruments) {
    resetKeptInstruments();
    resetAddedInstruments();
  }
  stopScheduler();
  resetStream();
  clearQuoteCache();
  clearStatsCache();
  clearPerpCache();
  clearPerpStatsCache();
  clearSeriesCache();
  resetTransportState();
}
