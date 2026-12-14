/**
 * Interface state: theme and palette, which panels and tabs are open, dialog flags and the order
 * ticket prefill.
 *
 * Preferences and panel layout are persisted under `kestrel:ui`. Dialog flags, the phone view and
 * the ticket prefill are ephemeral and always start closed / empty.
 */
import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import type { MigrationSteps } from './migrate';
import { runMigrations } from './migrate';
import { createSafeStorage, storageKey } from './storage';
import type { OrderSide, OrderType } from './trading/types';
import { ORDER_SIDES, ORDER_TYPES } from './trading/types';
import { asBoolean, clamp, isRecord, oneOf } from './validate';

/** The user's theme choice; 'system' follows the operating system. */
export type ThemePreference = 'dark' | 'light' | 'system';
/** Up/down colour pair: 'classic', or 'cb' for the colour-blind-safe pair. */
export type PaletteId = 'classic' | 'cb';
/** Tabs of the side panel. */
export type SidebarTab = 'watchlist' | 'details';
/** Tabs of the trading panel under the chart. */
export type BottomPanelTab = 'ticket' | 'positions' | 'orders' | 'history';
/** The single view a phone shows at a time. */
export type MobileView = 'chart' | 'watchlist' | 'details' | 'trade';
/** Dialogs the shell can open. Each has a matching `<name>Open` flag in the store. */
export type DialogName = 'symbolSearch' | 'indicators' | 'layouts' | 'shortcuts' | 'settings' | 'alerts' | 'compare' | 'chartSettings' | 'quickSearch';

/** Every theme preference, in the order the settings dialog offers them. */
export const THEME_PREFERENCES: readonly ThemePreference[] = ['dark', 'light', 'system'];
/** Every palette id. */
export const PALETTE_IDS: readonly PaletteId[] = ['classic', 'cb'];
/** Side panel tabs, in display order. */
export const SIDEBAR_TABS: readonly SidebarTab[] = ['watchlist', 'details'];
/** Trading panel tabs, in display order. */
export const BOTTOM_PANEL_TABS: readonly BottomPanelTab[] = ['ticket', 'positions', 'orders', 'history'];
/** Phone views, in the order of the bottom navigation. */
export const MOBILE_VIEWS: readonly MobileView[] = ['chart', 'watchlist', 'details', 'trade'];
/** Every dialog name. */
export const DIALOG_NAMES: readonly DialogName[] = ['symbolSearch', 'indicators', 'layouts', 'shortcuts', 'settings', 'alerts', 'compare', 'chartSettings', 'quickSearch'];

/** Display labels for the trading panel tabs. */
export const BOTTOM_PANEL_TAB_LABELS: Record<BottomPanelTab, string> = {
  ticket: 'Order ticket',
  positions: 'Positions',
  orders: 'Orders',
  history: 'History',
};

/** Smallest trading panel height, in CSS px. */
export const BOTTOM_PANEL_MIN_HEIGHT = 160;
/** Largest trading panel height, in CSS px. */
export const BOTTOM_PANEL_MAX_HEIGHT = 720;
/** Trading panel height on first run, in CSS px. */
export const BOTTOM_PANEL_DEFAULT_HEIGHT = 280;

/**
 * Values to put into the order ticket (from a chart click, the details panel or a position row).
 * Omitted fields leave the ticket's current value alone.
 */
export interface OrderTicketPrefill {
  symbol?: string;
  side?: OrderSide;
  type?: OrderType;
  /** Limit or stop price, depending on `type`. */
  price?: number;
  qty?: number;
}

interface UiPreferences {
  theme: ThemePreference;
  palette: PaletteId;
  sidebarOpen: boolean;
  sidebarTab: SidebarTab;
  bottomPanelOpen: boolean;
  bottomPanelTab: BottomPanelTab;
  /** Always within BOTTOM_PANEL_MIN_HEIGHT..BOTTOM_PANEL_MAX_HEIGHT. */
  bottomPanelHeight: number;
}

type DialogFlags = Record<`${DialogName}Open`, boolean>;

/** State and actions of `useUiStore`. */
export interface UiState extends UiPreferences, DialogFlags {
  /** Phone-only: which view is showing. Not persisted. */
  mobileView: MobileView;
  /** Pending ticket prefill, or null. A new object for every request. Not persisted. */
  orderTicketPrefill: OrderTicketPrefill | null;

  setTheme(theme: ThemePreference): void;
  setPalette(palette: PaletteId): void;
  setSidebarOpen(open: boolean): void;
  toggleSidebar(): void;
  /** Switches the side panel tab and opens the side panel. */
  setSidebarTab(tab: SidebarTab): void;
  setBottomPanelOpen(open: boolean): void;
  toggleBottomPanel(): void;
  /** Switches the trading panel tab and opens the panel. */
  setBottomPanelTab(tab: BottomPanelTab): void;
  /** Sets the trading panel height, clamped to its bounds (non-finite values are ignored). */
  setBottomPanelHeight(height: number): void;
  setMobileView(view: MobileView): void;
  /** Opens one dialog and closes any other (only one dialog is open at a time). */
  openDialog(name: DialogName): void;
  closeDialog(name: DialogName): void;
  toggleDialog(name: DialogName): void;
  closeAllDialogs(): void;
  /**
   * Hands values to the order ticket and reveals it: opens the trading panel on the ticket tab
   * and switches a phone to the Trade view. Invalid fields are dropped.
   */
  prefillOrderTicket(prefill: OrderTicketPrefill): void;
  /** Called by the ticket once it has consumed the prefill. */
  clearOrderTicketPrefill(): void;
}

const STORAGE_NAME = storageKey('ui');
const VERSION = 1;
/** Shape changes between persisted versions, keyed by the version they upgrade from. None yet. */
const MIGRATIONS: MigrationSteps = {};

const DEFAULT_PREFERENCES: UiPreferences = {
  theme: 'dark',
  palette: 'classic',
  sidebarOpen: true,
  sidebarTab: 'watchlist',
  bottomPanelOpen: true,
  bottomPanelTab: 'ticket',
  bottomPanelHeight: BOTTOM_PANEL_DEFAULT_HEIGHT,
};

const CLOSED_DIALOGS: DialogFlags = {
  symbolSearchOpen: false,
  indicatorsOpen: false,
  layoutsOpen: false,
  shortcutsOpen: false,
  settingsOpen: false,
  alertsOpen: false,
  compareOpen: false,
  chartSettingsOpen: false,
  quickSearchOpen: false,
};

const EPHEMERAL_DEFAULTS = {
  ...CLOSED_DIALOGS,
  mobileView: 'chart' as MobileView,
  orderTicketPrefill: null,
};

function flagOf(name: DialogName): `${DialogName}Open` {
  return `${name}Open`;
}

/** Valid interface preferences from untrusted storage; each invalid field falls back to `fallback`. */
export function sanitizeUiPreferences(raw: unknown, fallback: UiPreferences = DEFAULT_PREFERENCES): UiPreferences {
  const source = isRecord(raw) ? raw : {};
  const height = source.bottomPanelHeight;
  return {
    theme: oneOf(source.theme, THEME_PREFERENCES, fallback.theme),
    palette: oneOf(source.palette, PALETTE_IDS, fallback.palette),
    sidebarOpen: asBoolean(source.sidebarOpen, fallback.sidebarOpen),
    sidebarTab: oneOf(source.sidebarTab, SIDEBAR_TABS, fallback.sidebarTab),
    bottomPanelOpen: asBoolean(source.bottomPanelOpen, fallback.bottomPanelOpen),
    bottomPanelTab: oneOf(source.bottomPanelTab, BOTTOM_PANEL_TABS, fallback.bottomPanelTab),
    bottomPanelHeight:
      typeof height === 'number' && Number.isFinite(height)
        ? clamp(Math.round(height), BOTTOM_PANEL_MIN_HEIGHT, BOTTOM_PANEL_MAX_HEIGHT)
        : fallback.bottomPanelHeight,
  };
}

function sanitizePrefill(raw: unknown): OrderTicketPrefill {
  const source = isRecord(raw) ? raw : {};
  const out: OrderTicketPrefill = {};
  if (typeof source.symbol === 'string' && source.symbol.trim() !== '') out.symbol = source.symbol.trim().toUpperCase();
  if (ORDER_SIDES.includes(source.side as OrderSide)) out.side = source.side as OrderSide;
  if (ORDER_TYPES.includes(source.type as OrderType)) out.type = source.type as OrderType;
  if (typeof source.price === 'number' && Number.isFinite(source.price) && source.price > 0) out.price = source.price;
  if (typeof source.qty === 'number' && Number.isFinite(source.qty) && source.qty > 0) out.qty = source.qty;
  return out;
}

/** Interface store hook. See `UiState` for fields and actions. */
export const useUiStore = create<UiState>()(
  persist(
    (set, get) => ({
      ...DEFAULT_PREFERENCES,
      ...EPHEMERAL_DEFAULTS,

      setTheme(theme) {
        if (THEME_PREFERENCES.includes(theme) && get().theme !== theme) set({ theme });
      },
      setPalette(palette) {
        if (PALETTE_IDS.includes(palette) && get().palette !== palette) set({ palette });
      },
      setSidebarOpen(open) {
        if (get().sidebarOpen !== Boolean(open)) set({ sidebarOpen: Boolean(open) });
      },
      toggleSidebar() {
        set({ sidebarOpen: !get().sidebarOpen });
      },
      setSidebarTab(tab) {
        if (SIDEBAR_TABS.includes(tab)) set({ sidebarTab: tab, sidebarOpen: true });
      },
      setBottomPanelOpen(open) {
        if (get().bottomPanelOpen !== Boolean(open)) set({ bottomPanelOpen: Boolean(open) });
      },
      toggleBottomPanel() {
        set({ bottomPanelOpen: !get().bottomPanelOpen });
      },
      setBottomPanelTab(tab) {
        if (BOTTOM_PANEL_TABS.includes(tab)) set({ bottomPanelTab: tab, bottomPanelOpen: true });
      },
      setBottomPanelHeight(height) {
        if (typeof height !== 'number' || !Number.isFinite(height)) return;
        const next = clamp(Math.round(height), BOTTOM_PANEL_MIN_HEIGHT, BOTTOM_PANEL_MAX_HEIGHT);
        if (get().bottomPanelHeight !== next) set({ bottomPanelHeight: next });
      },
      setMobileView(view) {
        if (MOBILE_VIEWS.includes(view) && get().mobileView !== view) set({ mobileView: view });
      },
      openDialog(name) {
        if (!DIALOG_NAMES.includes(name)) return;
        set({ ...CLOSED_DIALOGS, [flagOf(name)]: true });
      },
      closeDialog(name) {
        if (!DIALOG_NAMES.includes(name) || !get()[flagOf(name)]) return;
        set({ [flagOf(name)]: false });
      },
      toggleDialog(name) {
        if (!DIALOG_NAMES.includes(name)) return;
        if (get()[flagOf(name)]) set({ [flagOf(name)]: false });
        else set({ ...CLOSED_DIALOGS, [flagOf(name)]: true });
      },
      closeAllDialogs() {
        const state = get();
        if (DIALOG_NAMES.some((name) => state[flagOf(name)])) set({ ...CLOSED_DIALOGS });
      },
      prefillOrderTicket(prefill) {
        set({
          orderTicketPrefill: sanitizePrefill(prefill),
          bottomPanelOpen: true,
          bottomPanelTab: 'ticket',
          mobileView: 'trade',
        });
      },
      clearOrderTicketPrefill() {
        if (get().orderTicketPrefill !== null) set({ orderTicketPrefill: null });
      },
    }),
    {
      name: STORAGE_NAME,
      version: VERSION,
      storage: createSafeStorage<UiPreferences>(),
      partialize: (state): UiPreferences => ({
        theme: state.theme,
        palette: state.palette,
        sidebarOpen: state.sidebarOpen,
        sidebarTab: state.sidebarTab,
        bottomPanelOpen: state.bottomPanelOpen,
        bottomPanelTab: state.bottomPanelTab,
        bottomPanelHeight: state.bottomPanelHeight,
      }),
      migrate: (persisted, version) => runMigrations(persisted, version, VERSION, MIGRATIONS) as UiPreferences,
      merge: (persisted, current) => ({ ...current, ...sanitizeUiPreferences(persisted, current) }),
    },
  ),
);

/** Restores default preferences and closes everything. Used by `resetAllData` and by tests. */
export function resetUiStore(): void {
  useUiStore.setState({ ...DEFAULT_PREFERENCES, ...EPHEMERAL_DEFAULTS });
}
