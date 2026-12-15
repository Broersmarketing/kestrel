import type { AccountKv } from './kv.js';
import type { Mailer } from './mail.js';

/** See service.js. Only what the app's tests use is declared. */
export const SESSION_COOKIE: string;
export function createAccountService(options: {
  kv: AccountKv;
  now?: () => number;
  cost?: { N: number; r: number; p: number };
  secureCookies?: boolean;
  mailer?: Mailer | null;
  origin?: string | ((request: Request) => string | null) | null;
}): (request: Request) => Promise<Response>;
export function accountsNotConfigured(): Response;
