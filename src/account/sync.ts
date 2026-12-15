/**
 * Keeps a signed-in account's look in step with the app: choosing another theme or other
 * direction colours anywhere (the settings menu, a keyboard shortcut) saves it to the profile, so
 * the next browser the account is used in looks the same.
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
  void loadAccount();

  const stop = (): void => {
    if (running !== stop) return;
    running = null;
    unsubscribe();
    if (timer !== null) clearTimeout(timer);
  };
  running = stop;
  return stop;
}
