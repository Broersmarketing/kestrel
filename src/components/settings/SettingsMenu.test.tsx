import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { loadAccount, signUp, useAccountStore } from '../../account';
import { installFakeAccounts } from '../../account/testing';
import type { FakeAccounts } from '../../account/testing';
import { useLayoutStore, useUiStore, useWatchlistStore } from '../../store';
import { Toaster } from '../../ui';
import { DataBadge } from '../common/DataBadge';
import { useShellStore } from '../common/shellStore';
import { resetApp } from '../common/testing/resetApp';
import { GlobalHotkeys } from '../layout/GlobalHotkeys';
import { LayoutDialogs } from '../layouts/LayoutDialogs';
import { AboutDataDialog } from './AboutDataDialog';
import { ResetDataDialog } from './ResetDataDialog';
import { SettingsMenu } from './SettingsMenu';
import { ShortcutsDialog } from './ShortcutsDialog';
import { reloadApp } from './reload';
import { SHORTCUT_GROUPS } from './shortcuts';

vi.mock('./reload', () => ({ reloadApp: vi.fn() }));

function setup(variant: 'settings' | 'overflow' = 'settings') {
  const user = userEvent.setup();
  render(
    <>
      <SettingsMenu variant={variant} />
      <DataBadge />
      <ShortcutsDialog />
      <AboutDataDialog />
      <ResetDataDialog />
      <LayoutDialogs />
      <GlobalHotkeys />
      <Toaster />
    </>,
  );
  return { user };
}

beforeEach(() => {
  resetApp();
  vi.mocked(reloadApp).mockClear();
});

describe('SettingsMenu', () => {
  it('switches theme and direction colours and keeps the menu open while choosing', async () => {
    const { user } = setup();
    await user.click(screen.getByRole('button', { name: 'Settings' }));
    const menu = screen.getByRole('menu', { name: 'Settings' });
    const theme = within(menu).getByRole('group', { name: 'Theme' });
    expect(within(theme).getByRole('menuitemradio', { name: 'Dark' })).toHaveAttribute('aria-checked', 'true');

    await user.click(within(theme).getByRole('menuitemradio', { name: 'Light' }));
    expect(useUiStore.getState().theme).toBe('light');
    expect(within(theme).getByRole('menuitemradio', { name: 'Light' })).toHaveAttribute('aria-checked', 'true');
    await user.click(within(theme).getByRole('menuitemradio', { name: 'Match system' }));
    expect(useUiStore.getState().theme).toBe('system');

    const colours = within(menu).getByRole('group', { name: 'Direction colours' });
    await user.click(within(colours).getByRole('menuitemradio', { name: /Colour-blind safe: blue up, orange down/ }));
    expect(useUiStore.getState().palette).toBe('cb');
    await user.click(within(colours).getByRole('menuitemradio', { name: /Classic: green up, red down/ }));
    expect(useUiStore.getState().palette).toBe('classic');
    expect(screen.getByRole('menu', { name: 'Settings' })).toBeInTheDocument();
  });

  it('opens the shortcuts list from the menu and with "?"', async () => {
    const { user } = setup();
    await user.click(screen.getByRole('button', { name: 'Settings' }));
    await user.click(screen.getByRole('menuitem', { name: 'Keyboard shortcuts' }));
    const dialog = screen.getByRole('dialog', { name: 'Keyboard shortcuts' });
    for (const group of SHORTCUT_GROUPS) {
      expect(within(dialog).getByRole('heading', { name: group.title })).toBeInTheDocument();
      for (const entry of group.entries) expect(within(dialog).getAllByText(entry.label).length).toBeGreaterThan(0);
    }
    expect(SHORTCUT_GROUPS.map((group) => group.title)).toEqual(['Global', 'Chart navigation', 'Drawing', 'Trading panel']);
    await user.keyboard('{Escape}');
    expect(screen.queryByRole('dialog', { name: 'Keyboard shortcuts' })).not.toBeInTheDocument();

    await user.keyboard('?');
    expect(screen.getByRole('dialog', { name: 'Keyboard shortcuts' })).toBeInTheDocument();
  });

  it('explains the market data from the menu and from the badge', async () => {
    const { user } = setup();
    await user.click(screen.getByRole('button', { name: /Yahoo Finance · 15 s refresh/ }));
    const dialog = screen.getByRole('dialog', { name: 'About the market data' });
    expect(dialog).toHaveTextContent('requested from Yahoo Finance');
    expect(dialog).toHaveTextContent('delay set by each exchange');
    expect(dialog).toHaveTextContent('never invented values');
    expect(dialog).toHaveTextContent('No bid and ask prices');
    expect(dialog).toHaveTextContent('pretend money');
    expect(dialog).not.toHaveTextContent(/simulat/i);
    const sessions = within(dialog).getByRole('list', { name: 'Regular trading hours' });
    expect(sessions).toHaveTextContent('Mon–Fri 09:30–16:00');
    expect(sessions).toHaveTextContent('Sun 17:00 – Fri 17:00');
    expect(sessions).toHaveTextContent('Always open');
    expect(sessions).toHaveTextContent('New York time');
    expect(sessions).toHaveTextContent(/Your time \(UTC/);
    await user.click(within(dialog).getByRole('button', { name: 'Got it' }));
    expect(screen.queryByRole('dialog', { name: 'About the market data' })).not.toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Settings' }));
    await user.click(screen.getByRole('menuitem', { name: 'About the market data' }));
    expect(useShellStore.getState().aboutOpen).toBe(true);
  });

  it('resets every store and reloads only after confirmation', async () => {
    const { user } = setup();
    useWatchlistStore.getState().createList('Mine');
    useLayoutStore.getState().saveLayoutAs('Kept');
    useUiStore.getState().setTheme('light');

    await user.click(screen.getByRole('button', { name: 'Settings' }));
    await user.click(screen.getByRole('menuitem', { name: 'Reset all data…' }));
    const confirm = screen.getByRole('dialog', { name: 'Reset all data?' });
    expect(within(confirm).getByRole('button', { name: 'Cancel' })).toHaveFocus();
    await user.click(within(confirm).getByRole('button', { name: 'Cancel' }));
    expect(reloadApp).not.toHaveBeenCalled();
    expect(useLayoutStore.getState().layouts).toHaveLength(1);

    await user.click(screen.getByRole('button', { name: 'Settings' }));
    await user.click(screen.getByRole('menuitem', { name: 'Reset all data…' }));
    await user.click(screen.getByRole('button', { name: 'Erase and reload' }));
    expect(useLayoutStore.getState().layouts).toHaveLength(0);
    expect(useWatchlistStore.getState().lists.some((list) => list.name === 'Mine')).toBe(false);
    expect(useUiStore.getState().theme).toBe('dark');
    expect(Object.keys(localStorage).filter((key) => key.startsWith('kestrel:'))).toEqual([]);
    expect(reloadApp).toHaveBeenCalledTimes(1);
  });

  it('adds the layout actions in the phone overflow variant', async () => {
    const { user } = setup('overflow');
    await user.click(screen.getByRole('button', { name: 'More' }));
    const menu = screen.getByRole('menu', { name: 'More' });
    expect(within(menu).getByRole('group', { name: 'Chart layout' })).toBeInTheDocument();
    await user.click(within(menu).getByRole('menuitem', { name: 'Save layout' }));
    expect(screen.getByRole('dialog', { name: 'Save layout as' })).toBeInTheDocument();
  });

  describe('the account', () => {
    let accounts: FakeAccounts;

    beforeEach(() => {
      accounts = installFakeAccounts();
      window.history.replaceState(null, '', '/charts');
    });

    afterEach(() => {
      accounts.uninstall();
    });

    it('offers a visitor the home page, signing up and logging in', async () => {
      await loadAccount();
      const { user } = setup();
      await user.click(screen.getByRole('button', { name: 'Settings' }));
      const group = within(screen.getByRole('menu', { name: 'Settings' })).getByRole('group', { name: 'Kestrel' });
      expect(within(group).getAllByRole('menuitem').map((item) => item.textContent)).toEqual(['Home', 'Sign up', 'Log in']);
      await user.click(within(group).getByRole('menuitem', { name: 'Sign up' }));
      expect(window.location.pathname).toBe('/signup');
    });

    it('offers only the home page on a site without an account database', async () => {
      accounts.uninstall();
      accounts = installFakeAccounts({ configured: false });
      await loadAccount();
      const { user } = setup();
      await user.click(screen.getByRole('button', { name: 'Settings' }));
      const group = within(screen.getByRole('menu', { name: 'Settings' })).getByRole('group', { name: 'Kestrel' });
      expect(within(group).getAllByRole('menuitem').map((item) => item.textContent)).toEqual(['Home']);
      await user.click(within(group).getByRole('menuitem', { name: 'Home' }));
      expect(window.location.pathname).toBe('/');
    });

    it('shows who is signed in, leads to their preferences and logs out without leaving the charts', async () => {
      await signUp({ name: 'Robin', email: 'robin@example.com', password: 'correct horse battery' });
      const { user } = setup();
      await user.click(screen.getByRole('button', { name: 'Settings' }));
      const group = within(screen.getByRole('menu', { name: 'Settings' })).getByRole('group', { name: 'Robin' });
      expect(within(group).getAllByRole('menuitem').map((item) => item.textContent)).toEqual(['Home', 'Preferences and account', 'Log out']);

      await user.click(within(group).getByRole('menuitem', { name: 'Log out' }));
      expect(await screen.findByText('You are logged out')).toBeInTheDocument();
      expect(useAccountStore.getState().status).toBe('guest');
      expect(window.location.pathname).toBe('/charts');
    });
  });
});
