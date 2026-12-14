import { ErrorBoundary, Icon, useId } from '../../ui';
import { DetailsPanel } from '../details/DetailsPanel';
import { WatchlistPanel } from '../watchlist/WatchlistPanel';
import { usePersistentFlag } from './usePersistentFlag';
import './Sidebar.css';

/** Props for {@link Sidebar}. */
export interface SidebarProps {
  /** Forwarded to the watchlist: the user picked a symbol to chart. */
  onSymbolChosen?: (symbol: string) => void;
  /** Forwarded to the details panel: a Buy / Sell shortcut prefilled the order ticket. */
  onTrade?: () => void;
}

/**
 * The desktop sidebar: the watchlist on top (it takes the flexible space) and the symbol details
 * below in a section that collapses from its own header button. Each part scrolls on its own.
 */
export function Sidebar({ onSymbolChosen, onTrade }: SidebarProps) {
  const [detailsOpen, setDetailsOpen] = usePersistentFlag('details-open', true);
  const bodyId = useId();
  return (
    <aside className="k-sidebar" aria-label="Watchlist and symbol details">
      <div className="k-sidebar__watchlist">
        <ErrorBoundary size="sm" title="The watchlist stopped working">
          <WatchlistPanel onSymbolChosen={onSymbolChosen} />
        </ErrorBoundary>
      </div>
      <div className="k-sidebar__details" data-open={detailsOpen || undefined}>
        <h2 className="k-sidebar__heading">
          <button type="button" className="k-sidebar__toggle" aria-expanded={detailsOpen} aria-controls={detailsOpen ? bodyId : undefined} onClick={() => setDetailsOpen(!detailsOpen)}>
            <Icon name={detailsOpen ? 'chevron-down' : 'chevron-right'} size={14} />
            <span>Symbol details</span>
          </button>
        </h2>
        {detailsOpen ? (
          <div id={bodyId} className="k-sidebar__details-body">
            <ErrorBoundary size="sm" title="Symbol details stopped working">
              <DetailsPanel onTrade={onTrade} />
            </ErrorBoundary>
          </div>
        ) : null}
      </div>
    </aside>
  );
}
