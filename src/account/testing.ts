/**
 * Test support for accounts: the real account service (api/_lib/account), running in the test
 * process on an in-memory store, answering the app's `fetch` calls to '/api/account/*' the way
 * the deployed function does, cookie included. Never imported by application code.
 */
import { memoryKv } from '../../api/_lib/account/kv.js';
import type { AccountKv } from '../../api/_lib/account/kv.js';
import { SESSION_COOKIE, accountsNotConfigured, createAccountService } from '../../api/_lib/account/service.js';
import { resetAccountStore } from './accountStore';

/** A running fake account service. */
export interface FakeAccounts {
  /** What the service has stored. */
  kv: AccountKv;
  /** Paths requested so far, e.g. 'POST /signup'. */
  requests: string[];
  /** Whether this "browser" holds a session cookie. */
  hasSession(): boolean;
  /** Drops the session cookie, as if it expired or was ended from another browser. */
  dropSession(): void;
  /** Makes every request fail like a lost connection (`true`), or work again (`false`). */
  setOffline(offline: boolean): void;
  /** Puts the real `fetch` back and forgets who was signed in. */
  uninstall(): void;
}

/**
 * Replaces `fetch` for '/api/account/*'. With `configured: false` the service answers like a site
 * without an account database. Passwords are hashed with settings far too cheap for real use.
 */
export function installFakeAccounts(options: { configured?: boolean } = {}): FakeAccounts {
  const kv = memoryKv();
  const service = options.configured === false ? async () => accountsNotConfigured() : createAccountService({ kv, cost: { N: 16, r: 1, p: 1 } });
  const requests: string[] = [];
  let cookie: string | null = null;
  let offline = false;
  const original = globalThis.fetch;

  globalThis.fetch = (async (input: RequestInfo | URL, init: RequestInit = {}) => {
    const path = typeof input === 'string' ? input : input instanceof URL ? input.pathname : input.url;
    if (!path.startsWith('/api/account')) throw new Error(`Unexpected request in a test: ${path}`);
    requests.push(`${init.method ?? 'GET'} ${path.slice('/api/account'.length)}`);
    if (offline) throw new TypeError('Failed to fetch');
    const headers = new Headers(init.headers);
    headers.set('origin', 'http://localhost');
    if (cookie) headers.set('cookie', cookie);
    const response = await service(new Request(`http://localhost${path}`, { method: init.method, headers, body: init.body }));
    const set = response.headers.get('set-cookie');
    if (set) {
      const pair = set.split(';')[0];
      cookie = pair === `${SESSION_COOKIE}=` ? null : pair;
    }
    return response;
  }) as typeof fetch;

  resetAccountStore();
  return {
    kv,
    requests,
    hasSession: () => cookie !== null,
    dropSession: () => {
      cookie = null;
    },
    setOffline: (value) => {
      offline = value;
    },
    uninstall: () => {
      globalThis.fetch = original;
      resetAccountStore();
    },
  };
}
