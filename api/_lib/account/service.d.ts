import type { AccountKv } from './kv.js';

/** See service.js. Only what the app's tests use is declared. */
export const SESSION_COOKIE: string;
export function createAccountService(options: {
  kv: AccountKv;
  now?: () => number;
  cost?: { N: number; r: number; p: number };
  secureCookies?: boolean;
}): (request: Request) => Promise<Response>;
export function accountsNotConfigured(): Response;
