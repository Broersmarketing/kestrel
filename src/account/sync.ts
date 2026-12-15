/**
 * Keeps a signed-in account's look in step with the app: choosing another theme or other
 * direction colours anywhere (the settings menu, a keyboard shortcut) saves it to the profile, so
 * the next browser the account is used in looks the same.
 *
 * It also notices an email address confirmed elsewhere: the emailed link usually opens in another
 * tab, so a tab that still asks for the address to be confirmed reads the profile again when it
 * is looked at.
 */
import { useUiStore } from '../store';
import { loadAccount, saveProfile, useAccountStore } from './accountStore';

/** Changes made in quick succession (clicking through the themes) are saved once. */
const SAVE_DELAY_MS = 800;

let running: (() => void) | null = null;

/**
 * Starts the account for this visit: asks the service who is signed in, and from then on saves
 * look changes to the profile. Idempotent like `startServices`: while running, further calls
 * return the same stop function.
 */
export function startAccount(): () => void {
  if (running) return running;
  let timer: ReturnType<typeof setTimeout> | null = null;

  const save = (): void => {
    timer = null;
    const { status, user } = useAccountStore.getState();
    if (status !== 'signedIn' || !user) return;
    const { theme, palette } = useUiStore.getState();
    if (user.preferences.theme === theme && user.preferences.palette === palette) return;
    void saveProfile({ preferences: { ...user.preferences, theme, palette } });
  };

  const unsubscribe = useUiStore.subscribe((state, previous) => {
    if (state.theme === previous.theme && state.palette === previous.palette) return;
    if (useAccountStore.getState().status !== 'signedIn') return;
    if (timer !== null) clearTimeout(timer);
    timer = setTimeout(save, SAVE_DELAY_MS);
  });
  const recheck = (): void => {
    if (document.visibilityState !== 'visible') return;
    const { status, user, canVerify } = useAccountStore.getState();
    if (status === 'signedIn' && user && !user.emailVerified && canVerify) void loadAccount();
  };
  document.addEventListener('visibilitychange', recheck);
  void loadAccount();

  const stop = (): void => {
    if (running !== stop) return;
    running = null;
    unsubscribe();
    document.removeEventListener('visibilitychange', recheck);
    if (timer !== null) clearTimeout(timer);
  };
  running = stop;
  return stop;
}
