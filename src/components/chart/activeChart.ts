/**
 * The chart the app shell's controls act on. The top bar lives outside `ChartArea` (and so outside
 * its view-store context); actions that need the engine, the loaded bars or the canvases
 * (screenshot, replay, reset view) reach the mounted chart through this registry instead.
 */
import type { ChartViewStore } from './viewStore';

interface ActiveChart {
  store: ChartViewStore;
  /** The element the engine draws in (its canvases are inside it). */
  host: () => HTMLElement | null;
}

let active: ActiveChart | null = null;

/** Makes this chart the active one. Returns a function that unregisters it again (if still active). */
export function registerActiveChart(store: ChartViewStore, host: () => HTMLElement | null): () => void {
  const entry: ActiveChart = { store, host };
  active = entry;
  return () => {
    if (active === entry) active = null;
  };
}

/** The view store of the mounted chart, or null when none is mounted. */
export function getActiveChartView(): ChartViewStore | null {
  return active?.store ?? null;
}

/** The element the mounted chart draws in, or null. */
export function getActiveChartHost(): HTMLElement | null {
  return active?.host() ?? null;
}
