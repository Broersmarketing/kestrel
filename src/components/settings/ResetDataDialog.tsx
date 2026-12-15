import { useAccountStore } from '../../account';
import { resetAllData } from '../../store';
import { ConfirmDialog } from '../../ui';
import { useShellStore } from '../common/shellStore';
import { reloadApp } from './reload';

/**
 * Confirmation for "Reset all data": erases everything Kestrel stores in this browser, then
 * reloads so the app starts from first-run defaults. An account is not stored in this browser:
 * someone signed in stays signed in, and the account's preferences are applied again after the reload.
 */
export function ResetDataDialog() {
  const open = useShellStore((state) => state.resetOpen);
  const setOpen = useShellStore((state) => state.setResetOpen);
  const signedIn = useAccountStore((state) => state.user !== null);
  const erased =
    'This erases your watchlists, saved layouts, drawings, indicator settings, preferences and the paper trading account stored in this browser, then reloads Kestrel. It cannot be undone.';
  return (
    <ConfirmDialog
      open={open}
      title="Reset all data?"
      message={signedIn ? `${erased} Your Kestrel account is kept: you stay logged in, and its look, markets and starting chart are applied again.` : erased}
      confirmLabel="Erase and reload"
      danger
      onCancel={() => setOpen(false)}
      onConfirm={() => {
        setOpen(false);
        resetAllData();
        reloadApp();
      }}
    />
  );
}
