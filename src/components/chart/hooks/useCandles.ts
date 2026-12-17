import { useEffect, useMemo, useRef } from 'react';
import { useStore } from 'zustand';
import type { ChartSeriesMeta } from '../../../chart';
import { fetchCandles, getCandles, getDataSource, getLiveCandle, getSymbol, subscribeMarketData } from '../../../data';
import { subscribeQuotes, useChartStore } from '../../../store';
import type { Candle, Interval } from '../../../types';
import { toast, useEvent } from '../../../ui';
import { HISTORY_PAGE_SIZE, initialBarCount, missingBarCount } from '../lib/range';
import { abandonReplay, isReplaying } from '../replay';
import { EMPTY_CANDLES, isCurrentSeries } from '../viewStore';
import type { ChartViewStore, SeriesKey } from '../viewStore';

/** Bars re-read when a new bar starts, to close the finished bar and bridge a paused tab. */
const TAIL_BARS = 60;
/** How often the live candle is re-read even when nothing changed, so the series stays refreshed. */
const LIVE_SYNC_MS = 3000;
/** Most history requests one range preset may trigger. */
const MAX_HISTORY_ROUNDS = 4;

type HistoryOutcome = 'loaded' | 'exhausted' | 'failed' | 'stale';

interface HistoryJob {
  series: SeriesKey;
  controller: AbortController;
  promise: Promise<HistoryOutcome>;
}

/** What {@link useCandles} offers to the rest of the chart. */
export interface CandleLoader {
  /**
   * Loads older bars until the series reaches back to `from` (null: until history is exhausted,
   * within a few capped requests). Resolves true when the current series can now be shown from
   * `from` as far as data exists, false when another series was requested meanwhile.
   */
  ensureHistory: (from: number | null) => Promise<boolean>;
}

function isAbortError(error: unknown): boolean {
  return typeof error === 'object' && error !== null && (error as { name?: unknown }).name === 'AbortError';
}

/**
 * What to tell the user when bars cannot be loaded. The data engine's own messages are written
 * for developers, so they are not shown.
 */
function loadErrorMessage(symbol: string, error: unknown): string {
  if (!getSymbol(symbol)) return `${symbol} is not in the symbol list. Pick another symbol to continue.`;
  const source = getDataSource(symbol).name;
  const kind = typeof error === 'object' && error !== null ? (error as { kind?: unknown }).kind : undefined;
  if (kind === 'rate-limit') return `${source} is limiting requests right now. Wait a moment, then try again.`;
  if (kind === 'blocked') return `${source} does not serve requests from this network location, so this symbol cannot be loaded here.`;
  if (kind === 'request' || kind === 'not-found') return `${source} has no bars for this symbol and interval.`;
  return `${source} could not be reached. Check your connection, then try again.`;
}

function sameCandle(a: Candle, b: Candle): boolean {
  return a.time === b.time && a.open === b.open && a.high === b.high && a.low === b.low && a.close === b.close && a.volume === b.volume;
}

/** Whether the data layer holds no bars of a series (any more). False for a symbol it does not know. */
function seriesDropped(symbol: string, interval: Interval): boolean {
  try {
    return getCandles(symbol, interval, { count: 1 }).length === 0;
  } catch {
    return false;
  }
}

function seriesMeta(symbol: string, interval: Interval): ChartSeriesMeta {
  const info = getSymbol(symbol);
  return { symbol, interval, pricePrecision: info?.pricePrecision ?? 2, minTick: info?.minTick ?? 0.01 };
}

/**
 * Keeps the engine and the view store supplied with the bars of the charted series.
 *
 * - On a symbol or interval change the previous request is aborted and a new one started. A new
 *   symbol clears the chart at once (no bars of another symbol are ever shown as current); a new
 *   interval of the same symbol leaves the old bars in place, dimmed by the stage, until the new
 *   ones arrive.
 * - The latest trade updates the forming bar (`updateLast`); when a new bar starts the tail is
 *   re-read so the finished bar gets its final values and a paused tab cannot leave a gap.
 * - `needHistory` from the engine loads the previous page and prepends it. Responses that arrive
 *   after the series changed are dropped.
 */
export function useCandles(store: ChartViewStore): CandleLoader {
  const chart = useStore(store, (state) => state.chart);
  const reloadNonce = useStore(store, (state) => state.reloadNonce);
  const symbol = useChartStore((state) => state.symbol);
  const interval = useChartStore((state) => state.interval);
  const historyRef = useRef<HistoryJob | null>(null);

  /** Fetches up to `count` bars older than the oldest loaded one. One request at a time per series. */
  const loadOlder = useEvent((count: number): Promise<HistoryOutcome> => {
    const state = store.getState();
    const { chart: engine, series, candles } = state;
    // A replay holds bars back; paging in history would mix the hidden ones in again.
    if (!engine || !series || state.status !== 'ready' || candles.length === 0 || isReplaying()) return Promise.resolve('stale');
    const running = historyRef.current;
    if (running && running.series === series) return running.promise;
    if (state.historyExhausted) return Promise.resolve('exhausted');

    const controller = new AbortController();
    const isStale = (): boolean => {
      const current = store.getState();
      return current.series !== series || current.chart !== engine || current.status !== 'ready';
    };
    const settle = (outcome: HistoryOutcome): HistoryOutcome => {
      if (historyRef.current === job) historyRef.current = null;
      return outcome;
    };
    store.setState({ historyLoading: true });
    const job: HistoryJob = {
      series,
      controller,
      promise: fetchCandles(series.symbol, series.interval, { before: candles[0].time, count, signal: controller.signal }).then(
        (page) => {
          if (isStale()) return settle('stale');
          const loaded = store.getState().candles;
          const oldest = loaded[0].time;
          const older = page.filter((candle) => candle.time < oldest);
          const exhausted = page.length < count;
          if (older.length > 0) engine.prependData(older);
          engine.historyLoaded(exhausted);
          store.setState({
            candles: older.length > 0 ? older.concat(loaded) : loaded,
            historyExhausted: exhausted,
            historyLoading: false,
          });
          return settle(exhausted ? 'exhausted' : 'loaded');
        },
        (error: unknown) => {
          if (isStale()) return settle('stale');
          engine.historyLoaded(false);
          store.setState({ historyLoading: false });
          if (!isAbortError(error)) {
            toast({ id: 'chart-history-error', tone: 'danger', title: 'Earlier bars could not be loaded', description: loadErrorMessage(series.symbol, error) });
          }
          return settle('failed');
        },
      ),
    };
    historyRef.current = job;
    return job.promise;
  });

  const ensureHistory = useEvent(async (from: number | null): Promise<boolean> => {
    const series = store.getState().series;
    if (!series) return false;
    const session = getSymbol(series.symbol)?.session ?? 'crypto';
    for (let round = 0; round < MAX_HISTORY_ROUNDS; round += 1) {
      const state = store.getState();
      if (state.series !== series || state.status !== 'ready' || state.candles.length === 0) return false;
      const oldest = state.candles[0].time;
      if (state.historyExhausted || (from !== null && oldest <= from)) return true;
      const outcome = await loadOlder(missingBarCount(series.interval, session, oldest, from));
      if (outcome === 'stale') return false;
      if (outcome === 'failed') return true; // show the window as far as the loaded bars reach
    }
    return store.getState().series === series;
  });

  // Load the series.
  useEffect(() => {
    if (!chart) return;
    // A new series (or a reload) ends any replay; the load below replaces the bars anyway.
    abandonReplay();
    const controller = new AbortController();
    let active = true;
    const meta = seriesMeta(symbol, interval);
    const previous = store.getState();
    const keepBars = previous.status === 'ready' && previous.series?.symbol === symbol;
    if (!keepBars) {
      chart.setData([], meta);
      store.setState({ candles: EMPTY_CANDLES, series: null, historyExhausted: false });
    }
    store.setState({ status: 'loading', error: null, historyLoading: false });

    const pending = useChartStore.getState().rangeRequest;
    const session = getSymbol(symbol)?.session ?? 'crypto';
    const count = initialBarCount(interval, session, pending?.preset ?? null, Date.now());

    fetchCandles(symbol, interval, { count, signal: controller.signal }).then(
      (candles) => {
        if (!active) return;
        const exhausted = candles.length < count;
        chart.setData(candles, meta);
        if (candles.length === 0) {
          store.setState({ status: 'empty', candles: EMPTY_CANDLES, series: null, historyExhausted: true, crosshair: null });
          return;
        }
        if (exhausted) chart.historyLoaded(true);
        store.setState({
          status: 'ready',
          error: null,
          candles,
          series: { symbol, interval },
          historyExhausted: exhausted,
          historyLoading: false,
          atRealtime: true,
          crosshair: null,
        });
      },
      (error: unknown) => {
        if (!active || isAbortError(error)) return;
        chart.setData([], meta);
        store.setState({ status: 'error', error: loadErrorMessage(symbol, error), candles: EMPTY_CANDLES, series: null, crosshair: null });
      },
    );

    return () => {
      active = false;
      controller.abort();
      historyRef.current?.controller.abort();
      historyRef.current = null;
    };
  }, [chart, symbol, interval, reloadNonce, store]);

  // Page in older bars when the engine asks for them.
  useEffect(() => {
    if (!chart) return;
    return chart.on('needHistory', () => {
      void loadOlder(HISTORY_PAGE_SIZE);
    });
  }, [chart, loadOlder]);

  // Follow the data source: the forming bar moves with the latest trade, and new or corrected
  // bars are taken over whenever the data layer has refreshed the series.
  useEffect(() => {
    if (!chart) return;
    const sync = (): void => {
      const state = store.getState();
      if (state.chart !== chart || state.status !== 'ready' || !isCurrentSeries(state.series, symbol, interval)) return;
      // During a replay the chart shows history on purpose; the full series is restored on exit.
      if (isReplaying()) return;
      const candles = state.candles;
      const count = candles.length;
      if (count === 0) return;
      const last = candles[count - 1];
      let live: Candle;
      try {
        // Reading the live candle is also what keeps this series refreshed by the data layer.
        live = getLiveCandle(symbol, interval);
      } catch {
        // The data layer dropped the bars on screen (it starts a series over after too long a
        // pause, and when a listing's price decimals turn out different): load them again.
        if (seriesDropped(symbol, interval)) state.retry();
        return;
      }
      if (live.time < last.time) return;
      if (live.time === last.time) {
        if (sameCandle(live, last)) return;
        chart.updateLast(live);
        const next = candles.slice();
        next[count - 1] = live;
        store.setState({ candles: next });
        return;
      }
      // A new bar started. Re-read the tail: the bar that just finished gets its final values, and
      // bars that appeared while the tab was hidden are filled in.
      let tail: Candle[];
      try {
        tail = getCandles(symbol, interval, { count: TAIL_BARS });
      } catch {
        tail = [live];
      }
      if (tail.length > 0 && tail[tail.length - 1].time === live.time) tail[tail.length - 1] = live;
      const start = tail.findIndex((candle) => candle.time >= last.time);
      const gapTooWide = start === -1 || (tail.length >= TAIL_BARS && tail[0].time > last.time);
      if (gapTooWide) {
        state.retry();
        return;
      }
      const fresh = tail.slice(start);
      for (const candle of fresh) chart.updateLast(candle);
      const head = fresh[0].time === last.time ? candles.slice(0, count - 1) : candles.slice();
      store.setState({ candles: head.concat(fresh) });
    };
    const stopQuotes = subscribeQuotes([symbol], sync);
    const stopData = subscribeMarketData(sync);
    const timer = setInterval(sync, LIVE_SYNC_MS);
    return () => {
      stopQuotes();
      stopData();
      clearInterval(timer);
    };
  }, [chart, symbol, interval, store]);

  return useMemo(() => ({ ensureHistory }), [ensureHistory]);
}
