import { act, render } from '@testing-library/react';
import type { ResolvedTheme } from './theme';
import { applyTheme, resolveTheme, systemPrefersDark, useResolvedTheme } from './theme';
import {
  BOTTOM_PANEL_DEFAULT_HEIGHT,
  BOTTOM_PANEL_MAX_HEIGHT,
  BOTTOM_PANEL_MIN_HEIGHT,
  DIALOG_NAMES,
  resetUiStore,
  sanitizeUiPreferences,
  useUiStore,
} from './uiStore';

const ui = () => useUiStore.getState();
const root = () => document.documentElement;
const meta = (name: string) => document.head.querySelector<HTMLMetaElement>(`meta[name="${name}"]`)?.content ?? null;

/** Installs a controllable `matchMedia('(prefers-color-scheme: dark)')`. */
function installMatchMedia(initiallyDark: boolean) {
  let dark = initiallyDark;
  const listeners = new Set<() => void>();
  const list = {
    media: '(prefers-color-scheme: dark)',
    get matches() {
      return dark;
    },
    addEventListener: (_type: string, listener: () => void) => listeners.add(listener),
    removeEventListener: (_type: string, listener: () => void) => listeners.delete(listener),
  };
  vi.stubGlobal('matchMedia', () => list);
  return {
    setDark(value: boolean) {
      dark = value;
      for (const listener of Array.from(listeners)) listener();
    },
    listenerCount: () => listeners.size,
  };
}

let stops: (() => void)[] = [];

beforeEach(() => {
  localStorage.clear();
  resetUiStore();
  root().removeAttribute('data-theme');
  root().removeAttribute('data-palette');
  document.head.querySelectorAll('meta[name="color-scheme"], meta[name="theme-color"]').forEach((node) => node.remove());
  stops = [];
});

afterEach(() => {
  for (const stop of stops) stop();
  vi.unstubAllGlobals();
});

describe('defaults', () => {
  it('starts dark, with panels open and every dialog closed', () => {
    expect(ui()).toMatchObject({
      theme: 'dark',
      palette: 'classic',
      sidebarOpen: true,
      sidebarTab: 'watchlist',
      bottomPanelOpen: true,
      bottomPanelTab: 'ticket',
      bottomPanelHeight: BOTTOM_PANEL_DEFAULT_HEIGHT,
      mobileView: 'chart',
      symbolSearchOpen: false,
      indicatorsOpen: false,
      layoutsOpen: false,
      shortcutsOpen: false,
      settingsOpen: false,
      orderTicketPrefill: null,
    });
  });
});

describe('preferences and panels', () => {
  it('sets theme and palette, ignoring unknown values', () => {
    ui().setTheme('system');
    ui().setPalette('cb');
    expect(ui()).toMatchObject({ theme: 'system', palette: 'cb' });
    ui().setTheme('sepia' as never);
    ui().setPalette('neon' as never);
    expect(ui()).toMatchObject({ theme: 'system', palette: 'cb' });
  });

  it('opens, closes and toggles the side panel; choosing a tab opens it', () => {
    ui().toggleSidebar();
    expect(ui().sidebarOpen).toBe(false);
    ui().setSidebarTab('details');
    expect(ui()).toMatchObject({ sidebarOpen: true, sidebarTab: 'details' });
    ui().setSidebarOpen(false);
    expect(ui().sidebarOpen).toBe(false);
    ui().setSidebarTab('files' as never);
    expect(ui()).toMatchObject({ sidebarOpen: false, sidebarTab: 'details' });
  });

  it('opens, closes and toggles the trading panel; choosing a tab opens it', () => {
    ui().toggleBottomPanel();
    expect(ui().bottomPanelOpen).toBe(false);
    ui().setBottomPanelTab('orders');
    expect(ui()).toMatchObject({ bottomPanelOpen: true, bottomPanelTab: 'orders' });
    ui().setBottomPanelOpen(false);
    ui().setBottomPanelTab('nope' as never);
    expect(ui()).toMatchObject({ bottomPanelOpen: false, bottomPanelTab: 'orders' });
  });

  it('clamps the trading panel height', () => {
    ui().setBottomPanelHeight(333.4);
    expect(ui().bottomPanelHeight).toBe(333);
    ui().setBottomPanelHeight(5);
    expect(ui().bottomPanelHeight).toBe(BOTTOM_PANEL_MIN_HEIGHT);
    ui().setBottomPanelHeight(50_000);
    expect(ui().bottomPanelHeight).toBe(BOTTOM_PANEL_MAX_HEIGHT);
    ui().setBottomPanelHeight(Number.NaN);
    ui().setBottomPanelHeight('tall' as never);
    expect(ui().bottomPanelHeight).toBe(BOTTOM_PANEL_MAX_HEIGHT);
  });

  it('switches the phone view', () => {
    ui().setMobileView('watchlist');
    expect(ui().mobileView).toBe('watchlist');
    ui().setMobileView('settings' as never);
    expect(ui().mobileView).toBe('watchlist');
  });
});

describe('dialogs', () => {
  const openDialogs = () => DIALOG_NAMES.filter((name) => ui()[`${name}Open`]);

  it('opens one dialog at a time', () => {
    ui().openDialog('symbolSearch');
    expect(openDialogs()).toEqual(['symbolSearch']);
    ui().openDialog('indicators');
    expect(openDialogs()).toEqual(['indicators']);
  });

  it('closes, toggles and closes all', () => {
    ui().openDialog('layouts');
    ui().closeDialog('settings');
    expect(openDialogs()).toEqual(['layouts']);
    ui().closeDialog('layouts');
    expect(openDialogs()).toEqual([]);

    ui().toggleDialog('shortcuts');
    expect(openDialogs()).toEqual(['shortcuts']);
    ui().toggleDialog('settings');
    expect(openDialogs()).toEqual(['settings']);
    ui().toggleDialog('settings');
    expect(openDialogs()).toEqual([]);

    ui().openDialog('settings');
    ui().closeAllDialogs();
    expect(openDialogs()).toEqual([]);
  });

  it('ignores unknown dialog names and redundant closes', () => {
    const before = ui();
    ui().openDialog('about' as never);
    ui().toggleDialog('about' as never);
    ui().closeDialog('about' as never);
    ui().closeDialog('settings');
    ui().closeAllDialogs();
    expect(ui()).toBe(before);
  });
});

describe('order ticket prefill', () => {
  it('stores the prefill and reveals the ticket', () => {
    ui().setBottomPanelOpen(false);
    ui().setBottomPanelTab('history');
    ui().setBottomPanelOpen(false);
    ui().prefillOrderTicket({ symbol: ' aapl ', side: 'sell', type: 'limit', price: 201.5, qty: 3 });
    expect(ui()).toMatchObject({
      orderTicketPrefill: { symbol: 'AAPL', side: 'sell', type: 'limit', price: 201.5, qty: 3 },
      bottomPanelOpen: true,
      bottomPanelTab: 'ticket',
      mobileView: 'trade',
    });
  });

  it('drops invalid fields and issues a new object for every request', () => {
    ui().prefillOrderTicket({ side: 'hold', type: 'iceberg', price: -1, qty: Number.NaN, symbol: '  ' } as never);
    expect(ui().orderTicketPrefill).toEqual({});
    const first = ui().orderTicketPrefill;
    ui().prefillOrderTicket({ side: 'buy' });
    ui().prefillOrderTicket({ side: 'buy' });
    expect(ui().orderTicketPrefill).toEqual({ side: 'buy' });
    expect(ui().orderTicketPrefill).not.toBe(first);
    ui().clearOrderTicketPrefill();
    expect(ui().orderTicketPrefill).toBeNull();
  });
});

describe('sanitizeUiPreferences', () => {
  it('falls back field by field', () => {
    expect(sanitizeUiPreferences(undefined)).toEqual({
      theme: 'dark',
      palette: 'classic',
      sidebarOpen: true,
      sidebarTab: 'watchlist',
      bottomPanelOpen: true,
      bottomPanelTab: 'ticket',
      bottomPanelHeight: BOTTOM_PANEL_DEFAULT_HEIGHT,
    });
    expect(
      sanitizeUiPreferences({
        theme: 'light',
        palette: 3,
        sidebarOpen: false,
        sidebarTab: 'details',
        bottomPanelOpen: 'no',
        bottomPanelTab: 'positions',
        bottomPanelHeight: -40,
        settingsOpen: true,
      }),
    ).toEqual({
      theme: 'light',
      palette: 'classic',
      sidebarOpen: false,
      sidebarTab: 'details',
      bottomPanelOpen: true,
      bottomPanelTab: 'positions',
      bottomPanelHeight: BOTTOM_PANEL_MIN_HEIGHT,
    });
  });
});

describe('theme', () => {
  it('resolves preferences', () => {
    expect(resolveTheme('dark', false)).toBe('dark');
    expect(resolveTheme('light', true)).toBe('light');
    expect(resolveTheme('system', true)).toBe('dark');
    expect(resolveTheme('system', false)).toBe('light');
  });

  it('assumes dark when the system preference cannot be queried', () => {
    vi.stubGlobal('matchMedia', undefined);
    expect(systemPrefersDark()).toBe(true);
    vi.stubGlobal('matchMedia', () => {
      throw new Error('not supported');
    });
    expect(systemPrefersDark()).toBe(true);
    const stop = applyTheme();
    ui().setTheme('system');
    expect(root().getAttribute('data-theme')).toBe('dark');
    stop();

    const system = installMatchMedia(false);
    expect(systemPrefersDark()).toBe(false);
    system.setDark(true);
    expect(systemPrefersDark()).toBe(true);
  });

  it('writes the theme, palette and meta tags to the document', () => {
    stops.push(applyTheme());
    expect(root().getAttribute('data-theme')).toBe('dark');
    expect(root().getAttribute('data-palette')).toBe('classic');
    expect(meta('color-scheme')).toBe('dark');
    expect(meta('theme-color')).toBe('#0d0e10');
  });

  it('reuses existing meta tags instead of adding duplicates', () => {
    const existing = document.createElement('meta');
    existing.name = 'color-scheme';
    existing.content = 'dark light';
    document.head.appendChild(existing);
    stops.push(applyTheme());
    stops.push(applyTheme());
    expect(document.head.querySelectorAll('meta[name="color-scheme"]')).toHaveLength(1);
    expect(document.head.querySelectorAll('meta[name="theme-color"]')).toHaveLength(1);
    expect(existing.content).toBe('dark');
  });

  it('takes the browser-chrome colour from the --bg-app token when it is defined', () => {
    root().style.setProperty('--bg-app', ' #123456 ');
    stops.push(applyTheme());
    expect(meta('theme-color')).toBe('#123456');
    root().style.removeProperty('--bg-app');
  });

  it('follows preference changes until stopped', () => {
    const stop = applyTheme();
    ui().setTheme('light');
    ui().setPalette('cb');
    expect(root().getAttribute('data-theme')).toBe('light');
    expect(root().getAttribute('data-palette')).toBe('cb');
    expect(meta('color-scheme')).toBe('light');
    expect(meta('theme-color')).toBe('#efece6');

    stop();
    stop();
    ui().setTheme('dark');
    expect(root().getAttribute('data-theme')).toBe('light');
  });

  it('follows the operating system while the preference is "system"', () => {
    const system = installMatchMedia(false);
    ui().setTheme('system');
    const stop = applyTheme();
    expect(root().getAttribute('data-theme')).toBe('light');
    expect(system.listenerCount()).toBe(1);

    system.setDark(true);
    expect(root().getAttribute('data-theme')).toBe('dark');
    expect(meta('color-scheme')).toBe('dark');

    ui().setTheme('light');
    system.setDark(false);
    system.setDark(true);
    expect(root().getAttribute('data-theme')).toBe('light');

    stop();
    expect(system.listenerCount()).toBe(0);
    ui().setTheme('system');
    expect(root().getAttribute('data-theme')).toBe('light');
  });

  it('useResolvedTheme tracks the preference and the system setting', () => {
    const system = installMatchMedia(true);
    const seen: ResolvedTheme[] = [];
    function Probe() {
      seen.push(useResolvedTheme());
      return null;
    }
    const view = render(<Probe />);
    expect(seen[seen.length - 1]).toBe('dark');
    act(() => ui().setTheme('light'));
    expect(seen[seen.length - 1]).toBe('light');
    act(() => ui().setTheme('system'));
    expect(seen[seen.length - 1]).toBe('dark');
    act(() => system.setDark(false));
    expect(seen[seen.length - 1]).toBe('light');
    view.unmount();
    expect(system.listenerCount()).toBe(0);
  });
});
