import { logOut, useAccountStore } from '../../account';
import { navigate } from '../../app/router';
import { useUiStore } from '../../store';
import type { PaletteId, ThemePreference } from '../../store';
import { IconButton, Menu, MenuGroup, MenuItem, MenuRadioItem, MenuSeparator, toast } from '../../ui';
import type { IconName } from '../../ui';
import { copySnapshot, downloadSnapshot } from '../chart/lib/snapshot';
import { useShellStore } from '../common/shellStore';
import { openManageLayouts, openSaveLayoutAs, saveLayout } from '../layouts/layoutActions';
import { HOTKEYS } from './shortcuts';

/** Props for {@link SettingsMenu}. */
export interface SettingsMenuProps {
  /**
   * 'settings' (default) is the gear-style menu of the desktop and tablet top bar. 'overflow' is
   * the phone's "more" menu: the same settings preceded by the layout and chart actions that have
   * no room in the compact top bar.
   */
  variant?: 'settings' | 'overflow';
}

const THEMES: readonly { value: ThemePreference; label: string; icon: IconName }[] = [
  { value: 'dark', label: 'Dark', icon: 'moon' },
  { value: 'light', label: 'Light', icon: 'sun' },
  { value: 'system', label: 'Match system', icon: 'contrast' },
];

const PALETTES: readonly { value: PaletteId; label: string }[] = [
  { value: 'classic', label: 'Classic: green up, red down' },
  { value: 'cb', label: 'Colour-blind safe: blue up, orange down' },
];

/** Logs out without leaving the charts: the workspace belongs to the browser, not the account. */
async function logOutHere(): Promise<void> {
  await logOut();
  toast({ title: 'You are logged out', description: 'Your watchlists, drawings and paper trades are still in this browser.' });
}

/**
 * The account's part of the menu: the home page, and preferences and logging out for someone
 * signed in, or logging in and signing up for a visitor (left out on a site without accounts).
 */
function AccountItems() {
  const status = useAccountStore((state) => state.status);
  const user = useAccountStore((state) => state.user);
  const available = useAccountStore((state) => state.available);
  return (
    <MenuGroup label={user ? user.name : 'Kestrel'}>
      <MenuItem icon="home" onSelect={() => navigate('home')}>
        Home
      </MenuItem>
      {user ? (
        <>
          <MenuItem icon="user" onSelect={() => navigate('account')}>
            Preferences and account
          </MenuItem>
          <MenuItem icon="log-out" onSelect={() => void logOutHere()}>
            Log out
          </MenuItem>
        </>
      ) : status === 'guest' && available ? (
        <>
          <MenuItem icon="user" onSelect={() => navigate('signup')}>
            Sign up
          </MenuItem>
          <MenuItem icon="arrow-right" onSelect={() => navigate('login')}>
            Log in
          </MenuItem>
        </>
      ) : null}
    </MenuGroup>
  );
}

/**
 * App settings as a menu: the account, theme, direction colours, the keyboard-shortcuts list, the
 * explanation of the market data and "Reset all data". The dialogs it opens are rendered by the
 * app shell.
 */
export function SettingsMenu({ variant = 'settings' }: SettingsMenuProps) {
  const theme = useUiStore((state) => state.theme);
  const palette = useUiStore((state) => state.palette);
  const setTheme = useUiStore((state) => state.setTheme);
  const setPalette = useUiStore((state) => state.setPalette);
  const openDialog = useUiStore((state) => state.openDialog);
  const setAboutOpen = useShellStore((state) => state.setAboutOpen);
  const setResetOpen = useShellStore((state) => state.setResetOpen);
  const overflow = variant === 'overflow';

  return (
    <Menu
      label={overflow ? 'More' : 'Settings'}
      placement="bottom-end"
      trigger={<IconButton icon={overflow ? 'more' : 'sliders'} label={overflow ? 'More' : 'Settings'} tooltipPlacement="bottom" />}
    >
      {overflow ? (
        <>
          <MenuGroup label="Chart layout">
            <MenuItem icon="save" onSelect={saveLayout}>
              Save layout
            </MenuItem>
            <MenuItem icon="copy" onSelect={openSaveLayoutAs}>
              Save layout as…
            </MenuItem>
            <MenuItem icon="layout" onSelect={openManageLayouts}>
              Saved layouts…
            </MenuItem>
          </MenuGroup>
          <MenuSeparator />
          <MenuGroup label="Chart">
            <MenuItem icon="bolt" onSelect={() => openDialog('quickSearch')}>
              Quick search…
            </MenuItem>
            <MenuItem icon="gear" onSelect={() => openDialog('chartSettings')}>
              Chart settings…
            </MenuItem>
            <MenuItem icon="download" onSelect={() => void downloadSnapshot()}>
              Download chart image
            </MenuItem>
            <MenuItem icon="copy" onSelect={() => void copySnapshot()}>
              Copy chart image
            </MenuItem>
          </MenuGroup>
          <MenuSeparator />
        </>
      ) : null}
      <AccountItems />
      <MenuSeparator />
      <MenuGroup label="Theme">
        {THEMES.map((option) => (
          <MenuRadioItem key={option.value} checked={theme === option.value} icon={option.icon} closeOnSelect={false} onSelect={() => setTheme(option.value)}>
            {option.label}
          </MenuRadioItem>
        ))}
      </MenuGroup>
      <MenuSeparator />
      <MenuGroup label="Direction colours">
        {PALETTES.map((option) => (
          <MenuRadioItem key={option.value} checked={palette === option.value} closeOnSelect={false} onSelect={() => setPalette(option.value)}>
            {option.label}
          </MenuRadioItem>
        ))}
      </MenuGroup>
      <MenuSeparator />
      <MenuItem icon="keyboard" shortcut={HOTKEYS.shortcuts[0]} onSelect={() => openDialog('shortcuts')}>
        Keyboard shortcuts
      </MenuItem>
      <MenuItem icon="info" onSelect={() => setAboutOpen(true)}>
        About the market data
      </MenuItem>
      <MenuSeparator />
      <MenuItem icon="trash" destructive onSelect={() => setResetOpen(true)}>
        Reset all data…
      </MenuItem>
    </Menu>
  );
}
