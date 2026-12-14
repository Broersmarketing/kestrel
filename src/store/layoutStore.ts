/**
 * Saved chart layouts: named snapshots of the chart state that can be loaded back later.
 *
 * Persisted under `kestrel:layouts`. A snapshot is deep-cloned plain JSON, so later chart edits
 * never leak into a saved layout, and it is re-validated both when read from storage and when
 * loaded onto the chart.
 */
import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import { uid } from '../lib/id';
import { persistChartStore, snapshotOf, useChartStore } from './chartStore';
import type { MigrationSteps } from './migrate';
import { runMigrations } from './migrate';
import type { ActionResult } from './result';
import { fail, ok } from './result';
import type { LayoutSnapshot } from './sanitize';
import { createDefaultSnapshot, sanitizeSnapshot } from './sanitize';
import { createSafeStorage, storageKey } from './storage';
import { asFiniteNumber, cloneJson, copyName, deepEqual, isRecord, repairName, validateName } from './validate';

/** Most layouts a user can save. */
export const MAX_LAYOUTS = 30;

const STORAGE_NAME = storageKey('layouts');
const VERSION = 1;
/** Shape changes between persisted versions, keyed by the version they upgrade from. None yet. */
const MIGRATIONS: MigrationSteps = {};

/** A saved layout. */
export interface SavedLayout {
  id: string;
  name: string;
  /** Unix ms. */
  createdAt: number;
  /** Unix ms of the last save (or rename). */
  updatedAt: number;
  snapshot: LayoutSnapshot;
}

interface LayoutData {
  /** In creation order. */
  layouts: SavedLayout[];
  /** The layout the chart was last saved to or loaded from; null for an unsaved chart. */
  activeLayoutId: string | null;
}

/** State and actions of `useLayoutStore`. */
export interface LayoutState extends LayoutData {
  /**
   * Saves the current chart as a new layout and makes it active. The name is trimmed, must be
   * 1-32 characters and unique ignoring case; at most MAX_LAYOUTS layouts can exist. The chart
   * itself is written to storage at the same time, so the two still match after a reload even
   * if the chart had never been changed (and therefore never stored) before.
   */
  saveLayoutAs(name: string): ActionResult<{ id: string }>;
  /** Overwrites the active layout with the current chart. Fails when no layout is active. */
  saveActiveLayout(): ActionResult;
  /**
   * Applies a layout's snapshot to the chart store in one update (re-validated against the
   * current instrument and indicator registries) and makes the layout active. The chart's undo
   * history is cleared.
   */
  loadLayout(id: string): ActionResult;
  /** Renames a layout (same name rules; changing only the case of its own name is allowed). */
  renameLayout(id: string, name: string): ActionResult;
  /** Deletes a layout. Deleting the active one leaves the chart as it is, with no active layout. */
  deleteLayout(id: string): ActionResult;
  /** Copies a layout as '<name> copy'. The active layout does not change. */
  duplicateLayout(id: string): ActionResult<{ id: string }>;
  /** Forgets the active layout without changing the chart ("new unsaved layout"). */
  detachLayout(): void;
}

/**
 * A deep-cloned snapshot of the current chart state, safe to store. Changing the chart
 * afterwards does not affect it.
 */
export function captureSnapshot(): LayoutSnapshot {
  return cloneJson(snapshotOf(useChartStore.getState()));
}

/**
 * Valid layout data from untrusted storage: entries without an object snapshot are dropped, ids
 * and names are made unique, timestamps repaired, snapshots re-validated field by field, and the
 * list capped at MAX_LAYOUTS. `activeLayoutId` must name a surviving layout, else it is null.
 */
export function sanitizeLayouts(raw: unknown): LayoutData {
  if (!isRecord(raw) || !Array.isArray(raw.layouts)) return { layouts: [], activeLayoutId: null };
  const layouts: SavedLayout[] = [];
  const ids = new Set<string>();
  let fallback: LayoutSnapshot | null = null;
  for (const candidate of raw.layouts) {
    if (layouts.length >= MAX_LAYOUTS) break;
    if (!isRecord(candidate) || !isRecord(candidate.snapshot)) continue;
    let id = typeof candidate.id === 'string' && candidate.id !== '' && candidate.id.length <= 64 ? candidate.id : '';
    while (id === '' || ids.has(id)) id = uid('lay');
    ids.add(id);
    fallback ??= createDefaultSnapshot();
    const createdAt = Math.max(0, asFiniteNumber(candidate.createdAt, 0));
    layouts.push({
      id,
      name: repairName(candidate.name, layouts.map((entry) => entry.name), 'Layout'),
      createdAt,
      updatedAt: Math.max(createdAt, asFiniteNumber(candidate.updatedAt, createdAt)),
      snapshot: sanitizeSnapshot(candidate.snapshot, fallback),
    });
  }
  const activeLayoutId =
    typeof raw.activeLayoutId === 'string' && ids.has(raw.activeLayoutId) ? raw.activeLayoutId : null;
  return { layouts, activeLayoutId };
}

function otherNames(layouts: readonly SavedLayout[], exceptId?: string): string[] {
  return layouts.filter((entry) => entry.id !== exceptId).map((entry) => entry.name);
}

/** Saved-layout store hook. See `LayoutState` for the actions. */
export const useLayoutStore = create<LayoutState>()(
  persist(
    (set, get) => ({
      layouts: [],
      activeLayoutId: null,

      saveLayoutAs(name) {
        const { layouts } = get();
        if (layouts.length >= MAX_LAYOUTS) {
          return fail(`You can save up to ${MAX_LAYOUTS} layouts. Delete one to save another.`);
        }
        const checked = validateName(name, otherNames(layouts), 'Layout');
        if (!checked.ok) return checked;
        const now = Date.now();
        const layout: SavedLayout = { id: uid('lay'), name: checked.name, createdAt: now, updatedAt: now, snapshot: captureSnapshot() };
        set({ layouts: [...layouts, layout], activeLayoutId: layout.id });
        // Store the chart alongside the layout that now describes it (see `persistChartStore`).
        persistChartStore();
        return ok({ id: layout.id });
      },

      saveActiveLayout() {
        const { layouts, activeLayoutId } = get();
        if (activeLayoutId === null || !layouts.some((entry) => entry.id === activeLayoutId)) {
          return fail('There is no active layout to save. Use "Save as" to create one.');
        }
        const snapshot = captureSnapshot();
        const updatedAt = Date.now();
        set({ layouts: layouts.map((entry) => (entry.id === activeLayoutId ? { ...entry, snapshot, updatedAt } : entry)) });
        persistChartStore();
        return ok();
      },

      loadLayout(id) {
        const layout = get().layouts.find((entry) => entry.id === id);
        if (!layout) return fail('That layout no longer exists.');
        useChartStore.getState().applySnapshot(cloneJson(layout.snapshot));
        set({ activeLayoutId: id });
        return ok();
      },

      renameLayout(id, name) {
        const { layouts } = get();
        if (!layouts.some((entry) => entry.id === id)) return fail('That layout no longer exists.');
        const checked = validateName(name, otherNames(layouts, id), 'Layout');
        if (!checked.ok) return checked;
        const updatedAt = Date.now();
        set({ layouts: layouts.map((entry) => (entry.id === id ? { ...entry, name: checked.name, updatedAt } : entry)) });
        return ok();
      },

      deleteLayout(id) {
        const { layouts, activeLayoutId } = get();
        if (!layouts.some((entry) => entry.id === id)) return fail('That layout no longer exists.');
        set({
          layouts: layouts.filter((entry) => entry.id !== id),
          activeLayoutId: activeLayoutId === id ? null : activeLayoutId,
        });
        return ok();
      },

      duplicateLayout(id) {
        const { layouts } = get();
        const index = layouts.findIndex((entry) => entry.id === id);
        if (index === -1) return fail('That layout no longer exists.');
        if (layouts.length >= MAX_LAYOUTS) {
          return fail(`You can save up to ${MAX_LAYOUTS} layouts. Delete one to save another.`);
        }
        const source = layouts[index];
        const now = Date.now();
        const copy: SavedLayout = {
          id: uid('lay'),
          name: copyName(source.name, otherNames(layouts)),
          createdAt: now,
          updatedAt: now,
          snapshot: cloneJson(source.snapshot),
        };
        const next = layouts.slice();
        next.splice(index + 1, 0, copy);
        set({ layouts: next });
        return ok({ id: copy.id });
      },

      detachLayout() {
        if (get().activeLayoutId !== null) set({ activeLayoutId: null });
      },
    }),
    {
      name: STORAGE_NAME,
      version: VERSION,
      storage: createSafeStorage<LayoutData>(),
      partialize: (state): LayoutData => ({ layouts: state.layouts, activeLayoutId: state.activeLayoutId }),
      migrate: (persisted, version) => runMigrations(persisted, version, VERSION, MIGRATIONS) as LayoutData,
      merge: (persisted, current) => ({ ...current, ...sanitizeLayouts(persisted) }),
    },
  ),
);

/** The active layout, or null for an unsaved chart. Stable reference while that layout is unchanged. */
export function selectActiveLayout(state: Pick<LayoutState, 'layouts' | 'activeLayoutId'>): SavedLayout | null {
  if (state.activeLayoutId === null) return null;
  return state.layouts.find((entry) => entry.id === state.activeLayoutId) ?? null;
}

const SNAPSHOT_KEYS: readonly (keyof LayoutSnapshot)[] = [
  'symbol',
  'interval',
  'chartType',
  'showVolume',
  'magnet',
  'indicators',
  'drawingsBySymbol',
  'drawingsVisible',
];

/** True when two snapshots describe the same chart (structural comparison; key order is irrelevant). */
export function snapshotsEqual(a: LayoutSnapshot, b: LayoutSnapshot): boolean {
  return SNAPSHOT_KEYS.every((key) => a[key] === b[key] || deepEqual(a[key], b[key]));
}

/**
 * Creates a memoised dirty check. The returned function says whether `chart` differs from
 * `saved`; it remembers its last answer and recomputes only when one of the eight
 * layout-relevant chart fields or the saved snapshot changes identity, so unrelated chart
 * updates (arming a tool, selecting a drawing, a range request) cost eight reference comparisons.
 */
export function createDirtyCheck(): (chart: LayoutSnapshot, saved: LayoutSnapshot) => boolean {
  let lastChart: LayoutSnapshot | null = null;
  let lastSaved: LayoutSnapshot | null = null;
  let lastResult = false;
  return (chart, saved) => {
    const previous = lastChart;
    if (previous && lastSaved === saved && SNAPSHOT_KEYS.every((key) => previous[key] === chart[key])) {
      return lastResult;
    }
    lastChart = snapshotOf(chart);
    lastSaved = saved;
    lastResult = !snapshotsEqual(chart, saved);
    return lastResult;
  };
}

const sharedDirtyCheck = createDirtyCheck();

/**
 * Whether the chart has unsaved changes relative to the active layout. False when no layout is
 * active (there is nothing to be "unsaved" against). Not a hook: reads both stores directly.
 */
export function isLayoutDirty(): boolean {
  const active = selectActiveLayout(useLayoutStore.getState());
  return active ? sharedDirtyCheck(useChartStore.getState(), active.snapshot) : false;
}

/**
 * Hook: true when the current chart differs from the active layout's snapshot, false when they
 * match or when no layout is active. The comparison is structural and memoised (see
 * `createDirtyCheck`), and the component re-renders only when the boolean flips.
 */
export function useLayoutDirty(): boolean {
  const saved = useLayoutStore((state) => selectActiveLayout(state)?.snapshot ?? null);
  return useChartStore((state) => (saved ? sharedDirtyCheck(state, saved) : false));
}

/** Removes every saved layout. Used by `resetAllData` and by tests. */
export function resetLayoutStore(): void {
  useLayoutStore.setState({ layouts: [], activeLayoutId: null });
}
