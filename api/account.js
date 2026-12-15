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
 */
import { upstashKv } from './_lib/account/kv.js';
import { accountsNotConfigured, createAccountService } from './_lib/account/service.js';

function createHandler(env) {
  const url = env.KV_REST_API_URL || env.UPSTASH_REDIS_REST_URL;
  const token = env.KV_REST_API_TOKEN || env.UPSTASH_REDIS_REST_TOKEN;
  if (!url || !token) return async () => accountsNotConfigured();
  const prefix = `kestrel:${env.VERCEL_ENV || 'development'}:`;
  return createAccountService({ kv: upstashKv({ url, token, prefix }) });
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
