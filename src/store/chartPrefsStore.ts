/**
 * Chart appearance preferences and comparison symbols: what the chart-settings dialog changes
 * (grid, lines, candle colours), and the symbols laid over the main series by "Compare".
 *
 * Personal preferences, not part of a saved layout. Persisted under `kestrel:chart-prefs`.
 */
import { create } from 'zustand';
import type { CandleColors } from '../chart/types';
import { persist } from 'zustand/middleware';
import { findSymbol } from './market';
import type { MigrationSteps } from './migrate';
import { runMigrations } from './migrate';
import type { ActionResult } from './result';
import { fail, ok } from './result';
import { isCssColor } from './sanitize';
import { createSafeStorage, storageKey } from './storage';
import { asBoolean, isRecord } from './validate';

/** Most symbols that can be compared with the charted one at once. */
export const MAX_COMPARE_SYMBOLS = 5;

/** Every candle colour key, in the order the settings show them. */
export const CANDLE_COLOR_KEYS: readonly (keyof CandleColors)[] = ['upBody', 'downBody', 'upBorder', 'downBorder', 'upWick', 'downWick'];

/** Ready-made candle colour sets offered next to the free choice. */
export const CANDLE_PRESETS: readonly { id: string; label: string; colors: CandleColors }[] = [
  {
    id: 'mono',
    label: 'Black and white',
    colors: { upBody: '#ffffff', downBody: '#1c1f23', upBorder: '#d0d3d8', downBorder: '#8a9099', upWick: '#b8bcc4', downWick: '#8a9099' },
  },
  {
    id: 'vivid',
    label: 'Vivid green and red',
    colors: { upBody: '#00c176', downBody: '#ff3b5c', upBorder: '#00c176', downBorder: '#ff3b5c', upWick: '#00c176', downWick: '#ff3b5c' },
  },
  {
    id: 'ocean',
    label: 'Teal and orange',
    colors: { upBody: '#26a69a', downBody: '#f57c00', upBorder: '#26a69a', downBorder: '#f57c00', upWick: '#26a69a', downWick: '#f57c00' },
  },
  {
    id: 'outline',
    label: 'Outlined bodies',
    colors: { upBody: 'transparent', downBody: 'transparent', upBorder: '#4cc38a', downBorder: '#f0616d', upWick: '#4cc38a', downWick: '#f0616d' },
  },
];

/** Line colours of comparison symbols, by position in the list. */
export const COMPARE_COLORS: readonly string[] = ['#5b9cf6', '#c77dff', '#2ec4b6', '#ff8fab', '#ffd166'];

interface ChartPrefs {
  /** Grid lines in every pane. */
  showGrid: boolean;
  /** Open position and working order lines on the price pane. */
  showTradingLines: boolean;
  /** Price alert lines on the price pane. */
  showAlertLines: boolean;
  /** Symbols compared with the charted one, in the order they were added. */
  compareSymbols: string[];
  /** Custom candle colours, or null to follow the theme's up / down colours. */
  candleColors: CandleColors | null;
}

/** State and actions of `useChartPrefsStore`. */
export interface ChartPrefsState extends ChartPrefs {
  setShowGrid(show: boolean): void;
  setShowTradingLines(show: boolean): void;
  setShowAlertLines(show: boolean): void;
  /** Adds a comparison symbol. Fails for an unknown symbol, a repeat, or beyond MAX_COMPARE_SYMBOLS. */
  addCompareSymbol(symbol: string): ActionResult;
  removeCompareSymbol(symbol: string): void;
  clearCompareSymbols(): void;
  /**
   * Sets one candle colour. While the candles follow the theme, the other five start from
   * `base` (the colours currently on screen). Invalid colours are ignored.
   */
  setCandleColor(key: keyof CandleColors, color: string, base: CandleColors): void;
  /** Replaces every candle colour (a preset), or goes back to the theme's colours with null. */
  setCandleColors(colors: CandleColors | null): void;
}

const STORAGE_NAME = storageKey('chart-prefs');
const VERSION = 1;
const MIGRATIONS: MigrationSteps = {};

const DEFAULT_PREFS: ChartPrefs = {
  showGrid: true,
  showTradingLines: true,
  showAlertLines: true,
  compareSymbols: [],
  candleColors: null,
};

/** Colour of the comparison line for `symbol`, from its position in `symbols`. */
export function compareColor(symbols: readonly string[], symbol: string): string {
  const index = symbols.indexOf(symbol);
  return COMPARE_COLORS[(index < 0 ? 0 : index) % COMPARE_COLORS.length];
}

/** A complete, valid set of candle colours from untrusted input, or null. */
export function sanitizeCandleColors(raw: unknown): CandleColors | null {
  if (!isRecord(raw)) return null;
  const out: Partial<CandleColors> = {};
  for (const key of CANDLE_COLOR_KEYS) {
    const value = raw[key];
    if (!isCssColor(value)) return null;
    out[key] = value.trim();
  }
  return out as CandleColors;
}

/** Repairs persisted preferences. */
export function sanitizeChartPrefs(raw: unknown, fallback: ChartPrefs = DEFAULT_PREFS): ChartPrefs {
  const source = isRecord(raw) ? raw : {};
  const symbols: string[] = [];
  if (Array.isArray(source.compareSymbols)) {
    for (const entry of source.compareSymbols) {
      const symbol = findSymbol(entry)?.symbol;
      if (symbol && !symbols.includes(symbol) && symbols.length < MAX_COMPARE_SYMBOLS) symbols.push(symbol);
    }
  }
  return {
    showGrid: asBoolean(source.showGrid, fallback.showGrid),
    showTradingLines: asBoolean(source.showTradingLines, fallback.showTradingLines),
    showAlertLines: asBoolean(source.showAlertLines, fallback.showAlertLines),
    compareSymbols: Array.isArray(source.compareSymbols) ? symbols : [...fallback.compareSymbols],
    candleColors: source.candleColors === undefined ? fallback.candleColors : sanitizeCandleColors(source.candleColors),
  };
}

/** Chart preferences store. See `ChartPrefsState`. */
export const useChartPrefsStore = create<ChartPrefsState>()(
  persist(
    (set, get) => ({
      ...DEFAULT_PREFS,
      compareSymbols: [],

      setShowGrid(show) {
        if (get().showGrid !== Boolean(show)) set({ showGrid: Boolean(show) });
      },
      setShowTradingLines(show) {
        if (get().showTradingLines !== Boolean(show)) set({ showTradingLines: Boolean(show) });
      },
      setShowAlertLines(show) {
        if (get().showAlertLines !== Boolean(show)) set({ showAlertLines: Boolean(show) });
      },
      addCompareSymbol(raw) {
        const symbol = findSymbol(raw)?.symbol;
        if (!symbol) return fail(`${String(raw)} is not in the symbol list.`);
        const current = get().compareSymbols;
        if (current.includes(symbol)) return fail(`${symbol} is already on the chart.`);
        if (current.length >= MAX_COMPARE_SYMBOLS) return fail(`You can compare up to ${MAX_COMPARE_SYMBOLS} symbols at once. Remove one to add another.`);
        set({ compareSymbols: [...current, symbol] });
        return ok();
      },
      removeCompareSymbol(symbol) {
        const next = get().compareSymbols.filter((entry) => entry !== symbol);
        if (next.length !== get().compareSymbols.length) set({ compareSymbols: next });
      },
      clearCompareSymbols() {
        if (get().compareSymbols.length > 0) set({ compareSymbols: [] });
      },
      setCandleColor(key, color, base) {
        if (!CANDLE_COLOR_KEYS.includes(key) || !isCssColor(color)) return;
        const current = get().candleColors ?? sanitizeCandleColors(base);
        if (!current) return;
        if (current[key] === color.trim() && get().candleColors) return;
        set({ candleColors: { ...current, [key]: color.trim() } });
      },
      setCandleColors(colors) {
        if (colors === null) {
          if (get().candleColors !== null) set({ candleColors: null });
          return;
        }
        const clean = sanitizeCandleColors(colors);
        if (clean) set({ candleColors: clean });
      },
    }),
    {
      name: STORAGE_NAME,
      version: VERSION,
      storage: createSafeStorage<ChartPrefs>(),
      partialize: (state): ChartPrefs => ({
        showGrid: state.showGrid,
        showTradingLines: state.showTradingLines,
        showAlertLines: state.showAlertLines,
        compareSymbols: state.compareSymbols,
        candleColors: state.candleColors,
      }),
      migrate: (persisted, version) => runMigrations(persisted, version, VERSION, MIGRATIONS) as ChartPrefs,
      merge: (persisted, current) => ({ ...current, ...sanitizeChartPrefs(persisted, current) }),
    },
  ),
);

/** Back to first-run preferences. */
export function resetChartPrefsStore(): void {
  useChartPrefsStore.setState({ ...DEFAULT_PREFS, compareSymbols: [], candleColors: null });
}
