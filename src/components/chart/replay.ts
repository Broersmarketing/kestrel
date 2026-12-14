/**
 * Bar replay: hides the bars after a chosen point and brings them back one at a time, so a stretch
 * of real history can be watched (and traded on paper by eye) as if it were happening.
 *
 * The phases are 'off', 'select' (the next click on the chart picks the starting bar) and 'active'.
 * While active, the chart's view store holds only the bars revealed so far, so the legend,
 * indicators and comparison lines all see the same history the candles show. Live updates and
 * history paging are paused (useCandles checks `isReplaying`) and the full series is restored on
 * exit. Changing the symbol or interval ends the replay.
 */
import { create } from 'zustand';
import { getSymbol } from '../../data';
import type { Candle } from '../../types';
import { toast } from '../../ui';
import { useChartStore } from '../../store';
import { getActiveChartView } from './activeChart';
import type { ChartViewStore } from './viewStore';

/** Replay speeds, in bars per second. */
export const REPLAY_SPEEDS: readonly number[] = [1, 2, 5, 10];

/** What the replay controls show. */
export interface ReplayState {
  phase: 'off' | 'select' | 'active';
  playing: boolean;
  /** Bars per second while playing; one of REPLAY_SPEEDS. */
  speed: number;
  /** Index of the newest revealed bar, or -1. */
  index: number;
  /** Bars in the full series, or 0. */
  total: number;
  /** Open time of the newest revealed bar, or null. */
  barTime: number | null;
}

const IDLE: Pick<ReplayState, 'phase' | 'playing' | 'index' | 'total' | 'barTime'> = {
  phase: 'off',
  playing: false,
  index: -1,
  total: 0,
  barTime: null,
};

/** Replay status for the toolbar and the replay controls. Change it through the functions below. */
export const useReplayStore = create<ReplayState>(() => ({ ...IDLE, speed: REPLAY_SPEEDS[0] }));

/** The whole series while a replay is active, and the chart it belongs to. */
let full: readonly Candle[] | null = null;
let owner: ChartViewStore | null = null;

/** True while bars are being held back: live updates and history paging must leave the chart alone. */
export function isReplaying(): boolean {
  return useReplayStore.getState().phase === 'active';
}

function setSeries(view: ChartViewStore, candles: readonly Candle[]): void {
  const state = view.getState();
  const { symbol, interval } = useChartStore.getState();
  const info = getSymbol(symbol);
  state.chart?.setData(candles, { symbol, interval, pricePrecision: info?.pricePrecision ?? 2, minTick: info?.minTick ?? 0.01 });
  view.setState({ candles, crosshair: null });
}

/** Puts the full series back on the chart and forgets the replay (keeps the speed). */
function restore(): void {
  if (full && owner && useReplayStore.getState().phase === 'active') setSeries(owner, full);
  full = null;
  owner = null;
  useReplayStore.setState(IDLE);
}

/** Ends any replay without touching the chart, for when its series is being replaced anyway. */
export function abandonReplay(): void {
  full = null;
  owner = null;
  if (useReplayStore.getState().phase !== 'off') useReplayStore.setState(IDLE);
}

/**
 * Enters the 'select' phase: the next click on the chart picks the bar to start from. An active
 * replay first gets its full series back, so any loaded bar can be picked.
 */
export function startReplaySelection(): void {
  const view = getActiveChartView();
  // Put the full series back first: during a replay only a few bars may be showing.
  restore();
  if (!view || view.getState().status !== 'ready' || view.getState().candles.length < 3) {
    toast({ id: 'replay', title: 'Nothing to replay yet', description: 'Wait for the chart to load its bars, then try again.' });
    return;
  }
  useChartStore.getState().setActiveTool('cursor');
  useReplayStore.setState({ phase: 'select', playing: false });
}

/** Starts the replay at bar `index` of the loaded series: that bar is the newest one shown. */
export function startReplayAt(index: number): void {
  const view = getActiveChartView();
  if (!view) return;
  const candles = view.getState().candles;
  if (view.getState().status !== 'ready' || candles.length < 3) return;
  // At least one bar before the start and one after it.
  const start = Math.min(Math.max(1, Math.round(index)), candles.length - 2);
  full = candles;
  owner = view;
  setSeries(view, candles.slice(0, start + 1));
  useReplayStore.setState({ phase: 'active', playing: false, index: start, total: candles.length, barTime: candles[start].time });
}

/** Starts at the oldest bar on screen (keyboard users' way to pick a start). */
export function startReplayAtVisibleStart(): void {
  const view = getActiveChartView();
  const state = view?.getState();
  if (!state) return;
  const from = state.chart?.getVisibleRange()?.from;
  const index = from === undefined ? Math.floor(state.candles.length / 2) : state.candles.findIndex((candle) => candle.time >= from);
  startReplayAt(index < 0 ? 0 : index);
}

/** Reveals the next bar. Returns false (and stops playing) at the end of the loaded series. */
export function stepReplay(): boolean {
  const state = useReplayStore.getState();
  if (state.phase !== 'active' || !full || !owner) return false;
  const next = state.index + 1;
  if (next >= full.length) {
    useReplayStore.setState({ playing: false });
    toast({ id: 'replay', title: 'Replay caught up', description: 'Every loaded bar is shown. Exit the replay to return to live prices.' });
    return false;
  }
  const bar = full[next];
  owner.getState().chart?.updateLast(bar);
  owner.setState({ candles: full.slice(0, next + 1) });
  useReplayStore.setState({ index: next, barTime: bar.time });
  return true;
}

export function setReplayPlaying(playing: boolean): void {
  const state = useReplayStore.getState();
  if (state.phase !== 'active') return;
  if (playing && full && state.index >= full.length - 1) return;
  if (state.playing !== playing) useReplayStore.setState({ playing });
}

export function setReplaySpeed(speed: number): void {
  if (REPLAY_SPEEDS.includes(speed)) useReplayStore.setState({ speed });
}

/** Leaves the replay and shows the full series again. */
export function exitReplay(): void {
  if (useReplayStore.getState().phase === 'off') return;
  restore();
}

/** The toolbar button: start choosing a bar, or leave the replay. */
export function toggleReplay(): void {
  if (useReplayStore.getState().phase === 'off') startReplaySelection();
  else exitReplay();
}
