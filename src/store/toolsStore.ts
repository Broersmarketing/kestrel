/**
 * Pointer and toolbar preferences: how the pointer looks over the chart (cursor mode), which tools
 * are favourites, the floating favourites bar (shown or not, and where it was dragged to), and
 * the two drawing modes of the rail (stay in drawing mode, lock all drawings).
 *
 * These are personal preferences, not part of a chart layout, so saved layouts do not carry them.
 * Persisted under `kestrel:tools`.
 */
import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import type { DrawingToolGroup, DrawingType } from '../chart/drawings/types';
import { DRAWING_TOOL_GROUPS, DRAWING_TOOL_META, DRAWING_TYPES } from '../chart/drawings/types';
import type { CursorMode } from '../chart/types';
import { CURSOR_MODES } from '../chart/types';
import type { MigrationSteps } from './migrate';
import { runMigrations } from './migrate';
import { createSafeStorage, storageKey } from './storage';
import { asBoolean, isRecord, oneOf } from './validate';

/** A tool that can be a favourite: a drawing tool, or a cursor mode as `cursor.<mode>`. */
export type FavoriteId = DrawingType | `cursor.${CursorMode}`;

/** Every favourite id, in the order the favourites bar shows them. */
export const FAVORITE_IDS: readonly FavoriteId[] = [
  ...CURSOR_MODES.map((mode) => `cursor.${mode}` as const),
  ...DRAWING_TYPES,
];

/** Favourites on first run. */
export const DEFAULT_FAVORITES: readonly FavoriteId[] = ['cursor.cross', 'trendline', 'hline', 'hray', 'rect', 'fib'];

/** Where the favourites bar sits, in CSS px from the top-left of the chart area. */
export interface BarPosition {
  x: number;
  y: number;
}

interface ToolsPreferences {
  cursorMode: CursorMode;
  /** Kept in FAVORITE_IDS order, no repeats. */
  favorites: FavoriteId[];
  favoritesBarOpen: boolean;
  /** Null until the bar is dragged: it then sits at its default spot (top centre). */
  favoritesBarPosition: BarPosition | null;
  /**
   * Null until the toolbar of the selected drawing is dragged: it then stays at that spot for
   * every drawing, instead of its default spot (top right, moving out of the way while drawing).
   */
  drawingToolbarPosition: BarPosition | null;
  /** The tool each rail group shows: the one last used from that group. */
  groupTools: Record<DrawingToolGroup, DrawingType>;
  /** Stay in drawing mode: a finished drawing leaves its tool armed for the next one. */
  keepDrawing: boolean;
  /** Lock all drawings: none can be moved or reshaped until this is switched off. */
  lockAllDrawings: boolean;
}

/** State and actions of `useToolsStore`. */
export interface ToolsState extends ToolsPreferences {
  setCursorMode(mode: CursorMode): void;
  /** Adds or removes a favourite. */
  toggleFavorite(id: FavoriteId): void;
  setFavoritesBarOpen(open: boolean): void;
  toggleFavoritesBar(): void;
  /** Null puts the bar back at its default spot. Non-finite values are ignored. */
  setFavoritesBarPosition(position: BarPosition | null): void;
  /** Null puts the drawing toolbar back at its default spot. Non-finite values are ignored. */
  setDrawingToolbarPosition(position: BarPosition | null): void;
  /** Makes `type` the tool its rail group shows. View tools belong to no group and are ignored. */
  rememberGroupTool(type: DrawingType): void;
  toggleKeepDrawing(): void;
  toggleLockAllDrawings(): void;
}

const STORAGE_NAME = storageKey('tools');
const VERSION = 1;
const MIGRATIONS: MigrationSteps = {};

/** First tool of each group, the one a group shows on first run. */
export const DEFAULT_GROUP_TOOLS = Object.fromEntries(
  DRAWING_TOOL_GROUPS.map((group) => [group, DRAWING_TYPES.find((type) => DRAWING_TOOL_META[type].group === group)]),
) as Record<DrawingToolGroup, DrawingType>;

const DEFAULT_PREFERENCES: ToolsPreferences = {
  cursorMode: 'cross',
  favorites: [...DEFAULT_FAVORITES],
  favoritesBarOpen: true,
  favoritesBarPosition: null,
  drawingToolbarPosition: null,
  groupTools: { ...DEFAULT_GROUP_TOOLS },
  keepDrawing: false,
  lockAllDrawings: false,
};

function sanitizeGroupTools(raw: unknown, fallback: Record<DrawingToolGroup, DrawingType>): Record<DrawingToolGroup, DrawingType> {
  const source = isRecord(raw) ? raw : {};
  const out = { ...fallback };
  for (const group of DRAWING_TOOL_GROUPS) {
    const value = source[group];
    if (typeof value === 'string' && (DRAWING_TYPES as readonly string[]).includes(value) && DRAWING_TOOL_META[value as DrawingType].group === group) {
      out[group] = value as DrawingType;
    }
  }
  return out;
}

function orderFavorites(ids: readonly unknown[]): FavoriteId[] {
  return FAVORITE_IDS.filter((id) => ids.includes(id));
}

function sanitizePosition(raw: unknown): BarPosition | null {
  if (!isRecord(raw)) return null;
  const { x, y } = raw;
  if (typeof x !== 'number' || typeof y !== 'number' || !Number.isFinite(x) || !Number.isFinite(y)) return null;
  return { x: Math.round(x), y: Math.round(y) };
}

/** Repairs persisted preferences: unknown modes and ids are dropped, bad values fall back. */
export function sanitizeToolsPreferences(raw: unknown, fallback: ToolsPreferences = DEFAULT_PREFERENCES): ToolsPreferences {
  const source = isRecord(raw) ? raw : {};
  return {
    cursorMode: oneOf(source.cursorMode, CURSOR_MODES, fallback.cursorMode),
    favorites: Array.isArray(source.favorites) ? orderFavorites(source.favorites) : [...fallback.favorites],
    favoritesBarOpen: asBoolean(source.favoritesBarOpen, fallback.favoritesBarOpen),
    favoritesBarPosition: source.favoritesBarPosition === undefined ? fallback.favoritesBarPosition : sanitizePosition(source.favoritesBarPosition),
    drawingToolbarPosition: source.drawingToolbarPosition === undefined ? fallback.drawingToolbarPosition : sanitizePosition(source.drawingToolbarPosition),
    groupTools: sanitizeGroupTools(source.groupTools, fallback.groupTools),
    keepDrawing: asBoolean(source.keepDrawing, fallback.keepDrawing),
    lockAllDrawings: asBoolean(source.lockAllDrawings, fallback.lockAllDrawings),
  };
}

/** Pointer and toolbar preferences store. See `ToolsState`. */
export const useToolsStore = create<ToolsState>()(
  persist(
    (set, get) => ({
      ...DEFAULT_PREFERENCES,
      favorites: [...DEFAULT_PREFERENCES.favorites],

      setCursorMode(mode) {
        if (CURSOR_MODES.includes(mode) && get().cursorMode !== mode) set({ cursorMode: mode });
      },
      toggleFavorite(id) {
        if (!FAVORITE_IDS.includes(id)) return;
        const current = get().favorites;
        const next = current.includes(id) ? current.filter((f) => f !== id) : orderFavorites([...current, id]);
        set({ favorites: next });
      },
      setFavoritesBarOpen(open) {
        if (get().favoritesBarOpen !== Boolean(open)) set({ favoritesBarOpen: Boolean(open) });
      },
      toggleFavoritesBar() {
        set({ favoritesBarOpen: !get().favoritesBarOpen });
      },
      setFavoritesBarPosition(position) {
        if (position === null) {
          set({ favoritesBarPosition: null });
          return;
        }
        const clean = sanitizePosition(position);
        if (clean) set({ favoritesBarPosition: clean });
      },
      setDrawingToolbarPosition(position) {
        if (position === null) {
          if (get().drawingToolbarPosition !== null) set({ drawingToolbarPosition: null });
          return;
        }
        const clean = sanitizePosition(position);
        if (clean) set({ drawingToolbarPosition: clean });
      },
      rememberGroupTool(type) {
        const group = DRAWING_TOOL_META[type]?.group;
        if (!group || get().groupTools[group] === type) return;
        set({ groupTools: { ...get().groupTools, [group]: type } });
      },
      toggleKeepDrawing() {
        set({ keepDrawing: !get().keepDrawing });
      },
      toggleLockAllDrawings() {
        set({ lockAllDrawings: !get().lockAllDrawings });
      },
    }),
    {
      name: STORAGE_NAME,
      version: VERSION,
      storage: createSafeStorage<ToolsPreferences>(),
      partialize: (state): ToolsPreferences => ({
        cursorMode: state.cursorMode,
        favorites: state.favorites,
        favoritesBarOpen: state.favoritesBarOpen,
        favoritesBarPosition: state.favoritesBarPosition,
        drawingToolbarPosition: state.drawingToolbarPosition,
        groupTools: state.groupTools,
        keepDrawing: state.keepDrawing,
        lockAllDrawings: state.lockAllDrawings,
      }),
      migrate: (persisted, version) => runMigrations(persisted, version, VERSION, MIGRATIONS) as ToolsPreferences,
      merge: (persisted, current) => ({ ...current, ...sanitizeToolsPreferences(persisted, current) }),
    },
  ),
);

/** Back to first-run preferences. */
export function resetToolsStore(): void {
  useToolsStore.setState({ ...DEFAULT_PREFERENCES, favorites: [...DEFAULT_PREFERENCES.favorites], groupTools: { ...DEFAULT_GROUP_TOOLS } });
}
