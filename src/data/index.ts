/**
 * Public API of the market-data layer. Everything outside src/data imports from here only.
 *
 * All prices, volumes and statistics are real market data from Binance's public spot and futures
 * APIs, called directly from the browser, for its spot pairs and crypto perpetuals. Prices are the
 * exchange's current prices: pushed over its WebSocket streams while those are connected, and
 * otherwise fetched every few seconds.
 *
 * Nothing is generated locally: when Binance cannot be reached the functions report that
 * (null, an empty list, a rejection) and the UI shows an error or a loading state instead of
 * numbers. `getDataSource(symbol)` carries the wording the UI uses for each market; it says
 * "real-time" only while the stream is delivering (`subscribeDataSources` reports changes).
 *
 *  - universe.ts   the instruments, their market and its ticker; search.ts ranks them
 *  - sources.ts    the two markets and how their prices may be described
 *  - transport.ts  requests per market, concurrency limits, reachability status
 *  - binance.ts    Binance request paths and response parsing (pure)
 *  - scheduler.ts  demand-driven polling: only what is on screen is refreshed
 *  - stream.ts     the WebSocket streams: only what is on screen is subscribed
 *  - quotes.ts     quotes and sparklines
 *  - stats.ts      52-week range, performance, volatility
 *  - perps.ts      mark price, index price and funding of perpetuals
 *  - perpStats.ts  turnover, open interest, long/short splits and funding history of perpetuals
 *  - series.ts     chart bars with history paging and a refreshed tail
 *
 * Functions that take a symbol throw an Error for a ticker that is not in the universe, except
 * `getSymbol` (returns undefined), `getDataSource` (falls back to the spot market),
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

export { DATA_SOURCES, dataSourcesOf, dataSourcesOfClass, getDataSource, getDataSourcesVersion, listDataSources, subscribeDataSources } from './sources';
export type { StreamSocket, StreamSocketFactory, StreamSource } from './stream';
export { isStreamLive, setStreamSocketFactory } from './stream';
export { listSymbols, getSymbol } from './universe';
export { logoUrl } from './logos';
export { coinOfBase } from './coinCodes';
export { searchSymbols } from './search';
export type { CandleRequest } from './series';
export { fetchCandles, getCandles, getLiveCandle, getHistoryStart } from './series';
export { getQuote, getSparkline, retryQuotesNow } from './quotes';
export { getPerpInfo, PERP_INFO_POLL_MS } from './perps';
export { getPerpMarketStats, PERP_STATS_FAST_MS } from './perpStats';
export { fetchStats, getStats } from './stats';
export { getMarketDataVersion, subscribeMarketData, setPollingEnabled, runTasksNow } from './scheduler';
export type { DataStatus, DataTransport } from './transport';
export { DataError, getDataStatus, subscribeDataStatus, setDataTransport } from './transport';

/** Forget every cached quote, statistic, funding figure, perpetual statistic and bar, and stop polling until data is read again. */
export function resetDataCaches(): void {
  stopScheduler();
  resetStream();
  clearQuoteCache();
  clearStatsCache();
  clearPerpCache();
  clearPerpStatsCache();
  clearSeriesCache();
  resetTransportState();
}
