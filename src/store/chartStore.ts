/**
 * Chart state: what is charted (symbol, interval, chart type), the indicators on it, the drawings
 * per symbol and the drawing tool state, plus undo / redo for drawing edits.
 *
 * Persisted under `kestrel:chart` (see `partialize` for the exact fields). Ephemeral fields
 * (armed tool, selection, pending range request, undo history) are never written to storage.
 */
import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import type { ChartType } from '../chart/types';
import { CHART_TYPES } from '../chart/types';
import type { Drawing, DrawingStyle, DrawingTool } from '../chart/drawings/types';
import type { StackMove } from '../chart/drawings/edit';
import { moveInStack } from '../chart/drawings/edit';
import { DRAWING_TYPES } from '../chart/drawings/types';
import { uid } from '../lib/id';
import type { IndicatorInstance, IndicatorParamValue, IndicatorType } from '../indicators/types';
import type { Interval, RangePreset } from '../types';
import { INTERVALS } from '../types';
import { cleanParams, indicatorDef, newIndicator } from './indicatorAdapter';
import { findSymbol } from './market';
import type { MigrationSteps } from './migrate';
import { runMigrations } from './migrate';
import { rangePresetDef } from './range';
import type { ActionResult } from './result';
import { fail, ok } from './result';
import type { DrawingsBySymbol, LayoutSnapshot } from './sanitize';
import {
  DEFAULT_DRAWING_STYLE,
  MAX_DRAWINGS_PER_SYMBOL,
  MAX_INDICATORS,
  MAX_RECENT_SYMBOLS,
  createDefaultSnapshot,
  sanitizeColor,
  sanitizeDrawing,
  sanitizeDrawingStyle,
  sanitizeRecentSymbols,
  sanitizeSnapshot,
} from './sanitize';
import { createSafeStorage, storageKey } from './storage';
import { deepEqual, isRecord, moveItem } from './validate';

/** Number of drawing edits that can be undone. */
export const DRAWING_HISTORY_LIMIT = 50;

const STORAGE_NAME = storageKey('chart');
const VERSION = 1;
/** Shape changes between persisted versions, keyed by the version they upgrade from. None yet. */
const MIGRATIONS: MigrationSteps = {};

const NO_DRAWINGS: Drawing[] = [];
const TOOLS: readonly DrawingTool[] = ['cursor', ...DRAWING_TYPES];

/**
 * A request for the chart to show a preset's time window. The chart component applies it once
 * the bars for the new interval have loaded, then calls `clearRangeRequest(nonce)`. `nonce`
 * increases with every request, so asking for the same preset twice is still a new request.
 */
export interface RangeRequest {
  preset: RangePreset;
  nonce: number;
}

/** Changes accepted by `updateIndicator`. Omitted fields are left alone. */
export interface IndicatorPatch {
  /** Merged over the current parameters, then validated and clamped by the indicator library. */
  params?: Record<string, IndicatorParamValue>;
  /** One CSS colour per colour slot; invalid or missing entries keep the current colour. */
  colors?: readonly string[];
  visible?: boolean;
}

/** Changes accepted by `updateDrawing`. A drawing's id and type cannot change. */
export type DrawingPatch = Partial<Omit<Drawing, 'id' | 'type'>>;

/** The persisted part of the chart state. */
export interface ChartData extends LayoutSnapshot {
  /** Style given to new drawings. */
  drawingStyle: DrawingStyle;
  /** Most recently charted symbols, newest first, at most 8, no repeats. */
  recentSymbols: string[];
}

/** State and actions of `useChartStore`. */
export interface ChartState extends ChartData {
  /** Armed drawing tool; 'cursor' when none. Not persisted. */
  activeTool: DrawingTool;
  /** Id of the selected drawing on the current symbol, or null. Not persisted. */
  selectedDrawingId: string | null;
  /** Pending request to show a preset's window, or null. Not persisted. */
  rangeRequest: RangeRequest | null;
  /** The preset the view currently reflects; null once the user picks an interval by hand. Not persisted. */
  activeRangePreset: RangePreset | null;
  /** Whether `undoDrawings` / `redoDrawings` would do anything. Not persisted. */
  canUndo: boolean;
  canRedo: boolean;

  /**
   * Charts another symbol (case-insensitive lookup, stored canonically). Fails for an unknown
   * symbol. Clears the drawing selection, disarms the tool, moves the symbol to the front of
   * `recentSymbols`, and re-issues the range request when a range preset is active so the new
   * symbol opens on the same window.
   */
  setSymbol(symbol: string): ActionResult;
  /** Picks an interval by hand: clears `activeRangePreset` and any pending range request. Invalid values are ignored. */
  setInterval(interval: Interval): void;
  /** Switches to the preset's interval, marks it active and issues a new `rangeRequest`. Unknown presets are ignored. */
  applyRangePreset(preset: RangePreset): void;
  /** Drops the pending range request. With a `nonce`, only if it is still that request. */
  clearRangeRequest(nonce?: number): void;
  /** Forgets the active preset without touching the interval (call when the user zooms or pans by hand). */
  clearActiveRangePreset(): void;
  setChartType(type: ChartType): void;
  toggleVolume(): void;
  toggleMagnet(): void;
  /** Arms a drawing tool ('cursor' disarms). Arming a tool clears the drawing selection. */
  setActiveTool(tool: DrawingTool): void;
  selectDrawing(id: string | null): void;

  /** Appends an indicator with default settings. Fails beyond MAX_INDICATORS or for an unknown type. */
  addIndicator(type: IndicatorType): ActionResult<{ id: string }>;
  /** Applies a patch to one indicator; parameters are validated by the indicator library. */
  updateIndicator(id: string, patch: IndicatorPatch): ActionResult;
  removeIndicator(id: string): void;
  toggleIndicatorVisible(id: string): void;
  /** Moves the indicator with `id` to position `toIndex` (clamped) in display order. */
  moveIndicator(id: string, toIndex: number): void;

  /**
   * Replaces a symbol's drawings (the chart calls this on every `drawingsChange`).
   *  - Drawings already in the store are kept as they are (same object). New or changed ones are
   *    validated: an entry that cannot be repaired (no id, unknown type, too few points) or that
   *    repeats an earlier id is dropped; one with out-of-range style fields or stray properties
   *    is replaced by a cleaned copy; a valid one keeps its object identity.
   *  - The list is capped at MAX_DRAWINGS_PER_SYMBOL: on overflow the first 200 are kept and the
   *    result is a failure whose message can be shown to the user.
   *  - Fails for an unknown symbol.
   *  - A list identical to the stored one (same drawing objects in the same order) is a no-op and
   *    adds no undo step.
   */
  setDrawings(symbol: string, drawings: readonly Drawing[]): ActionResult;
  /** Patches one drawing. The result is validated (line width clamped to 1..4, points checked). */
  updateDrawing(symbol: string, id: string, patch: DrawingPatch): ActionResult;
  removeDrawing(symbol: string, id: string): void;
  /**
   * Adds `drawing` on top of the others on `symbol`, under a new id (the drawing's own is not
   * used, so a copy never repeats one). On the charted symbol the new drawing becomes the
   * selection. Fails for an unknown symbol, an invalid drawing, or when the symbol is full.
   */
  addDrawing(symbol: string, drawing: Drawing): ActionResult<{ id: string }>;
  /**
   * Moves a drawing in the stacking order (the last drawing of the list is on top). 'forward'
   * and 'backward' pass the next drawing shown on the current interval. Does nothing, and adds
   * no undo step, when the drawing is already as far as it can go.
   */
  moveDrawing(symbol: string, id: string, move: StackMove): void;
  /** Removes every drawing on `symbol`. */
  clearDrawings(symbol: string): void;
  /** Updates the style for new drawings and also restyles the selected drawing, if there is one. */
  setDrawingStyle(patch: Partial<DrawingStyle>): void;
  toggleDrawingsVisible(): void;
  /**
   * Undoes the latest drawing edit on ANY symbol (history is one timeline across symbols).
   * `symbols` lists the symbols whose drawings changed, so the UI can say what was undone.
   */
  undoDrawings(): ActionResult<{ symbols: string[] }>;
  /** Re-applies the edit most recently undone. */
  redoDrawings(): ActionResult<{ symbols: string[] }>;

  /**
   * Replaces the layout-relevant chart state with a (re-validated) snapshot in a single update.
   * Clears the selection, the armed tool, range state and the undo history, and adds the
   * snapshot's symbol to `recentSymbols`. Used when loading a saved layout.
   */
  applySnapshot(snapshot: LayoutSnapshot): void;
}

/* Undo history lives outside the store: it is ephemeral and must never be serialised. */
let past: DrawingsBySymbol[] = [];
let future: DrawingsBySymbol[] = [];
let rangeNonce = 0;

function nextRangeRequest(preset: RangePreset): RangeRequest {
  rangeNonce += 1;
  return { preset, nonce: rangeNonce };
}

function withDrawings(map: DrawingsBySymbol, symbol: string, drawings: Drawing[]): DrawingsBySymbol {
  const next = { ...map };
  if (drawings.length === 0) delete next[symbol];
  else next[symbol] = drawings;
  return next;
}

/**
 * The drawings to store for an incoming list. Objects that are already stored are trusted;
 * everything else goes through `sanitizeDrawing`, keeping the caller's object when it was already
 * clean so the drawing layer's identities survive. Invalid entries and repeated ids are dropped.
 */
function normalizeDrawings(incoming: readonly Drawing[], current: readonly Drawing[]): Drawing[] {
  const stored = new Set(current);
  const ids = new Set<string>();
  const out: Drawing[] = [];
  for (const candidate of incoming) {
    let drawing: Drawing | null = candidate;
    if (!stored.has(candidate)) {
      const clean = sanitizeDrawing(candidate);
      drawing = clean && deepEqual(clean, candidate) ? candidate : clean;
    }
    if (!drawing || ids.has(drawing.id)) continue;
    ids.add(drawing.id);
    out.push(drawing);
  }
  return out;
}

function changedSymbols(a: DrawingsBySymbol, b: DrawingsBySymbol): string[] {
  const keys = new Set([...Object.keys(a), ...Object.keys(b)]);
  return Array.from(keys).filter((key) => a[key] !== b[key]);
}

function withRecent(recent: readonly string[], symbol: string): string[] {
  return [symbol, ...recent.filter((entry) => entry !== symbol)].slice(0, MAX_RECENT_SYMBOLS);
}

/**
 * The layout-relevant fields of a chart state, by reference (no copying). Use `cloneJson` on the
 * result before storing it somewhere that must not change with the chart.
 */
export function snapshotOf(state: LayoutSnapshot): LayoutSnapshot {
  return {
    symbol: state.symbol,
    interval: state.interval,
    chartType: state.chartType,
    showVolume: state.showVolume,
    magnet: state.magnet,
    indicators: state.indicators,
    drawingsBySymbol: state.drawingsBySymbol,
    drawingsVisible: state.drawingsVisible,
  };
}

function defaultData(): ChartData {
  const snapshot = createDefaultSnapshot();
  return { ...snapshot, drawingStyle: { ...DEFAULT_DRAWING_STYLE }, recentSymbols: [snapshot.symbol] };
}

const EPHEMERAL_DEFAULTS = {
  activeTool: 'cursor' as DrawingTool,
  selectedDrawingId: null,
  rangeRequest: null,
  activeRangePreset: null,
  canUndo: false,
  canRedo: false,
};

/**
 * Valid chart data from untrusted storage; every invalid or missing field takes its value from
 * `fallback`. The charted symbol is always present in `recentSymbols` (added at the front if the
 * stored list lacks it).
 */
export function sanitizeChartData(raw: unknown, fallback: ChartData): ChartData {
  const source = isRecord(raw) ? raw : {};
  const snapshot = sanitizeSnapshot(source, snapshotOf(fallback));
  const recent = Array.isArray(source.recentSymbols) ? sanitizeRecentSymbols(source.recentSymbols) : fallback.recentSymbols;
  return {
    ...snapshot,
    drawingStyle: sanitizeDrawingStyle(source.drawingStyle, fallback.drawingStyle),
    recentSymbols: recent.includes(snapshot.symbol) ? recent : withRecent(recent, snapshot.symbol),
  };
}

/** Chart store hook. See `ChartState` for fields and actions. */
export const useChartStore = create<ChartState>()(
  persist(
    (set, get) => {
      /** Records the current drawings as an undo step, then applies `next` (plus `extra`). */
      const commitDrawings = (next: DrawingsBySymbol, extra: Partial<ChartState> = {}): void => {
        past.push(get().drawingsBySymbol);
        if (past.length > DRAWING_HISTORY_LIMIT) past = past.slice(past.length - DRAWING_HISTORY_LIMIT);
        future = [];
        set({ ...extra, drawingsBySymbol: next, canUndo: true, canRedo: false });
      };

      const travel = (from: DrawingsBySymbol[], to: DrawingsBySymbol[], nothing: string): ActionResult<{ symbols: string[] }> => {
        const target = from.pop();
        if (!target) return fail(nothing);
        const state = get();
        to.push(state.drawingsBySymbol);
        const stillSelected =
          state.selectedDrawingId !== null &&
          (target[state.symbol] ?? NO_DRAWINGS).some((drawing) => drawing.id === state.selectedDrawingId);
        set({
          drawingsBySymbol: target,
          selectedDrawingId: stillSelected ? state.selectedDrawingId : null,
          canUndo: past.length > 0,
          canRedo: future.length > 0,
        });
        return ok({ symbols: changedSymbols(state.drawingsBySymbol, target) });
      };

      return {
        ...defaultData(),
        ...EPHEMERAL_DEFAULTS,

        setSymbol(symbol) {
          const info = findSymbol(symbol);
          if (!info) {
            return fail(
              typeof symbol === 'string' && symbol.trim() !== ''
                ? `"${symbol.trim()}" is not a known symbol.`
                : 'Choose a symbol.',
            );
          }
          const state = get();
          if (state.symbol === info.symbol && state.recentSymbols[0] === info.symbol) return ok();
          set({
            symbol: info.symbol,
            recentSymbols: withRecent(state.recentSymbols, info.symbol),
            selectedDrawingId: null,
            activeTool: 'cursor',
            rangeRequest:
              state.symbol !== info.symbol && state.activeRangePreset
                ? nextRangeRequest(state.activeRangePreset)
                : state.rangeRequest,
          });
          return ok();
        },

        setInterval(interval) {
          if (!INTERVALS.includes(interval)) return;
          const state = get();
          if (state.interval === interval && state.activeRangePreset === null && state.rangeRequest === null) return;
          set({ interval, activeRangePreset: null, rangeRequest: null });
        },

        applyRangePreset(preset) {
          const def = rangePresetDef(preset);
          if (!def) return;
          set({ interval: def.interval, activeRangePreset: def.id, rangeRequest: nextRangeRequest(def.id) });
        },

        clearRangeRequest(nonce) {
          const pending = get().rangeRequest;
          if (!pending || (nonce !== undefined && pending.nonce !== nonce)) return;
          set({ rangeRequest: null });
        },

        clearActiveRangePreset() {
          if (get().activeRangePreset !== null) set({ activeRangePreset: null });
        },

        setChartType(type) {
          if (CHART_TYPES.includes(type) && get().chartType !== type) set({ chartType: type });
        },

        toggleVolume() {
          set({ showVolume: !get().showVolume });
        },

        toggleMagnet() {
          set({ magnet: !get().magnet });
        },

        setActiveTool(tool) {
          if (!TOOLS.includes(tool)) return;
          const state = get();
          if (state.activeTool === tool) return;
          set({ activeTool: tool, selectedDrawingId: tool === 'cursor' ? state.selectedDrawingId : null });
        },

        selectDrawing(id) {
          const next = typeof id === 'string' && id !== '' ? id : null;
          if (get().selectedDrawingId !== next) set({ selectedDrawingId: next });
        },

        addIndicator(type) {
          const { indicators } = get();
          if (indicators.length >= MAX_INDICATORS) {
            return fail(`A chart can show up to ${MAX_INDICATORS} indicators. Remove one to add another.`);
          }
          const instance = newIndicator(type, indicators);
          if (!instance) return fail('That indicator is not available.');
          set({ indicators: [...indicators, instance] });
          return ok({ id: instance.id });
        },

        updateIndicator(id, patch) {
          const { indicators } = get();
          const current = indicators.find((instance) => instance.id === id);
          if (!current) return fail('That indicator is no longer on the chart.');
          const def = indicatorDef(current.type);
          if (!def) return fail('That indicator is not available.');
          const next: IndicatorInstance = { ...current };
          // A patch built from form state can be anything at runtime; a non-object changes nothing.
          const changes: Record<string, unknown> = isRecord(patch) ? patch : {};
          if (isRecord(changes.params)) next.params = cleanParams(def.type, { ...current.params, ...changes.params });
          if (Array.isArray(changes.colors)) {
            const colors: readonly unknown[] = changes.colors;
            next.colors = def.colorSlots.map((_, slot) => sanitizeColor(colors[slot], current.colors[slot] ?? DEFAULT_DRAWING_STYLE.color));
          }
          if (typeof changes.visible === 'boolean') next.visible = changes.visible;
          if (deepEqual(current, next)) return ok();
          set({ indicators: indicators.map((instance) => (instance.id === id ? next : instance)) });
          return ok();
        },

        removeIndicator(id) {
          const { indicators } = get();
          if (indicators.some((instance) => instance.id === id)) {
            set({ indicators: indicators.filter((instance) => instance.id !== id) });
          }
        },

        toggleIndicatorVisible(id) {
          const { indicators } = get();
          if (!indicators.some((instance) => instance.id === id)) return;
          set({
            indicators: indicators.map((instance) =>
              instance.id === id ? { ...instance, visible: !instance.visible } : instance,
            ),
          });
        },

        moveIndicator(id, toIndex) {
          const { indicators } = get();
          const moved = moveItem(indicators, indicators.findIndex((instance) => instance.id === id), toIndex);
          if (moved !== indicators) set({ indicators: [...moved] });
        },

        setDrawings(symbol, drawings) {
          const info = findSymbol(symbol);
          if (!info || !Array.isArray(drawings)) return fail('Drawings can only be saved for a known symbol.');
          const state = get();
          const current = state.drawingsBySymbol[info.symbol] ?? NO_DRAWINGS;
          const valid = normalizeDrawings(drawings, current);
          const overflow = valid.length > MAX_DRAWINGS_PER_SYMBOL;
          const next = overflow ? valid.slice(0, MAX_DRAWINGS_PER_SYMBOL) : valid;
          const unchanged = next.length === current.length && next.every((drawing, index) => drawing === current[index]);
          if (!unchanged) {
            const selectionGone =
              info.symbol === state.symbol &&
              state.selectedDrawingId !== null &&
              !next.some((drawing) => drawing.id === state.selectedDrawingId);
            commitDrawings(
              withDrawings(state.drawingsBySymbol, info.symbol, next),
              selectionGone ? { selectedDrawingId: null } : {},
            );
          }
          return overflow
            ? fail(`A chart can hold up to ${MAX_DRAWINGS_PER_SYMBOL} drawings per symbol. Remove some to add more.`)
            : ok();
        },

        updateDrawing(symbol, id, patch) {
          const info = findSymbol(symbol);
          const state = get();
          const current = info ? state.drawingsBySymbol[info.symbol] : undefined;
          const existing = current?.find((drawing) => drawing.id === id);
          if (!info || !current || !existing) return fail('That drawing no longer exists.');
          const candidate: Record<string, unknown> = { ...existing, ...(isRecord(patch) ? patch : {}), id: existing.id, type: existing.type };
          if (candidate.locked !== true) delete candidate.locked;
          const next = sanitizeDrawing(candidate);
          if (!next) return fail('That change would make the drawing invalid.');
          if (deepEqual(existing, next)) return ok();
          commitDrawings(
            withDrawings(state.drawingsBySymbol, info.symbol, current.map((drawing) => (drawing.id === id ? next : drawing))),
          );
          return ok();
        },

        removeDrawing(symbol, id) {
          const info = findSymbol(symbol);
          const state = get();
          const current = info ? state.drawingsBySymbol[info.symbol] : undefined;
          if (!info || !current || !current.some((drawing) => drawing.id === id)) return;
          commitDrawings(
            withDrawings(state.drawingsBySymbol, info.symbol, current.filter((drawing) => drawing.id !== id)),
            state.selectedDrawingId === id ? { selectedDrawingId: null } : {},
          );
        },

        addDrawing(symbol, drawing) {
          const info = findSymbol(symbol);
          if (!info) return fail('Drawings can only be saved for a known symbol.');
          const state = get();
          const current = state.drawingsBySymbol[info.symbol] ?? NO_DRAWINGS;
          if (current.length >= MAX_DRAWINGS_PER_SYMBOL) {
            return fail(`A chart can hold up to ${MAX_DRAWINGS_PER_SYMBOL} drawings per symbol. Remove some to add more.`);
          }
          const clean = sanitizeDrawing({ ...drawing, id: uid('drw') });
          if (!clean) return fail('That drawing is not valid.');
          commitDrawings(
            withDrawings(state.drawingsBySymbol, info.symbol, [...current, clean]),
            info.symbol === state.symbol ? { selectedDrawingId: clean.id } : {},
          );
          return ok({ id: clean.id });
        },

        moveDrawing(symbol, id, move) {
          const info = findSymbol(symbol);
          const state = get();
          const current = info ? state.drawingsBySymbol[info.symbol] : undefined;
          if (!info || !current) return;
          const next = moveInStack(current, id, move, state.interval);
          if (next) commitDrawings(withDrawings(state.drawingsBySymbol, info.symbol, next));
        },

        clearDrawings(symbol) {
          const info = findSymbol(symbol);
          const state = get();
          if (!info || !state.drawingsBySymbol[info.symbol]) return;
          commitDrawings(
            withDrawings(state.drawingsBySymbol, info.symbol, []),
            info.symbol === state.symbol ? { selectedDrawingId: null } : {},
          );
        },

        setDrawingStyle(patch) {
          const state = get();
          const drawingStyle = sanitizeDrawingStyle({ ...state.drawingStyle, ...(isRecord(patch) ? patch : {}) }, state.drawingStyle);
          const current = state.drawingsBySymbol[state.symbol];
          const selected = current?.find((drawing) => drawing.id === state.selectedDrawingId);
          if (current && selected) {
            const restyled: Drawing = { ...selected, ...drawingStyle };
            if (!deepEqual(selected, restyled)) {
              commitDrawings(
                withDrawings(state.drawingsBySymbol, state.symbol, current.map((drawing) => (drawing === selected ? restyled : drawing))),
                { drawingStyle },
              );
              return;
            }
          }
          if (!deepEqual(drawingStyle, state.drawingStyle)) set({ drawingStyle });
        },

        toggleDrawingsVisible() {
          set({ drawingsVisible: !get().drawingsVisible });
        },

        undoDrawings() {
          return travel(past, future, 'There is nothing to undo.');
        },

        redoDrawings() {
          return travel(future, past, 'There is nothing to redo.');
        },

        applySnapshot(snapshot) {
          const state = get();
          const next = sanitizeSnapshot(snapshot, snapshotOf(state));
          past = [];
          future = [];
          set({ ...next, ...EPHEMERAL_DEFAULTS, recentSymbols: withRecent(state.recentSymbols, next.symbol) });
        },
      };
    },
    {
      name: STORAGE_NAME,
      version: VERSION,
      storage: createSafeStorage<ChartData>(),
      partialize: (state): ChartData => ({
        ...snapshotOf(state),
        drawingStyle: state.drawingStyle,
        recentSymbols: state.recentSymbols,
      }),
      migrate: (persisted, version) => runMigrations(persisted, version, VERSION, MIGRATIONS) as ChartData,
      merge: (persisted, current) => ({ ...current, ...sanitizeChartData(persisted, current) }),
    },
  ),
);

/** Drawings of the charted symbol. Stable reference (also when empty) until they change. */
export function selectDrawings(state: Pick<ChartState, 'symbol' | 'drawingsBySymbol'>): Drawing[] {
  return state.drawingsBySymbol[state.symbol] ?? NO_DRAWINGS;
}

/** The selected drawing on the charted symbol, or null. */
export function selectSelectedDrawing(
  state: Pick<ChartState, 'symbol' | 'drawingsBySymbol' | 'selectedDrawingId'>,
): Drawing | null {
  if (state.selectedDrawingId === null) return null;
  return selectDrawings(state).find((drawing) => drawing.id === state.selectedDrawingId) ?? null;
}

/**
 * Writes the chart's persisted fields to storage now, without changing state or notifying
 * subscribers.
 *
 * The chart store normally writes only when it changes, so on a first run (or after
 * `resetAllData`) nothing is stored and the default indicators get fresh ids on every load. A
 * saved layout records those ids; the layout store therefore calls this whenever it saves the
 * chart into a layout, so that the chart and the layout it is attached to are always stored
 * together and still match after a reload.
 */
export function persistChartStore(): void {
  // An identity update changes nothing and notifies nobody, but the persist middleware writes after every `setState`.
  useChartStore.setState((state) => state);
}

/**
 * Restores first-run chart state (with freshly created default indicators) and empties the undo
 * history. Used by `resetAllData` and by tests.
 */
export function resetChartStore(): void {
  past = [];
  future = [];
  useChartStore.setState({ ...defaultData(), ...EPHEMERAL_DEFAULTS });
}
