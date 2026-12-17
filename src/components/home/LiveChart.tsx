import { useEffect, useRef, useState } from 'react';
import { createChart } from '../../chart';
import type { ChartApi, ChartType } from '../../chart';
import { fetchCandles, getCandles, getDataSource, getLiveCandle, getSymbol, subscribeMarketData } from '../../data';
import { subscribeQuotes, useChartPrefsStore } from '../../store';
import type { Candle, Interval } from '../../types';
import { Button, Spinner, cx } from '../../ui';
import { chartTheme } from '../chart/hooks/useChartEngine';
import './LiveChart.css';

/** Bars loaded: enough to pan back a little, few enough to load at once. */
const BAR_COUNT = 400;
/** Bars re-read when a new bar starts, to close the one that just finished. */
const TAIL_BARS = 30;
/** How often the forming bar is re-read even when no price arrived. */
const SYNC_MS = 3000;

/** Props for {@link LiveChart}. */
export interface LiveChartProps {
  symbol: string;
  interval: Interval;
  /** Default 'candles'. */
  chartType?: ChartType;
  /** Accessible name of the chart surface, e.g. "BTCUSDT, 15-minute bars". */
  label: string;
  className?: string;
}

type Status = 'loading' | 'ready' | 'empty' | 'error';

/**
 * A chart of one symbol outside the workspace: the same canvas engine, fed with the same real
 * bars and following the latest price, without tools, indicators or drawings. Fills its parent,
 * which must have a size.
 *
 * It sits on pages that scroll, so the mouse wheel is left to the page (in the workspace it zooms
 * the chart) and on touch screens the chart does not take gestures at all: a swipe over it
 * scrolls the page. With a mouse it can be dragged and shows the crosshair.
 */
export function LiveChart({ symbol, interval, chartType = 'candles', label, className }: LiveChartProps) {
  const hostRef = useRef<HTMLDivElement | null>(null);
  const [chart, setChart] = useState<ChartApi | null>(null);
  const [status, setStatus] = useState<Status>('loading');
  const [attempt, setAttempt] = useState(0);
  const barsRef = useRef<Candle[]>([]);

  // The engine, for as long as this component is on the page.
  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;
    const engine = createChart(host, { theme: chartTheme(host), chartType: 'candles', showVolume: false, ariaLabel: 'Price chart' });
    // Before the engine's own listener (on a child of `host`) can claim the wheel for zooming.
    const leaveWheelToPage = (event: WheelEvent): void => event.stopPropagation();
    host.addEventListener('wheel', leaveWheelToPage, { capture: true, passive: true });

    const applyTheme = (): void => engine.setTheme(chartTheme(host));
    const themeObserver = typeof MutationObserver === 'function' ? new MutationObserver(applyTheme) : null;
    themeObserver?.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme', 'data-palette'] });
    const scheme = typeof window.matchMedia === 'function' ? window.matchMedia('(prefers-color-scheme: dark)') : null;
    scheme?.addEventListener('change', applyTheme);
    const offPrefs = useChartPrefsStore.subscribe(applyTheme);

    setChart(engine);
    return () => {
      host.removeEventListener('wheel', leaveWheelToPage, { capture: true });
      themeObserver?.disconnect();
      scheme?.removeEventListener('change', applyTheme);
      offPrefs();
      engine.destroy();
      setChart(null);
    };
  }, []);

  useEffect(() => {
    chart?.setChartType(chartType);
  }, [chart, chartType]);

  // The bars of the series.
  useEffect(() => {
    if (!chart) return;
    const controller = new AbortController();
    let active = true;
    const info = getSymbol(symbol);
    const meta = { symbol, interval, pricePrecision: info?.pricePrecision ?? 2, minTick: info?.minTick ?? 0.01 };
    barsRef.current = [];
    chart.setData([], meta);
    setStatus('loading');
    fetchCandles(symbol, interval, { count: BAR_COUNT, signal: controller.signal }).then(
      (candles) => {
        if (!active) return;
        barsRef.current = candles.slice();
        chart.setData(candles, meta);
        if (candles.length < BAR_COUNT) chart.historyLoaded(true);
        setStatus(candles.length === 0 ? 'empty' : 'ready');
      },
      (error: unknown) => {
        if (!active || (typeof error === 'object' && error !== null && (error as { name?: unknown }).name === 'AbortError')) return;
        setStatus('error');
      },
    );
    return () => {
      active = false;
      controller.abort();
    };
  }, [chart, symbol, interval, attempt]);

  // Follow the latest price: the forming bar moves with it, and a new bar is added when it starts.
  useEffect(() => {
    if (!chart || status !== 'ready') return;
    const sync = (): void => {
      const bars = barsRef.current;
      const last = bars[bars.length - 1];
      if (!last) return;
      let live: Candle;
      try {
        // Reading the live candle is also what keeps the data layer refreshing this series.
        live = getLiveCandle(symbol, interval);
      } catch {
        return;
      }
      if (live.time < last.time) return;
      if (live.time === last.time) {
        if (live.close === last.close && live.high === last.high && live.low === last.low && live.volume === last.volume) return;
        bars[bars.length - 1] = live;
        chart.updateLast(live);
        return;
      }
      let tail: Candle[];
      try {
        tail = getCandles(symbol, interval, { count: TAIL_BARS });
      } catch {
        tail = [live];
      }
      if (tail.length > 0 && tail[tail.length - 1].time === live.time) tail[tail.length - 1] = live;
      const start = tail.findIndex((candle) => candle.time >= last.time);
      if (start === -1) {
        // Further behind than the tail reaches (a long sleep): load the series again.
        setAttempt((value) => value + 1);
        return;
      }
      for (const candle of tail.slice(start)) {
        if (candle.time === bars[bars.length - 1].time) bars[bars.length - 1] = candle;
        else bars.push(candle);
        chart.updateLast(candle);
      }
    };
    const stopQuotes = subscribeQuotes([symbol], sync);
    const stopData = subscribeMarketData(sync);
    const timer = setInterval(sync, SYNC_MS);
    return () => {
      stopQuotes();
      stopData();
      clearInterval(timer);
    };
  }, [chart, symbol, interval, status]);

  const source = getDataSource(symbol).name;
  return (
    <div className={cx('k-live-chart', className)} data-status={status}>
      <div ref={hostRef} className="k-live-chart__host" role="group" aria-label={label} />
      {status === 'loading' ? (
        <div className="k-live-chart__state">
          <Spinner label={`Loading ${symbol} from ${source}`} />
        </div>
      ) : null}
      {status === 'empty' ? (
        <div className="k-live-chart__state">
          <p>
            {source} has no bars for {symbol} at this timeframe.
          </p>
        </div>
      ) : null}
      {status === 'error' ? (
        <div className="k-live-chart__state" role="alert">
          <p>{source} could not be reached, so there is no chart to show.</p>
          <Button leadingIcon="refresh" onClick={() => setAttempt((value) => value + 1)}>
            Try again
          </Button>
        </div>
      ) : null}
    </div>
  );
}
