import { useEffect } from 'react';
import { useStore } from 'zustand';
import { fetchCandles, getCandles, getDataSource, getLiveCandle, subscribeMarketData } from '../../../data';
import { compareColor, useChartPrefsStore, useChartStore } from '../../../store';
import type { Candle } from '../../../types';
import { alignCloses, rebase } from '../lib/compare';
import { NO_COMPARES } from '../viewStore';
import type { ChartViewStore, CompareView } from '../viewStore';

/** How often comparison bars are re-read from the data layer (which also keeps them refreshed). */
const SYNC_MS = 3000;
/** Bars loaded beyond the main series' length, so a little scrolling back needs no request. */
const EXTRA_BARS = 50;
/** Fewest bars asked for on the first load. */
const MIN_BARS = 300;

interface Feed {
  symbol: string;
  bars: readonly Candle[];
  status: CompareView['status'];
  error: string | null;
  exhausted: boolean;
  /** A request is in flight. */
  loading: boolean;
  controller: AbortController | null;
}

function isAbortError(error: unknown): boolean {
  return typeof error === 'object' && error !== null && (error as { name?: unknown }).name === 'AbortError';
}

function sameBars(a: readonly Candle[], b: readonly Candle[]): boolean {
  if (a.length !== b.length) return false;
  if (a.length === 0) return true;
  const x = a[a.length - 1];
  const y = b[b.length - 1];
  return a[0].time === b[0].time && x.time === y.time && x.close === y.close;
}

/**
 * Keeps the symbols picked with "Compare" lined up with the charted series.
 *
 * Each comparison symbol's bars are loaded from its own data source at the chart's interval,
 * extended backwards when the main series pages in older bars, and re-read every few seconds so
 * the newest close follows the market. Its closes are matched to the main bars by bar slot and
 * rescaled so that both lines start together at the first bar on screen: from there, equal
 * percentage moves look equal. The result goes to the view store as `compares`; the indicator
 * hook hands the lines to the engine and the legend lists them.
 */
export function useCompareSeries(store: ChartViewStore): void {
  const chart = useStore(store, (state) => state.chart);
  const symbol = useChartStore((state) => state.symbol);
  const interval = useChartStore((state) => state.interval);
  const wanted = useChartPrefsStore((state) => state.compareSymbols);

  useEffect(() => {
    const list = wanted.filter((entry) => entry !== symbol);
    if (!chart || list.length === 0) {
      if (store.getState().compares !== NO_COMPARES) store.setState({ compares: NO_COMPARES });
      return;
    }
    let active = true;
    let anchor: number | null = chart.getVisibleRange()?.from ?? null;
    let frame = 0;
    const feeds: Feed[] = list.map((entry) => ({
      symbol: entry,
      bars: [],
      status: 'loading',
      error: null,
      exhausted: false,
      loading: false,
      controller: null,
    }));

    const publish = (): void => {
      if (!active) return;
      const main = store.getState().candles;
      const compares = feeds.map((feed): CompareView => {
        const closes = feed.bars.length > 0 ? alignCloses(main, feed.bars, interval) : main.map(() => null);
        const { values, baseIndex } = rebase(main, closes, anchor);
        return {
          symbol: feed.symbol,
          color: compareColor(wanted, feed.symbol),
          status: feed.status,
          error: feed.error,
          closes,
          plot: values,
          baseIndex,
        };
      });
      store.setState({ compares });
    };

    const fail = (feed: Feed, error: unknown): void => {
      feed.loading = false;
      feed.controller = null;
      if (!active || isAbortError(error)) return;
      if (feed.bars.length === 0) {
        feed.status = 'error';
        feed.error = `${getDataSource(feed.symbol).name} could not be reached for ${feed.symbol}.`;
        publish();
      }
    };

    /** Loads the first bars, or older ones when the main series reaches further back. */
    const extend = (feed: Feed): void => {
      if (feed.loading || feed.status === 'error') return;
      const main = store.getState().candles;
      if (feed.bars.length > 0) {
        if (feed.exhausted || main.length === 0 || main[0].time >= feed.bars[0].time) return;
      }
      const oldest = feed.bars[0]?.time;
      const missing = oldest === undefined ? main.length : main.filter((candle) => candle.time < oldest).length;
      const count = Math.max(MIN_BARS, missing + EXTRA_BARS);
      const controller = new AbortController();
      feed.loading = true;
      feed.controller = controller;
      fetchCandles(feed.symbol, interval, { count, before: oldest, signal: controller.signal }).then(
        (page) => {
          feed.loading = false;
          feed.controller = null;
          if (!active) return;
          const older = oldest === undefined ? page : page.filter((candle) => candle.time < oldest);
          feed.bars = oldest === undefined ? page : older.concat(feed.bars);
          feed.exhausted = page.length < count;
          feed.status = 'ready';
          feed.error = null;
          publish();
        },
        (error: unknown) => fail(feed, error),
      );
    };

    /** Takes over newer and corrected bars the data layer has fetched since the last read. */
    const refresh = (): void => {
      if (!active) return;
      let changed = false;
      for (const feed of feeds) {
        if (feed.status !== 'ready' || feed.bars.length === 0) continue;
        let next: Candle[];
        try {
          next = getCandles(feed.symbol, interval, { count: feed.bars.length + EXTRA_BARS });
          if (next.length === 0) {
            // The data layer dropped the series (after too long a pause, or because the listing's
            // price decimals turned out different): load it again, as at the start.
            feed.bars = [];
            feed.exhausted = false;
            feed.status = 'loading';
            extend(feed);
            changed = true;
            continue;
          }
          // Reading the live candle is what keeps this series refreshed by the data layer.
          const live = getLiveCandle(feed.symbol, interval);
          if (next[next.length - 1].time === live.time) next[next.length - 1] = live;
        } catch {
          continue;
        }
        if (sameBars(next, feed.bars)) continue;
        // Keep bars older than the cache window that were paged in before.
        const first = next[0].time;
        const head = feed.bars.filter((candle) => candle.time < first);
        feed.bars = head.concat(next);
        changed = true;
      }
      if (changed) publish();
    };

    for (const feed of feeds) extend(feed);
    publish();

    const offCandles = store.subscribe((state, previous) => {
      if (state.candles === previous.candles) return;
      // Same synchronous step as the bar change, so lines and bars never disagree on screen.
      publish();
      for (const feed of feeds) extend(feed);
    });
    const offRange = chart.on('visibleRange', (range) => {
      if (range.from === anchor) return;
      anchor = range.from;
      if (frame !== 0) return;
      const schedule = typeof requestAnimationFrame === 'function' ? requestAnimationFrame : (fn: () => void) => setTimeout(fn, 16) as unknown as number;
      frame = schedule(() => {
        frame = 0;
        publish();
      });
    });
    const offData = subscribeMarketData(refresh);
    const timer = setInterval(refresh, SYNC_MS);

    return () => {
      active = false;
      offCandles();
      offRange();
      offData();
      clearInterval(timer);
      if (frame !== 0 && typeof cancelAnimationFrame === 'function') cancelAnimationFrame(frame);
      for (const feed of feeds) feed.controller?.abort();
      store.setState({ compares: NO_COMPARES });
    };
  }, [chart, symbol, interval, wanted, store]);
}
