import { Button, Divider, ErrorBoundary, IconButton } from '../../ui';
import type { Breakpoint } from '../../ui';
import { ChartToolbar } from '../chart/ChartToolbar';
import { DataBadge } from '../common/DataBadge';
import { LayoutsMenu } from '../layouts/LayoutsMenu';
import { SettingsMenu } from '../settings/SettingsMenu';
import { HOTKEYS } from '../settings/shortcuts';
import { BrandMark } from './BrandMark';
import { SymbolButton } from './SymbolButton';
import { toggleSidebar, toggleTrading, useSidebarOpen, useTradingOpen } from './panels';
import './TopBar.css';

/** Props for {@link TopBar}. */
export interface TopBarProps {
  breakpoint: Breakpoint;
}

/** Keeps a failing toolbar from taking the whole top bar with it. */
function ToolbarFallback({ reset }: { reset: () => void }) {
  return (
    <Button variant="ghost" size="sm" leadingIcon="warning" onClick={reset}>
      Chart controls stopped working. Retry
    </Button>
  );
}

/**
 * The application banner.
 *
 *  - Desktop and tablet: brand, symbol button, the chart toolbar (it takes the flexible space and
 *    scrolls inside itself), then layouts, the data-source badge, the panel toggles and the
 *    settings menu. On tablets the brand shrinks to its mark, the toolbar is compact and the badge
 *    uses its short text.
 *  - Phone: brand mark, symbol button, the short badge and one overflow menu that also carries the
 *    layout actions. The chart toolbar moves to its own row under the bar.
 */
export function TopBar({ breakpoint }: TopBarProps) {
  const sidebarOpen = useSidebarOpen(breakpoint);
  const tradingOpen = useTradingOpen(breakpoint);

  if (breakpoint === 'phone') {
    return (
      <header className="k-topbar k-topbar--phone">
        <div className="k-brand">
          <BrandMark className="k-brand__mark" />
          <h1 className="k-brand__name k-brand__name--hidden">Kestrel</h1>
        </div>
        <SymbolButton fill />
        <DataBadge short />
        <SettingsMenu variant="overflow" />
      </header>
    );
  }

  const tablet = breakpoint === 'tablet';
  return (
    <header className="k-topbar" data-breakpoint={breakpoint}>
      <div className="k-brand">
        <BrandMark className="k-brand__mark" />
        <h1 className="k-brand__name">Kestrel</h1>
      </div>
      <SymbolButton />
      <Divider orientation="vertical" className="k-topbar__divider" />
      <div className="k-topbar__tools">
        <ErrorBoundary fallback={(_error, reset) => <ToolbarFallback reset={reset} />}>
          <ChartToolbar compact={tablet} />
        </ErrorBoundary>
      </div>
      <div className="k-topbar__actions">
        <LayoutsMenu />
        <DataBadge short={tablet} />
        <Divider orientation="vertical" className="k-topbar__divider" />
        {tablet ? (
          <IconButton
            icon="panel-right"
            label="Watchlist and details"
            shortcut={HOTKEYS.toggleSidebar[0]}
            tooltipPlacement="bottom"
            aria-haspopup="dialog"
            aria-expanded={sidebarOpen}
            onClick={() => toggleSidebar(breakpoint)}
          />
        ) : (
          <IconButton
            icon="panel-right"
            label="Watchlist and details"
            shortcut={HOTKEYS.toggleSidebar[0]}
            tooltipPlacement="bottom"
            pressed={sidebarOpen}
            onClick={() => toggleSidebar(breakpoint)}
          />
        )}
        <IconButton
          icon="panel-bottom"
          label="Paper trading panel"
          shortcut={HOTKEYS.toggleTrading[0]}
          tooltipPlacement="bottom"
          pressed={tradingOpen}
          onClick={() => toggleTrading(breakpoint)}
        />
        <SettingsMenu />
      </div>
    </header>
  );
}
