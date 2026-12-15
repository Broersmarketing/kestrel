/**
 * The Yahoo Finance proxy for the deployed site: the production version of the '/api/yahoo'
 * proxy in vite.config.ts.
 *
 * Yahoo Finance sends no CORS headers, so the browser cannot call it directly. The app sends its
 * Yahoo requests to '/api/yahoo/<path>' on its own origin, and this forwards them to
 * query1.finance.yahoo.com. As in the dev proxy, only the path and query are passed on: no
 * browser headers (cookies, origin, client hints), and a plain user agent, because Yahoo answers
 * 429 to browser-looking requests that carry no Yahoo session.
 *
 * Unlike the dev proxy it is public, so it forwards only GET requests for the three endpoints the
 * app uses (chart, spark, search) and refuses everything else. Responses are never cached: the
 * app's polling decides how fresh its prices are.
 *
 * Plain JavaScript on purpose: Vercel compiles TypeScript functions with the project's own
 * TypeScript, and this project uses TypeScript 7. Files and folders under api/ whose names start
 * with '_' are not deployed as functions, so this file is only a module.
 */

export const YAHOO_ORIGIN = 'https://query1.finance.yahoo.com';
export const PROXY_PREFIX = '/api/yahoo';

/** The Yahoo endpoints the app calls (src/data/yahoo.ts): chartPath/chartRangePath, sparkPath, searchPath. */
const ALLOWED = [/^\/v8\/finance\/chart\/[^/]+$/, /^\/v8\/finance\/spark$/, /^\/v1\/finance\/search$/];

/** Yahoo's response headers worth passing back to the browser. */
const PASS_HEADERS = ['content-type'];

/**
 * The Yahoo URL for a request to the proxy, or null when the proxy must not forward it.
 * `requestUrl` is the full URL the function received.
 */
export function upstreamUrl(requestUrl) {
  let url;
  try {
    url = new URL(requestUrl);
  } catch {
    return null;
  }
  if (!url.pathname.startsWith(PROXY_PREFIX + '/')) return null;
  const path = url.pathname.slice(PROXY_PREFIX.length);
  if (!ALLOWED.some((pattern) => pattern.test(path))) return null;
  return YAHOO_ORIGIN + path + url.search;
}

function json(status, body) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' },
  });
}

/**
 * Handles one request to the proxy. `fetchImpl` is the fetch to reach Yahoo with (a parameter so
 * tests can stand in for the network).
 */
export async function handleYahooRequest(request, fetchImpl = fetch) {
  if (request.method !== 'GET' && request.method !== 'HEAD') {
    return json(405, { finance: { error: { code: 'Method Not Allowed', description: 'Only GET requests are forwarded.' } } });
  }
  const target = upstreamUrl(request.url);
  if (target === null) {
    return json(404, { finance: { error: { code: 'Not Found', description: 'This path is not forwarded to Yahoo Finance.' } } });
  }
  let upstream;
  try {
    upstream = await fetchImpl(target, {
      method: request.method,
      headers: { accept: 'application/json', 'user-agent': 'Mozilla/5.0' },
      signal: request.signal,
    });
  } catch {
    return json(502, { finance: { error: { code: 'Bad Gateway', description: 'Yahoo Finance could not be reached.' } } });
  }
  const headers = new Headers({ 'cache-control': 'no-store' });
  for (const name of PASS_HEADERS) {
    const value = upstream.headers.get(name);
    if (value !== null) headers.set(name, value);
  }
  return new Response(request.method === 'HEAD' ? null : upstream.body, { status: upstream.status, headers });
}
