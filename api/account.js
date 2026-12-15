/**
 * Vercel Function for '/api/account/*': accounts and their preferences.
 * vercel.json rewrites every path under /api/account/ to this function; the request keeps its
 * original URL. The logic, and what is stored, is in _lib/account/service.js.
 *
 * The data lives in the Upstash Redis database attached to the Vercel project, which provides
 * KV_REST_API_URL and KV_REST_API_TOKEN (or, added by hand, UPSTASH_REDIS_REST_URL and
 * UPSTASH_REDIS_REST_TOKEN). Without them every request is answered "accounts are not set up"
 * and the rest of the site works as before. Production and preview deployments keep their
 * accounts apart with a key prefix.
 *
 * Confirming an email address and resetting a password need to send email: RESEND_API_KEY (from
 * Resend) and EMAIL_FROM (the sender, e.g. 'Kestrel <no-reply@example.com>', on a domain
 * verified at Resend). Without both, the site offers no "Forgot your password?" and does not ask
 * for addresses to be confirmed. The link in an email points at APP_ORIGIN when set, otherwise
 * at the project's production address, and on other deployments at the address the request was
 * made to.
 */
import { upstashKv } from './_lib/account/kv.js';
import { resendMailer } from './_lib/account/mail.js';
import { accountsNotConfigured, createAccountService } from './_lib/account/service.js';

function createHandler(env) {
  const url = env.KV_REST_API_URL || env.UPSTASH_REDIS_REST_URL;
  const token = env.KV_REST_API_TOKEN || env.UPSTASH_REDIS_REST_TOKEN;
  if (!url || !token) return async () => accountsNotConfigured();
  const prefix = `kestrel:${env.VERCEL_ENV || 'development'}:`;
  const mailer = env.RESEND_API_KEY && env.EMAIL_FROM ? resendMailer({ apiKey: env.RESEND_API_KEY, from: env.EMAIL_FROM }) : null;
  const production = env.VERCEL_ENV === 'production' && env.VERCEL_PROJECT_PRODUCTION_URL ? `https://${env.VERCEL_PROJECT_PRODUCTION_URL}` : null;
  return createAccountService({ kv: upstashKv({ url, token, prefix }), mailer, origin: env.APP_ORIGIN || production });
}

const handle = createHandler(process.env);

export function GET(request) {
  return handle(request);
}

export function POST(request) {
  return handle(request);
}

export function PUT(request) {
  return handle(request);
}
