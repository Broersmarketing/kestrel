/**
 * Who is signed in, and the actions of an account: sign up, log in, log out, save the profile,
 * change the password, delete the account.
 *
 * The session itself is a cookie the scripts cannot read; this store holds what the account
 * service says about it. Until the service has answered once the status is 'checking'. To keep
 * the home page from flashing its signed-out version on every visit, the name of the account
 * last seen in this browser is remembered under `kestrel:account` and shown meanwhile.
 *
 * Preferences are applied to the workspace as they arrive (see ./apply): the look always, the
 * starting chart and the "My markets" watchlist the first time an account is used in a browser.
 */
import { create } from 'zustand';
import { readRaw, removeRaw, storageKey, writeRaw } from '../store/storage';
import { fetchAccount, requestDeletion, requestLogIn, requestLogOut, requestPasswordChange, requestProfile, requestSignUp } from './api';
import type { AccountFailure, AccountResult, AccountUser } from './api';
import { applyLook, applyPreferences, currentPreferences } from './apply';
import type { Preferences } from './preferences';

/** 'checking' until the account service has answered once. */
export type AccountStatus = 'checking' | 'guest' | 'signedIn';

/** State of `useAccountStore`. */
export interface AccountState {
  status: AccountStatus;
  user: AccountUser | null;
  /** While 'checking': the name of the account this browser was last signed in to, if any. */
  expectedName: string | null;
  /** False once the service has said this site has no account database. */
  available: boolean;
}

const HINT_KEY = storageKey('account');

interface Hint {
  id: string;
  name: string;
  /** The account whose chart and markets preferences were last applied to this browser. */
  appliedFor: string | null;
}

function readHint(): Hint | null {
  const raw = readRaw(HINT_KEY);
  if (raw === null) return null;
  try {
    const parsed: unknown = JSON.parse(raw);
    if (typeof parsed !== 'object' || parsed === null) return null;
    const { id, name, appliedFor } = parsed as Record<string, unknown>;
    if (typeof id !== 'string' || typeof name !== 'string') return null;
    return { id, name, appliedFor: typeof appliedFor === 'string' ? appliedFor : null };
  } catch {
    return null;
  }
}

function writeHint(hint: Hint): void {
  writeRaw(HINT_KEY, JSON.stringify(hint));
}

function initialState(): AccountState {
  return { status: 'checking', user: null, expectedName: readHint()?.name ?? null, available: true };
}

/** Account store hook. Change it through the functions of this module. */
export const useAccountStore = create<AccountState>()(() => initialState());

/** Back to "nobody known yet". Used by tests. */
export function resetAccountStore(): void {
  loading = null;
  useAccountStore.setState({ status: 'checking', user: null, expectedName: null, available: true });
}

/**
 * Takes over a profile from the service. The look is applied; so are the starting chart and the
 * markets list when `full` is set or this browser has not had this account's applied yet.
 */
function signedIn(user: AccountUser, full = false): void {
  const hint = readHint();
  const first = hint?.appliedFor !== user.id;
  if (full || first) applyPreferences(user.preferences);
  else applyLook(user.preferences);
  writeHint({ id: user.id, name: user.name, appliedFor: user.id });
  useAccountStore.setState({ status: 'signedIn', user, expectedName: null });
}

function signedOut(): void {
  removeRaw(HINT_KEY);
  useAccountStore.setState({ status: 'guest', user: null, expectedName: null });
}

/** A session that ended elsewhere (expired, password changed on another device) shows up as this failure. */
function noteFailure(failure: AccountFailure): void {
  if (failure.code === 'signed-out') signedOut();
  if (failure.code === 'not-configured') useAccountStore.setState({ available: false });
}

let loading: Promise<void> | null = null;

/**
 * Asks the service who is signed in. Called once at start-up; calls made while one is running
 * share it. When the service cannot be reached the visitor is treated as signed out for this
 * visit, and the remembered name is kept for the next one.
 */
export function loadAccount(): Promise<void> {
  loading ??= fetchAccount().then((result) => {
    loading = null;
    if (result.ok) {
      signedIn(result.value);
      return;
    }
    if (result.code === 'signed-out') signedOut();
    else useAccountStore.setState({ status: 'guest', user: null, expectedName: null, available: result.code !== 'not-configured' });
  });
  return loading;
}

/** Creates an account that starts from this browser's look and chart, and signs in. */
export async function signUp(details: { name: string; email: string; password: string }): Promise<AccountResult<AccountUser>> {
  const result = await requestSignUp({ ...details, preferences: currentPreferences() });
  if (result.ok) signedIn(result.value);
  else noteFailure(result);
  return result;
}

export async function logIn(email: string, password: string): Promise<AccountResult<AccountUser>> {
  const result = await requestLogIn(email, password);
  if (result.ok) signedIn(result.value);
  else if (result.code === 'not-configured') noteFailure(result);
  return result;
}

/** Signs out here even when the service cannot be told: the workspace stays as it is. */
export async function logOut(): Promise<void> {
  await requestLogOut();
  signedOut();
}

/**
 * Saves the name and/or preferences. With `apply`, saved preferences are put to work in full
 * (starting chart and markets list too); otherwise only the look follows.
 */
export async function saveProfile(patch: { name?: string; preferences?: Preferences }, options: { apply?: boolean } = {}): Promise<AccountResult<AccountUser>> {
  const result = await requestProfile(patch);
  if (result.ok) signedIn(result.value, options.apply === true && patch.preferences !== undefined);
  else noteFailure(result);
  return result;
}

export async function changePassword(currentPassword: string, newPassword: string): Promise<AccountResult<AccountUser>> {
  const result = await requestPasswordChange(currentPassword, newPassword);
  if (!result.ok) noteFailure(result);
  return result;
}

/** Deletes the account and everything stored for it, and signs out. This browser's workspace stays. */
export async function deleteAccount(password: string): Promise<AccountResult<null>> {
  const result = await requestDeletion(password);
  if (result.ok) signedOut();
  else noteFailure(result);
  return result;
}
