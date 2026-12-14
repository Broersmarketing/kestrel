/**
 * Ephemeral state of one mounted ChartArea: the engine handle, what is loaded, and the things the
 * engine reports every frame (layout, crosshair, viewport). It lives in a small vanilla Zustand
 * store that is created per ChartArea and handed down through context, so a crosshair move or a
 * one-second quote tick re-renders only the components that select the affected field.
 *
 * Nothing here is persisted. Chart configuration (symbol, interval, indicators, drawings) lives in
 * `useChartStore`.
 */
import { createContext, useContext } from 'react';
import { createStore, useStore } from 'zustand';
import type { StoreApi } from 'zustand';
import type { ChartApi, ChartIndicator, ChartLayout, ChartTheme, CrosshairState } from '../../chart';
import type { Candle, Interval } from '../../types';

/** The series a set of candles belongs to. A new object is created for every completed load. */
export interface SeriesKey {
  symbol: string;
  interval: Interval;
}

/** Load state of the charted series. */
export type ChartStatus = 'loading' | 'ready' | 'empty' | 'error';

/** One indicator on the chart with its computed plots (empty for a hidden instance). */
export type LegendIndicator = ChartIndicator;

/** A symbol compared with the charted one, lined up with the loaded bars. */
export interface CompareView {
  symbol: string;
  color: string;
  status: 'loading' | 'ready' | 'error';
  /** User-presentable reason while `status` is 'error'. */
  error: string | null;
  /** The symbol's own close for every loaded bar (null before its first bar). Same length as `candles`. */
  closes: readonly (number | null)[];
  /** `closes` rescaled onto the main price scale, meeting the main close at `baseIndex`. */
  plot: readonly (number | null)[];
  /** The bar both lines start from, or null when they share none. */
  baseIndex: number | null;
}

/** State of {@link ChartViewStore}. */
export interface ChartViewState {
  /** The engine, or null before it is created and after it is destroyed. */
  chart: ChartApi | null;
  /** Colours the engine currently paints with; refreshed when the theme or palette changes. */
  theme: ChartTheme | null;
  status: ChartStatus;
  /** User-presentable reason while `status` is 'error'. */
  error: string | null;
  /** The series `candles` belongs to; null while nothing is loaded. */
  series: SeriesKey | null;
  /** Loaded bars, oldest first. Replaced (never mutated) on every change. */
  candles: readonly Candle[];
  /** No bars older than `candles[0]` exist. */
  historyExhausted: boolean;
  /** An older page is being fetched. */
  historyLoading: boolean;
  /** Every indicator instance, in display order, with its computed result. */
  indicators: readonly LegendIndicator[];
  crosshair: CrosshairState | null;
  layout: ChartLayout | null;
  /** The newest bar is on screen. */
  atRealtime: boolean;
  /** The chart surface holds keyboard focus (focus-visible). */
  keyboardFocus: boolean;
  /** Symbols compared with the charted one, in the order they were added. */
  compares: readonly CompareView[];
  /** Id of the indicator whose settings dialog is open, or null. */
  settingsId: string | null;
  /** `monotonicNow()` of the last range preset the chart applied; gestures before it are not "by hand". */
  presetAppliedAt: number;
  /** Bumped by `retry` to reload the current series. */
  reloadNonce: number;
  /** Reloads the current series after an error. */
  retry: () => void;
  openSettings: (id: string | null) => void;
}

/** Handle of a per-ChartArea view store. */
export type ChartViewStore = StoreApi<ChartViewState>;

/** The shared empty candle list (stable identity). */
export const EMPTY_CANDLES: readonly Candle[] = Object.freeze([]);
const NO_INDICATORS: readonly LegendIndicator[] = Object.freeze([]);
/** The shared empty comparison list (stable identity). */
export const NO_COMPARES: readonly CompareView[] = Object.freeze([]);

/** Creates the view store for one ChartArea. */
export function createChartViewStore(): ChartViewStore {
  return createStore<ChartViewState>()((set, get) => ({
    chart: null,
    theme: null,
    status: 'loading',
    error: null,
    series: null,
    candles: EMPTY_CANDLES,
    historyExhausted: false,
    historyLoading: false,
    indicators: NO_INDICATORS,
    compares: NO_COMPARES,
    crosshair: null,
    layout: null,
    atRealtime: true,
    keyboardFocus: false,
    settingsId: null,
    presetAppliedAt: Number.NEGATIVE_INFINITY,
    reloadNonce: 0,
    retry: () => set({ reloadNonce: get().reloadNonce + 1 }),
    openSettings: (id) => set({ settingsId: id }),
  }));
}

/** A clock that never goes backwards, for ordering gestures and programmatic view changes. */
export function monotonicNow(): number {
  return typeof performance !== 'undefined' && typeof performance.now === 'function' ? performance.now() : Date.now();
}

/** Provides the view store of the enclosing ChartArea. */
export const ChartViewContext = createContext<ChartViewStore | null>(null);

/** The view store of the enclosing ChartArea. Throws outside one. */
export function useChartViewStore(): ChartViewStore {
  const store = useContext(ChartViewContext);
  if (!store) throw new Error('Chart components must be rendered inside <ChartArea>.');
  return store;
}

/** Selects a slice of the enclosing ChartArea's view state; re-renders when that slice changes. */
export function useChartView<T>(selector: (state: ChartViewState) => T): T {
  return useStore(useChartViewStore(), selector);
}

/** True when `candles` are the bars of the series the chart store currently asks for. */
export function isCurrentSeries(series: SeriesKey | null, symbol: string, interval: Interval): boolean {
  return series !== null && series.symbol === symbol && series.interval === interval;
}
