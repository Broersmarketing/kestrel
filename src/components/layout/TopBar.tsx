import { Link } from '../../app/router';
import { useUiStore } from '../../store';
import { Button, Divider, ErrorBoundary, IconButton, Menu, MenuItem, Tooltip } from '../../ui';
import type { Breakpoint } from '../../ui';
import { ChartToolbar } from '../chart/ChartToolbar';
import { copySnapshot, downloadSnapshot } from '../chart/lib/snapshot';
import { DataBadge } from '../common/DataBadge';
import { LayoutsMenu } from '../layouts/LayoutsMenu';
import { SettingsMenu } from '../settings/SettingsMenu';
import { HOTKEYS } from '../settings/shortcuts';
import { BrandMark } from './BrandMark';
import { fullscreenSupported, toggleFullscreen, useFullscreen } from './fullscreen';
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

/** Quick search, chart settings, full screen and the chart image menu. */
function ChartActions() {
  const fullscreen = useFullscreen();
  return (
    <>
      <IconButton
        icon="bolt"
        label="Quick search"
        shortcut={HOTKEYS.quickSearch[0]}
        tooltipPlacement="bottom"
        aria-haspopup="dialog"
        onClick={() => useUiStore.getState().openDialog('quickSearch')}
      />
      <IconButton icon="gear" label="Chart settings" tooltipPlacement="bottom" aria-haspopup="dialog" onClick={() => useUiStore.getState().openDialog('chartSettings')} />
      {fullscreenSupported() ? (
        <IconButton
          icon={fullscreen ? 'fullscreen-exit' : 'fullscreen'}
          label={fullscreen ? 'Exit full screen' : 'Full screen'}
          tooltipPlacement="bottom"
          onClick={toggleFullscreen}
        />
      ) : null}
      <Menu label="Chart image" placement="bottom-end" trigger={<IconButton icon="camera" label="Chart image" shortcut={HOTKEYS.screenshot[0]} tooltipPlacement="bottom" />}>
        <MenuItem icon="download" shortcut={HOTKEYS.screenshot[0]} onSelect={() => void downloadSnapshot()}>
          Download image
        </MenuItem>
        <MenuItem icon="copy" onSelect={() => void copySnapshot()}>
          Copy image
        </MenuItem>
      </Menu>
    </>
  );
}

/**
 * The application banner.
 *
 *  - Desktop and tablet: brand, symbol button, the chart toolbar (it takes the flexible space and
 *    scrolls inside itself), then layouts, the data-source badge, quick search, chart settings,
 *    full screen, the chart image menu, the panel toggles (the paper trading one labelled "Trade"
 *    on desktop) and the settings menu. On tablets the brand shrinks to its mark, the toolbar is compact and the badge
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
        <Link to="home" className="k-brand" aria-label="Kestrel home">
          <BrandMark className="k-brand__mark" />
          <h1 className="k-brand__name k-brand__name--hidden">Kestrel</h1>
        </Link>
        <SymbolButton fill />
        <DataBadge short />
        <SettingsMenu variant="overflow" />
      </header>
    );
  }

  const tablet = breakpoint === 'tablet';
  return (
    <header className="k-topbar" data-breakpoint={breakpoint}>
      <Link to="home" className="k-brand" aria-label="Kestrel home">
        <BrandMark className="k-brand__mark" />
        <h1 className="k-brand__name">Kestrel</h1>
      </Link>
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
        <ChartActions />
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
        {tablet ? (
          <IconButton
            icon="panel-bottom"
            label="Paper trading panel"
            shortcut={HOTKEYS.toggleTrading[0]}
            tooltipPlacement="bottom"
            pressed={tradingOpen}
            onClick={() => toggleTrading(breakpoint)}
          />
        ) : (
          <Tooltip content="Paper trading panel" shortcut={HOTKEYS.toggleTrading[0]} placement="bottom" describeChild={false}>
            <Button variant="secondary" leadingIcon="trade" className="k-topbar__trade" aria-pressed={tradingOpen} onClick={() => toggleTrading(breakpoint)}>
              Trade
            </Button>
          </Tooltip>
        )}
        <SettingsMenu />
      </div>
    </header>
  );
}
