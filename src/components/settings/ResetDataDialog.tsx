import { resetAllData } from '../../store';
import { ConfirmDialog } from '../../ui';
import { useShellStore } from '../common/shellStore';
import { reloadApp } from './reload';

/**
 * Confirmation for "Reset all data": erases everything Kestrel stores in this browser, then
 * reloads so the app starts from first-run defaults.
 */
export function ResetDataDialog() {
  const open = useShellStore((state) => state.resetOpen);
  const setOpen = useShellStore((state) => state.setResetOpen);
  return (
    <ConfirmDialog
      open={open}
      title="Reset all data?"
      message="This erases your watchlists, saved layouts, drawings, indicator settings, preferences and the paper trading account stored in this browser, then reloads Kestrel. It cannot be undone."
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
