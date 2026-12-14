/**
 * Tells the market-data layer which symbols saved state refers to, so that a share or fund found
 * on an exchange abroad stays known after a reload for as long as anything saved still uses it:
 * the data layer keeps those in this browser and never drops them to make room for others.
 */
import { useAlertsStore } from './alertsStore';
import { useChartPrefsStore } from './chartPrefsStore';
import { useChartStore } from './chartStore';
import { useLayoutStore } from './layoutStore';
import { keepSymbols } from './market';
import { useTradingStore } from './tradingStore';
import { useWatchlistStore } from './watchlistStore';

/** `collect` again only when one of its slices is a different object than last time. */
function memo<T extends readonly unknown[]>(collect: (...slices: T) => string[]): (...slices: T) => string[] {
  let lastSlices: T | null = null;
  let last: string[] = [];
  return (...slices: T) => {
    if (lastSlices !== null && slices.every((slice, i) => slice === lastSlices![i])) return last;
    lastSlices = slices;
    last = collect(...slices);
    return last;
  };
}

/**
 * Reports the symbols saved state refers to (the chart, its recent symbols, drawings and compared
 * symbols, watchlists, saved layouts, alerts, and the paper account's positions, orders and fills)
 * now and whenever they change. Returns a function that stops reporting.
 */
export function startKeepingSymbols(): () => void {
  const chart = memo((symbol: string, recent: readonly string[], drawings: object) => [symbol, ...recent, ...Object.keys(drawings)]);
  const compared = memo((symbols: readonly string[]) => [...symbols]);
  const watchlists = memo((lists: readonly { symbols: readonly string[] }[]) => lists.flatMap((list) => list.symbols));
  const layouts = memo((saved: readonly { snapshot: { symbol: string; drawingsBySymbol: object } }[]) =>
    saved.flatMap((layout) => [layout.snapshot.symbol, ...Object.keys(layout.snapshot.drawingsBySymbol)]),
  );
  const alerts = memo((list: readonly { symbol: string }[]) => list.map((alert) => alert.symbol));
  const account = memo((positions: object, orders: readonly { symbol: string }[], fills: readonly { symbol: string }[]) => [
    ...Object.keys(positions),
    ...orders.map((order) => order.symbol),
    ...fills.map((fill) => fill.symbol),
  ]);

  let lastParts: string[][] = [];
  let reported: string | null = null;
  const report = (): void => {
    const c = useChartStore.getState();
    const t = useTradingStore.getState();
    const parts = [
      chart(c.symbol, c.recentSymbols, c.drawingsBySymbol),
      compared(useChartPrefsStore.getState().compareSymbols),
      watchlists(useWatchlistStore.getState().lists),
      layouts(useLayoutStore.getState().layouts),
      alerts(useAlertsStore.getState().alerts),
      account(t.positions, t.orders, t.fills),
    ];
    // Most changes (a drawing dragged, a setting toggled) touch none of these.
    if (parts.length === lastParts.length && parts.every((part, i) => part === lastParts[i])) return;
    lastParts = parts;
    const symbols = new Set(parts.flat());
    const key = Array.from(symbols).join('|');
    if (key === reported) return;
    reported = key;
    keepSymbols(symbols);
  };

  const stops = [
    useChartStore.subscribe(report),
    useChartPrefsStore.subscribe(report),
    useWatchlistStore.subscribe(report),
    useLayoutStore.subscribe(report),
    useAlertsStore.subscribe(report),
    useTradingStore.subscribe(report),
  ];
  report();
  return () => {
    for (const stop of stops) stop();
  };
}
