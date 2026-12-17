/**
 * Vercel Function for '/api/yahoo/*': forwards the app's Yahoo Finance requests.
 * vercel.json rewrites every path under /api/yahoo/ to this function; the request keeps its
 * original URL. The logic, and why it exists, is in _lib/yahooProxy.js.
 */
import { handleYahooRequest } from './_lib/yahooProxy.js';

export function GET(request) {
  return handleYahooRequest(request);
}

export function HEAD(request) {
  return handleYahooRequest(request);
}
