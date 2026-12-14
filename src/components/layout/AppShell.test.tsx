import { act, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useUiStore } from '../../store';
import { resetApp } from '../common/testing/resetApp';
import { installViewport } from '../common/testing/viewport';
import type { FakeViewport } from '../common/testing/viewport';
import { AppShell } from './AppShell';
import { GlobalHotkeys } from './GlobalHotkeys';

const mounts = vi.hoisted(() => ({ chart: 0 }));

// The panels are written by other teams and need a canvas, quotes and timers; the shell only
// cares about where they are placed and about the callbacks it hands them.
vi.mock('../chart/ChartArea', async () => {
  const { useEffect } = await import('react');
  return {
    ChartArea: () => {
      useEffect(() => {
        mounts.chart += 1;
      }, []);
      return (
        <section aria-label="Chart">
          <button type="button">Chart surface</button>
        </section>
      );
    },
  };
});
vi.mock('../chart/ChartToolbar', () => ({
  ChartToolbar: ({ compact = false }: { compact?: boolean }) => <div role="toolbar" aria-label="Chart controls" data-compact={String(compact)} />,
}));
vi.mock('../watchlist/WatchlistPanel', () => ({
  WatchlistPanel: ({ onSymbolChosen }: { onSymbolChosen?: (symbol: string) => void }) => (
    <section aria-label="Watchlist">
      <button type="button" onClick={() => onSymbolChosen?.('MSFT')}>
        Chart MSFT
      </button>
    </section>
  ),
}));
vi.mock('../details/DetailsPanel', () => ({
  DetailsPanel: ({ onTrade }: { onTrade?: () => void }) => (
    <section aria-label="Symbol details">
      <button type="button" onClick={() => onTrade?.()}>
        Buy shortcut
      </button>
    </section>
  ),
}));
vi.mock('../trading/TradingPanel', () => ({
  TradingPanel: ({ variant = 'dock' }: { variant?: 'dock' | 'stack' }) => <section aria-label="Paper trading" data-variant={variant} />,
}));

let viewport: ReturnType<typeof installViewport>;

function setup(initial: FakeViewport) {
  viewport = installViewport(initial);
  const user = userEvent.setup();
  render(
    <>
      <AppShell />
      <GlobalHotkeys />
    </>,
  );
  return { user };
}

const chartWrapper = (): HTMLElement => {
  const wrapper = screen.getByRole('region', { name: 'Chart', hidden: true }).parentElement;
  if (!wrapper) throw new Error('chart wrapper missing');
  return wrapper;
};

beforeEach(() => {
  resetApp();
  mounts.chart = 0;
});

afterEach(() => {
  viewport.restore();
});

describe('AppShell on desktop', () => {
  it('lays out banner, chart, trading dock, sidebar and status footer as landmarks', () => {
    setup('desktop');
    const banner = screen.getByRole('banner');
    expect(within(banner).getByRole('heading', { level: 1, name: 'Kestrel' })).toBeInTheDocument();
    expect(within(banner).getByRole('toolbar', { name: 'Chart controls' })).toHaveAttribute('data-compact', 'false');
    expect(within(screen.getByRole('main')).getByRole('region', { name: 'Chart' })).toBeInTheDocument();

    const sidebar = screen.getByRole('complementary', { name: 'Watchlist and symbol details' });
    expect(within(sidebar).getByRole('region', { name: 'Watchlist' })).toBeInTheDocument();
    expect(within(sidebar).getByRole('region', { name: 'Symbol details' })).toBeInTheDocument();

    const dock = screen.getByRole('complementary', { name: 'Paper trading dock' });
    expect(within(dock).getByRole('region', { name: 'Paper trading' })).toHaveAttribute('data-variant', 'dock');
    expect(within(dock).getByRole('separator', { name: 'Resize paper trading panel' })).toBeInTheDocument();

    expect(screen.getByRole('contentinfo')).toHaveTextContent('Yahoo Finance polled every 15 s · Binance Spot polled every 3 s · Binance polled every 3 s – not real-time');
    expect(screen.queryByRole('navigation')).not.toBeInTheDocument();
  });

  it('offers "Skip to chart" as the first focusable element', async () => {
    const { user } = setup('desktop');
    await user.tab();
    const skip = screen.getByRole('link', { name: 'Skip to chart' });
    expect(skip).toHaveFocus();
    await user.keyboard('{Enter}');
    expect(screen.getByRole('main')).toHaveFocus();
  });

  it('shows the charted symbol, the data-source badge and pressed panel toggles in the top bar', async () => {
    const { user } = setup('desktop');
    const banner = screen.getByRole('banner');
    expect(within(banner).getByRole('button', { name: /Symbol:\s*AAPL/ })).toHaveTextContent('Apple Inc.');
    expect(within(banner).getByRole('button', { name: /Yahoo Finance · 15 s refresh/ })).toBeInTheDocument();

    const sidebarToggle = within(banner).getByRole('button', { name: 'Watchlist and details' });
    const tradingToggle = within(banner).getByRole('button', { name: 'Trade' });
    expect(sidebarToggle).toHaveAttribute('aria-pressed', 'true');
    expect(tradingToggle).toHaveAttribute('aria-pressed', 'true');

    await user.click(sidebarToggle);
    expect(sidebarToggle).toHaveAttribute('aria-pressed', 'false');
    expect(screen.queryByRole('complementary', { name: 'Watchlist and symbol details' })).not.toBeInTheDocument();
    expect(useUiStore.getState().sidebarOpen).toBe(false);

    await user.click(tradingToggle);
    expect(tradingToggle).toHaveAttribute('aria-pressed', 'false');
    const dock = screen.getByRole('complementary', { name: 'Paper trading dock' });
    expect(within(dock).queryByRole('separator')).not.toBeInTheDocument();
    expect(dock).toHaveTextContent('Paper trading');
    await user.click(within(dock).getByRole('button', { name: 'Expand paper trading panel' }));
    expect(useUiStore.getState().bottomPanelOpen).toBe(true);
    expect(within(dock).getByRole('separator')).toHaveFocus();
  });

  it('toggles the panels with Alt+W and Alt+P', async () => {
    const { user } = setup('desktop');
    await user.keyboard('{Alt>}w{/Alt}');
    expect(useUiStore.getState().sidebarOpen).toBe(false);
    await user.keyboard('{Alt>}w{/Alt}');
    expect(useUiStore.getState().sidebarOpen).toBe(true);
    await user.keyboard('{Alt>}p{/Alt}');
    expect(useUiStore.getState().bottomPanelOpen).toBe(false);
  });

  it('collapses the details section from its own header button', async () => {
    const { user } = setup('desktop');
    const toggle = screen.getByRole('button', { name: 'Symbol details' });
    expect(toggle).toHaveAttribute('aria-expanded', 'true');
    await user.click(toggle);
    expect(toggle).toHaveAttribute('aria-expanded', 'false');
    expect(screen.queryByRole('region', { name: 'Symbol details' })).not.toBeInTheDocument();
    expect(screen.getByRole('region', { name: 'Watchlist' })).toBeInTheDocument();
  });

  it('reopens the dock when a details shortcut prefills the ticket', async () => {
    const { user } = setup('desktop');
    act(() => useUiStore.getState().setBottomPanelOpen(false));
    await user.click(screen.getByRole('button', { name: 'Buy shortcut' }));
    expect(useUiStore.getState().bottomPanelOpen).toBe(true);
  });
});

describe('AppShell on a tablet', () => {
  it('keeps the top bar, collapses the dock and moves the sidebar into a drawer', async () => {
    const { user } = setup('tablet');
    const banner = screen.getByRole('banner');
    expect(within(banner).getByRole('toolbar', { name: 'Chart controls' })).toHaveAttribute('data-compact', 'true');
    expect(within(banner).getByRole('button', { name: /15 s refresh/ })).toBeInTheDocument();
    expect(screen.queryByRole('complementary', { name: 'Watchlist and symbol details' })).not.toBeInTheDocument();
    expect(screen.queryByRole('region', { name: 'Watchlist' })).not.toBeInTheDocument();
    expect(screen.getByRole('contentinfo')).toBeInTheDocument();

    // Collapsed by default, whatever the desktop preference says.
    expect(useUiStore.getState().bottomPanelOpen).toBe(true);
    const dock = screen.getByRole('complementary', { name: 'Paper trading dock' });
    expect(within(dock).queryByRole('region', { name: 'Paper trading' })).not.toBeInTheDocument();
    expect(within(banner).getByRole('button', { name: 'Paper trading panel' })).toHaveAttribute('aria-pressed', 'false');

    await user.click(within(banner).getByRole('button', { name: 'Watchlist and details' }));
    const drawer = screen.getByRole('dialog', { name: 'Watchlist and symbol details' });
    const tabs = within(drawer).getAllByRole('tab');
    expect(tabs.map((tab) => tab.textContent)).toEqual(['Watchlist', 'Details']);
    expect(tabs[0]).toHaveAttribute('aria-selected', 'true');
    expect(within(drawer).getByRole('region', { name: 'Watchlist' })).toBeInTheDocument();

    // Choosing a symbol closes the drawer.
    await user.click(within(drawer).getByRole('button', { name: 'Chart MSFT' }));
    expect(screen.queryByRole('dialog', { name: 'Watchlist and symbol details' })).not.toBeInTheDocument();
    // The desktop preference was not touched.
    expect(useUiStore.getState().sidebarOpen).toBe(true);
  });

  it('closes the drawer and opens the dock when a details shortcut asks to trade', async () => {
    const { user } = setup('tablet');
    await user.click(screen.getByRole('button', { name: 'Watchlist and details' }));
    await user.click(screen.getByRole('tab', { name: 'Details' }));
    expect(useUiStore.getState().sidebarTab).toBe('details');
    await user.click(screen.getByRole('button', { name: 'Buy shortcut' }));
    expect(screen.queryByRole('dialog', { name: 'Watchlist and symbol details' })).not.toBeInTheDocument();
    const dock = screen.getByRole('complementary', { name: 'Paper trading dock' });
    expect(within(dock).getByRole('region', { name: 'Paper trading' })).toHaveAttribute('data-variant', 'dock');
  });

  it('reveals the dock when anything prefills the order ticket', () => {
    setup('tablet');
    act(() => useUiStore.getState().prefillOrderTicket({ symbol: 'AAPL', side: 'buy' }));
    expect(screen.getByRole('region', { name: 'Paper trading' })).toBeInTheDocument();
  });
});

describe('AppShell on a phone', () => {
  it('shows a compact top bar, the chart controls row and a four-destination navigation', () => {
    setup('phone');
    const banner = screen.getByRole('banner');
    expect(within(banner).getByRole('button', { name: /Symbol:\s*AAPL/ })).toBeInTheDocument();
    expect(within(banner).getByRole('button', { name: /15 s refresh/ })).toHaveTextContent('15 s refresh');
    expect(within(banner).getByRole('button', { name: 'More' })).toBeInTheDocument();
    expect(within(banner).queryByRole('toolbar')).not.toBeInTheDocument();
    expect(screen.getByRole('toolbar', { name: 'Chart controls' })).toHaveAttribute('data-compact', 'true');
    expect(screen.queryByRole('contentinfo')).not.toBeInTheDocument();
    expect(screen.queryByRole('complementary')).not.toBeInTheDocument();

    const nav = screen.getByRole('navigation', { name: 'Views' });
    const buttons = within(nav).getAllByRole('button');
    expect(buttons.map((button) => button.textContent)).toEqual(['Chart', 'Watchlist', 'Details', 'Trade']);
    expect(buttons[0]).toHaveAttribute('aria-current', 'page');
    expect(buttons.slice(1).every((button) => !button.hasAttribute('aria-current'))).toBe(true);
  });

  it('switches views from the navigation while the chart stays mounted but inert', async () => {
    const { user } = setup('phone');
    const nav = screen.getByRole('navigation', { name: 'Views' });
    expect(chartWrapper()).not.toHaveAttribute('inert');
    expect(mounts.chart).toBe(1);

    await user.click(within(nav).getByRole('button', { name: 'Watchlist' }));
    expect(useUiStore.getState().mobileView).toBe('watchlist');
    expect(within(nav).getByRole('button', { name: 'Watchlist' })).toHaveAttribute('aria-current', 'page');
    expect(within(nav).getByRole('button', { name: 'Chart' })).not.toHaveAttribute('aria-current');
    expect(screen.getByRole('region', { name: 'Watchlist' })).toBeVisible();
    expect(chartWrapper()).toHaveAttribute('inert');
    expect(chartWrapper()).toHaveAttribute('aria-hidden', 'true');
    // The chart controls row belongs to the chart view only.
    expect(screen.queryByRole('toolbar', { name: 'Chart controls' })).not.toBeInTheDocument();

    await user.click(within(nav).getByRole('button', { name: 'Details' }));
    expect(screen.getByRole('region', { name: 'Symbol details' })).toBeVisible();
    // A visited view stays mounted, hidden.
    expect(screen.getByRole('region', { name: 'Watchlist', hidden: true })).not.toBeVisible();

    await user.click(within(nav).getByRole('button', { name: 'Trade' }));
    expect(screen.getByRole('region', { name: 'Paper trading' })).toHaveAttribute('data-variant', 'stack');

    await user.click(within(nav).getByRole('button', { name: 'Chart' }));
    expect(chartWrapper()).not.toHaveAttribute('inert');
    expect(screen.getByRole('toolbar', { name: 'Chart controls' })).toBeInTheDocument();
    expect(mounts.chart).toBe(1);
  });

  it('returns to the chart after a symbol is chosen and goes to Trade from a details shortcut', async () => {
    const { user } = setup('phone');
    const nav = screen.getByRole('navigation', { name: 'Views' });
    await user.click(within(nav).getByRole('button', { name: 'Watchlist' }));
    await user.click(screen.getByRole('button', { name: 'Chart MSFT' }));
    expect(useUiStore.getState().mobileView).toBe('chart');

    await user.click(within(nav).getByRole('button', { name: 'Details' }));
    await user.click(screen.getByRole('button', { name: 'Buy shortcut' }));
    expect(useUiStore.getState().mobileView).toBe('trade');
    expect(within(nav).getByRole('button', { name: 'Trade' })).toHaveAttribute('aria-current', 'page');
  });

  it('brings the chart back with "Skip to chart"', async () => {
    const { user } = setup('phone');
    act(() => useUiStore.getState().setMobileView('trade'));
    await user.tab();
    await user.keyboard('{Enter}');
    expect(useUiStore.getState().mobileView).toBe('chart');
    expect(screen.getByRole('main')).toHaveFocus();
  });
});

describe('AppShell across breakpoints', () => {
  it('never remounts the chart when the viewport changes class', () => {
    setup('desktop');
    expect(mounts.chart).toBe(1);
    viewport.set('tablet');
    expect(screen.queryByRole('complementary', { name: 'Watchlist and symbol details' })).not.toBeInTheDocument();
    viewport.set('phone');
    expect(screen.getByRole('navigation', { name: 'Views' })).toBeInTheDocument();
    viewport.set('desktop');
    expect(screen.getByRole('complementary', { name: 'Watchlist and symbol details' })).toBeInTheDocument();
    expect(mounts.chart).toBe(1);
  });
});
