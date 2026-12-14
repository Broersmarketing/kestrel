import { useEffect, useRef, useState } from 'react';
import type { MouseEvent } from 'react';
import { useUiStore } from '../../store';
import type { MobileView } from '../../store';
import { ErrorBoundary, useBreakpoint } from '../../ui';
import { ChartArea } from '../chart/ChartArea';
import { ChartToolbar } from '../chart/ChartToolbar';
import { useShellStore } from '../common/shellStore';
import { DetailsPanel } from '../details/DetailsPanel';
import { TradingPanel } from '../trading/TradingPanel';
import { WatchlistPanel } from '../watchlist/WatchlistPanel';
import { BottomNav } from './BottomNav';
import { Sidebar } from './Sidebar';
import { SidebarDrawer } from './SidebarDrawer';
import { StatusBar } from './StatusBar';
import { TopBar } from './TopBar';
import { TradingDock } from './TradingDock';
import { revealTrading, setSidebarOpen, setTradingOpen, useSidebarOpen, useTradingOpen } from './panels';
import './AppShell.css';

const MAIN_ID = 'k-main';

type SideView = Exclude<MobileView, 'chart'>;

const SIDE_VIEWS: readonly { view: SideView; label: string }[] = [
  { view: 'watchlist', label: 'Watchlist' },
  { view: 'details', label: 'Symbol details' },
  { view: 'trade', label: 'Paper trading' },
];

/**
 * The frame of the workspace, laid out for the current breakpoint.
 *
 *  - Desktop: top bar; the chart over a resizable paper trading dock; a collapsible sidebar with
 *    the watchlist and symbol details; a status footer.
 *  - Tablet: the same, with the sidebar as a drawer and the dock collapsed until asked for.
 *  - Phone: compact top bar, a scrollable chart-controls row, one view at a time and a bottom
 *    navigation. The chart stays mounted behind the other views so it never reloads.
 *
 * Every region sits in its own error boundary, so one failing panel cannot blank the app, and
 * the chart keeps the same position in the tree at every breakpoint, so resizing the window
 * never remounts it.
 */
export function AppShell() {
  const breakpoint = useBreakpoint();
  const phone = breakpoint === 'phone';
  const mobileView = useUiStore((state) => state.mobileView);
  const setMobileView = useUiStore((state) => state.setMobileView);
  const sidebarOpen = useSidebarOpen(breakpoint);
  const tradingOpen = useTradingOpen(breakpoint);
  const mainRef = useRef<HTMLElement | null>(null);

  // Phone views mount on their first visit and then stay mounted (hidden), so a list keeps its
  // scroll position and an order being drafted survives a look at the chart.
  const [visited, setVisited] = useState<readonly SideView[]>([]);
  if (phone && mobileView !== 'chart' && !visited.includes(mobileView)) setVisited([...visited, mobileView]);

  const breakpointRef = useRef(breakpoint);
  useEffect(() => {
    breakpointRef.current = breakpoint;
    // Leaving the tablet layout: its drawer must not reappear when coming back.
    if (breakpoint !== 'tablet') useShellStore.getState().setDrawerOpen(false);
  }, [breakpoint]);

  // Anything that prefills the order ticket (chart, details, a position row) expects to see it.
  useEffect(
    () =>
      useUiStore.subscribe((state, previous) => {
        if (state.orderTicketPrefill && state.orderTicketPrefill !== previous.orderTicketPrefill) revealTrading(breakpointRef.current);
      }),
    [],
  );

  const chartHidden = phone && mobileView !== 'chart';

  const onSymbolChosen = (): void => {
    if (breakpoint === 'phone') setMobileView('chart');
    else if (breakpoint === 'tablet') setSidebarOpen(breakpoint, false);
  };
  const onTrade = (): void => revealTrading(breakpoint);

  const skipToChart = (event: MouseEvent<HTMLAnchorElement>): void => {
    event.preventDefault();
    if (phone) setMobileView('chart');
    mainRef.current?.focus();
  };

  return (
    <div className="k-shell" data-breakpoint={breakpoint}>
      <a className="k-shell__skip" href={`#${MAIN_ID}`} onClick={skipToChart}>
        Skip to chart
      </a>
      <TopBar breakpoint={breakpoint} />
      {phone && mobileView === 'chart' ? (
        <div className="k-shell__toolrow">
          <ErrorBoundary size="sm" title="Chart controls stopped working">
            <ChartToolbar compact />
          </ErrorBoundary>
        </div>
      ) : null}
      <div className="k-shell__body">
        <div className="k-shell__center">
          <main ref={mainRef} id={MAIN_ID} className="k-shell__main" tabIndex={-1}>
            <div className="k-shell__chart" data-hidden={chartHidden || undefined} inert={chartHidden} aria-hidden={chartHidden || undefined}>
              <ErrorBoundary title="The chart stopped working">
                <ChartArea />
              </ErrorBoundary>
            </div>
            {phone
              ? SIDE_VIEWS.map(({ view, label }) =>
                  visited.includes(view) ? (
                    <div key={view} className="k-shell__view" data-view={view} hidden={mobileView !== view}>
                      <ErrorBoundary title={`${label} stopped working`}>
                        {view === 'watchlist' ? <WatchlistPanel onSymbolChosen={onSymbolChosen} /> : null}
                        {view === 'details' ? <DetailsPanel onTrade={onTrade} /> : null}
                        {view === 'trade' ? <TradingPanel variant="stack" /> : null}
                      </ErrorBoundary>
                    </div>
                  ) : null,
                )
              : null}
          </main>
          {phone ? null : <TradingDock open={tradingOpen} onOpenChange={(open) => setTradingOpen(breakpoint, open)} />}
        </div>
        {breakpoint === 'desktop' && sidebarOpen ? <Sidebar onSymbolChosen={onSymbolChosen} onTrade={onTrade} /> : null}
      </div>
      {phone ? <BottomNav /> : <StatusBar />}
      {breakpoint === 'tablet' ? (
        <SidebarDrawer open={sidebarOpen} onClose={() => setSidebarOpen(breakpoint, false)} onSymbolChosen={onSymbolChosen} onTrade={onTrade} />
      ) : null}
    </div>
  );
}
