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
  name: string;
  preferences: Preferences;
  /** When the account was made, unix ms. */
  createdAt: number;
}

/**
 * Why a call failed. 'signed-out': no session. 'not-configured': this site has no account
 * database. 'network': the service could not be reached. Others come from the service
 * ('invalid', 'email-taken', 'wrong-credentials', 'wrong-password', 'rate-limited', 'unavailable').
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
    name: raw.name,
    preferences: sanitizePreferences(raw.preferences),
    createdAt: typeof raw.createdAt === 'number' ? raw.createdAt : 0,
  };
}

async function send(method: 'GET' | 'POST' | 'PUT', path: string, body?: unknown): Promise<AccountResult<unknown>> {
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
  if (response.ok && isRecord(payload)) return { ok: true, value: payload };
  const error = isRecord(payload) && isRecord(payload.error) ? payload.error : {};
  return {
    ok: false,
    code: typeof error.code === 'string' ? error.code : 'unavailable',
    message: typeof error.message === 'string' ? error.message : 'The account service is not answering properly. Try again in a moment.',
    ...(typeof error.field === 'string' ? { field: error.field } : {}),
  };
}

async function sendForUser(method: 'GET' | 'POST' | 'PUT', path: string, body?: unknown): Promise<AccountResult<AccountUser>> {
  const result = await send(method, path, body);
  if (!result.ok) return result;
  const user = toUser((result.value as Record<string, unknown>).user);
  return user ? { ok: true, value: user } : { ok: false, code: 'unavailable', message: 'The account service is not answering properly. Try again in a moment.' };
}

async function sendForNothing(path: string, body?: unknown): Promise<AccountResult<null>> {
  const result = await send('POST', path, body ?? {});
  return result.ok ? { ok: true, value: null } : result;
}

/** What a sign-up form sends. */
export interface SignUpDetails {
  name: string;
  email: string;
  password: string;
  preferences: Preferences;
}

/** The signed-in account, or a 'signed-out' failure. */
export const fetchAccount = (): Promise<AccountResult<AccountUser>> => sendForUser('GET', '/me');
export const requestSignUp = (details: SignUpDetails): Promise<AccountResult<AccountUser>> => sendForUser('POST', '/signup', details);
export const requestLogIn = (email: string, password: string): Promise<AccountResult<AccountUser>> => sendForUser('POST', '/login', { email, password });
export const requestLogOut = (): Promise<AccountResult<null>> => sendForNothing('/logout');
export const requestProfile = (patch: { name?: string; preferences?: Preferences }): Promise<AccountResult<AccountUser>> => sendForUser('PUT', '/profile', patch);
export const requestPasswordChange = (currentPassword: string, newPassword: string): Promise<AccountResult<AccountUser>> =>
  sendForUser('POST', '/password', { currentPassword, newPassword });
export const requestDeletion = (password: string): Promise<AccountResult<null>> => sendForNothing('/delete', { password });
