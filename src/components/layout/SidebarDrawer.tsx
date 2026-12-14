import { useUiStore } from '../../store';
import type { SidebarTab } from '../../store';
import { Drawer, ErrorBoundary, IconButton, Tab, TabList, TabPanel, Tabs } from '../../ui';
import { DetailsPanel } from '../details/DetailsPanel';
import { WatchlistPanel } from '../watchlist/WatchlistPanel';
import './Sidebar.css';

/** Props for {@link SidebarDrawer}. */
export interface SidebarDrawerProps {
  open: boolean;
  onClose: () => void;
  /** Forwarded to the watchlist: the user picked a symbol to chart. */
  onSymbolChosen?: (symbol: string) => void;
  /** Forwarded to the details panel: a Buy / Sell shortcut prefilled the order ticket. */
  onTrade?: () => void;
}

/**
 * The tablet version of the sidebar: a right-hand drawer with "Watchlist" and "Details" tabs.
 * The selected tab is the interface store's `sidebarTab`.
 */
export function SidebarDrawer({ open, onClose, onSymbolChosen, onTrade }: SidebarDrawerProps) {
  const tab = useUiStore((state) => state.sidebarTab);
  const selectTab = (value: string): void => {
    const next: SidebarTab = value === 'details' ? 'details' : 'watchlist';
    // Set directly: the store action would also flip the desktop "sidebar open" preference.
    useUiStore.setState({ sidebarTab: next });
  };
  return (
    <Drawer open={open} onClose={onClose} title="Watchlist and symbol details" side="right" hideHeader className="k-side-drawer">
      <Tabs value={tab} onValueChange={selectTab} className="k-side-drawer__tabs">
        <div className="k-side-drawer__bar">
          <TabList aria-label="Side panel" fullWidth>
            <Tab value="watchlist" icon="list">
              Watchlist
            </Tab>
            <Tab value="details" icon="info">
              Details
            </Tab>
          </TabList>
          <IconButton icon="close" label="Close side panel" tooltipPlacement="bottom" onClick={onClose} />
        </div>
        <TabPanel value="watchlist" className="k-side-drawer__panel">
          <ErrorBoundary size="sm" title="The watchlist stopped working">
            <WatchlistPanel onSymbolChosen={onSymbolChosen} />
          </ErrorBoundary>
        </TabPanel>
        <TabPanel value="details" className="k-side-drawer__panel">
          <ErrorBoundary size="sm" title="Symbol details stopped working">
            <DetailsPanel onTrade={onTrade} />
          </ErrorBoundary>
        </TabPanel>
      </Tabs>
    </Drawer>
  );
}
