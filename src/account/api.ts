/**
 * The browser's side of the account service ('/api/account/*', see api/_lib/account/service.js).
 * Every call resolves, also when the network or the service fails: the result says what happened
 * in words that can be shown to the person using the form.
 */
import { sanitizePreferences } from './preferences';
import type { Preferences } from './preferences';

/** An account as the browser knows it. */
export interface AccountUser {
  id: string;
  email: string;
  /** Whether the address was confirmed through an emailed link. */
  emailVerified: boolean;
  name: string;
  preferences: Preferences;
  /** When the account was made, unix ms. */
  createdAt: number;
}

/**
 * Why a call failed. 'signed-out': no session. 'not-configured': this site has no account
 * database. 'network': the service could not be reached. Others come from the service
 * ('invalid', 'email-taken', 'wrong-credentials', 'wrong-password', 'rate-limited', 'unavailable',
 * for password resets 'reset-unavailable', 'reset-expired', 'mail-failed', and for confirming an
 * email address 'verify-unavailable', 'verify-expired', 'mail-failed').
 */
export interface AccountFailure {
  ok: false;
  code: string;
  message: string;
  /** The form field the message belongs to, when it belongs to one. */
  field?: string;
}

export type AccountResult<T> = { ok: true; value: T } | AccountFailure;

const BASE = '/api/account';

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function toUser(raw: unknown): AccountUser | null {
  if (!isRecord(raw) || typeof raw.id !== 'string' || typeof raw.email !== 'string' || typeof raw.name !== 'string') return null;
  return {
    id: raw.id,
    email: raw.email,
    emailVerified: raw.emailVerified === true,
    name: raw.name,
    preferences: sanitizePreferences(raw.preferences),
    createdAt: typeof raw.createdAt === 'number' ? raw.createdAt : 0,
  };
}

const BROKEN_ANSWER = 'The account service is not answering properly. Try again in a moment.';

/** The `features` object of an answer: present on '/me', signed in or not. */
type Features = { features?: Record<string, unknown> };

async function send(method: 'GET' | 'POST' | 'PUT', path: string, body?: unknown): Promise<AccountResult<unknown> & Features> {
  let response: Response;
  try {
    response = await fetch(BASE + path, {
      method,
      credentials: 'same-origin',
      headers: body === undefined ? { accept: 'application/json' } : { accept: 'application/json', 'content-type': 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  } catch {
    return { ok: false, code: 'network', message: 'Kestrel could not reach its account service. Check your connection, then try again.' };
  }
  let payload: unknown = null;
  try {
    payload = await response.json();
  } catch {
    // Handled below: an answer without JSON is a failure whatever its status.
  }
  const features = isRecord(payload) && isRecord(payload.features) ? { features: payload.features } : {};
  if (response.ok && isRecord(payload)) return { ok: true, value: payload, ...features };
  const error = isRecord(payload) && isRecord(payload.error) ? payload.error : {};
  return {
    ok: false,
    code: typeof error.code === 'string' ? error.code : 'unavailable',
    message: typeof error.message === 'string' ? error.message : BROKEN_ANSWER,
    ...(typeof error.field === 'string' ? { field: error.field } : {}),
    ...features,
  };
}

async function sendForUser(method: 'GET' | 'POST' | 'PUT', path: string, body?: unknown): Promise<AccountResult<AccountUser>> {
  const { features: _features, ...result } = await send(method, path, body);
  if (!result.ok) return result;
  const user = toUser((result.value as Record<string, unknown>).user);
  return user ? { ok: true, value: user } : { ok: false, code: 'unavailable', message: BROKEN_ANSWER };
}

async function sendForNothing(path: string, body?: unknown): Promise<AccountResult<null>> {
  const { features: _features, ...result } = await send('POST', path, body ?? {});
  return result.ok ? { ok: true, value: null } : result;
}

/** What a sign-up form sends. */
export interface SignUpDetails {
  name: string;
  email: string;
  password: string;
  preferences: Preferences;
}

/** What the service says about a visit: who is signed in, and what this site offers. */
export type SessionAnswer = AccountResult<AccountUser> & {
  /** Whether this site can email a link to reset a forgotten password. */
  passwordReset: boolean;
  /** Whether this site can email a link that confirms an address. */
  emailVerification: boolean;
};

/** The signed-in account, or a 'signed-out' failure. */
export async function fetchAccount(): Promise<SessionAnswer> {
  const { features, ...result } = await send('GET', '/me');
  const offers = { passwordReset: features?.passwordReset === true, emailVerification: features?.emailVerification === true };
  if (!result.ok) return { ...result, ...offers };
  const user = toUser((result.value as Record<string, unknown>).user);
  return user ? { ok: true, value: user, ...offers } : { ok: false, code: 'unavailable', message: BROKEN_ANSWER, ...offers };
}
export const requestSignUp = (details: SignUpDetails): Promise<AccountResult<AccountUser>> => sendForUser('POST', '/signup', details);
export const requestLogIn = (email: string, password: string): Promise<AccountResult<AccountUser>> => sendForUser('POST', '/login', { email, password });
export const requestLogOut = (): Promise<AccountResult<null>> => sendForNothing('/logout');
export const requestProfile = (patch: { name?: string; preferences?: Preferences }): Promise<AccountResult<AccountUser>> => sendForUser('PUT', '/profile', patch);
export const requestPasswordChange = (currentPassword: string, newPassword: string): Promise<AccountResult<AccountUser>> =>
  sendForUser('POST', '/password', { currentPassword, newPassword });
export const requestDeletion = (password: string): Promise<AccountResult<null>> => sendForNothing('/delete', { password });
/** Asks for an email with a link to choose a new password. Succeeds whether or not the address has an account. */
export const requestResetLink = (email: string): Promise<AccountResult<null>> => sendForNothing('/forgot', { email });
/** Sets a new password with the token of an emailed link. */
export const requestPasswordReset = (token: string, password: string): Promise<AccountResult<null>> => sendForNothing('/reset', { token, password });
/** Confirms an email address with the token of an emailed link. Needs no session. */
export const requestEmailConfirmation = (token: string): Promise<AccountResult<null>> => sendForNothing('/verify', { token });
/** Asks for a new confirmation link for the signed-in account. Answers with the account, confirmed or not. */
export const requestConfirmationLink = (): Promise<AccountResult<AccountUser>> => sendForUser('POST', '/verify-link', {});
