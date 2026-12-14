/**
 * Breakpoint-aware open / close logic for the two side regions of the workspace.
 *
 *  - Desktop: both are docked; their state is the persisted interface store.
 *  - Tablet:  the sidebar is a drawer and the trading dock starts collapsed on every load; both
 *             are ephemeral shell state, so they never disturb the desktop preferences.
 *  - Phone:   there are no side regions, only views; "opening" one switches the view.
 */
import { useUiStore } from '../../store';
import type { Breakpoint } from '../../ui';
import { useShellStore } from '../common/shellStore';

/** Hook: whether the watchlist / details region is showing at this breakpoint. */
export function useSidebarOpen(breakpoint: Breakpoint): boolean {
  const docked = useUiStore((state) => state.sidebarOpen);
  const drawer = useShellStore((state) => state.drawerOpen);
  const sideView = useUiStore((state) => state.mobileView === 'watchlist' || state.mobileView === 'details');
  if (breakpoint === 'desktop') return docked;
  return breakpoint === 'tablet' ? drawer : sideView;
}

/** Hook: whether the paper trading region is showing at this breakpoint. */
export function useTradingOpen(breakpoint: Breakpoint): boolean {
  const docked = useUiStore((state) => state.bottomPanelOpen);
  const tablet = useShellStore((state) => state.tabletTradingOpen);
  const tradeView = useUiStore((state) => state.mobileView === 'trade');
  if (breakpoint === 'desktop') return docked;
  return breakpoint === 'tablet' ? tablet : tradeView;
}

/** Shows or hides the watchlist / details region. */
export function setSidebarOpen(breakpoint: Breakpoint, open: boolean): void {
  if (breakpoint === 'desktop') useUiStore.getState().setSidebarOpen(open);
  else if (breakpoint === 'tablet') useShellStore.getState().setDrawerOpen(open);
  else useUiStore.getState().setMobileView(open ? 'watchlist' : 'chart');
}

/** Toggles the watchlist / details region. */
export function toggleSidebar(breakpoint: Breakpoint): void {
  const ui = useUiStore.getState();
  if (breakpoint === 'desktop') ui.toggleSidebar();
  else if (breakpoint === 'tablet') useShellStore.getState().setDrawerOpen(!useShellStore.getState().drawerOpen);
  else ui.setMobileView(ui.mobileView === 'watchlist' ? 'chart' : 'watchlist');
}

/** Shows or hides the paper trading region. */
export function setTradingOpen(breakpoint: Breakpoint, open: boolean): void {
  if (breakpoint === 'desktop') useUiStore.getState().setBottomPanelOpen(open);
  else if (breakpoint === 'tablet') useShellStore.getState().setTabletTradingOpen(open);
  else useUiStore.getState().setMobileView(open ? 'trade' : 'chart');
}

/** Toggles the paper trading region. */
export function toggleTrading(breakpoint: Breakpoint): void {
  const ui = useUiStore.getState();
  if (breakpoint === 'desktop') ui.toggleBottomPanel();
  else if (breakpoint === 'tablet') useShellStore.getState().setTabletTradingOpen(!useShellStore.getState().tabletTradingOpen);
  else ui.setMobileView(ui.mobileView === 'trade' ? 'chart' : 'trade');
}

/**
 * Brings the order ticket into view after something prefilled it: opens the dock, or on a phone
 * switches to the Trade view. On a tablet the drawer is closed so it does not cover the dock.
 */
export function revealTrading(breakpoint: Breakpoint): void {
  if (breakpoint === 'tablet') useShellStore.getState().setDrawerOpen(false);
  setTradingOpen(breakpoint, true);
}
