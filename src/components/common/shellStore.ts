/**
 * Ephemeral state of the application shell that is not part of the persisted interface store:
 * shell-owned dialogs (about the data, reset, save layout as, discard-and-load confirmation), the
 * tablet drawer and trading dock, and the text the symbol search opens with.
 *
 * Nothing here is persisted; everything starts closed on every load.
 */
import { create } from 'zustand';

/** State and actions of {@link useShellStore}. */
export interface ShellState {
  /** "About the market data" dialog. */
  aboutOpen: boolean;
  /** "Reset all data" confirmation. */
  resetOpen: boolean;
  /** "Save layout as" dialog. */
  saveAsOpen: boolean;
  /** Layout waiting for the user to confirm discarding unsaved changes, or null. */
  pendingLoadId: string | null;
  /** Tablet only: the watchlist / details drawer. */
  drawerOpen: boolean;
  /** Tablet only: the trading dock under the chart (collapsed on every load). */
  tabletTradingOpen: boolean;
  /** Text the symbol search starts with (set by type-to-search). */
  searchSeed: string;

  setAboutOpen(open: boolean): void;
  setResetOpen(open: boolean): void;
  setSaveAsOpen(open: boolean): void;
  setPendingLoadId(id: string | null): void;
  setDrawerOpen(open: boolean): void;
  setTabletTradingOpen(open: boolean): void;
  setSearchSeed(seed: string): void;
}

const DEFAULTS = {
  aboutOpen: false,
  resetOpen: false,
  saveAsOpen: false,
  pendingLoadId: null,
  drawerOpen: false,
  tabletTradingOpen: false,
  searchSeed: '',
} satisfies Partial<ShellState>;

/** Shell state hook. See {@link ShellState}. */
export const useShellStore = create<ShellState>()((set) => ({
  ...DEFAULTS,
  setAboutOpen: (open) => set({ aboutOpen: Boolean(open) }),
  setResetOpen: (open) => set({ resetOpen: Boolean(open) }),
  setSaveAsOpen: (open) => set({ saveAsOpen: Boolean(open) }),
  setPendingLoadId: (id) => set({ pendingLoadId: id }),
  setDrawerOpen: (open) => set({ drawerOpen: Boolean(open) }),
  setTabletTradingOpen: (open) => set({ tabletTradingOpen: Boolean(open) }),
  setSearchSeed: (seed) => set({ searchSeed: seed }),
}));

/** Closes everything the shell store tracks. Used by tests. */
export function resetShellStore(): void {
  useShellStore.setState({ ...DEFAULTS });
}
