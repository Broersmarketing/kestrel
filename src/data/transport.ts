/**
 * The one place the data layer talks to the network.
 *
 * Three providers are reached in two ways, chosen by the request path:
 *  - Yahoo Finance sends no CORS headers, so the browser cannot call it directly. Its requests go
 *    to a same-origin proxy path (default '/api/yahoo', see vite.config.ts) that forwards them.
 *    The base path can be changed with the VITE_YAHOO_PROXY environment variable.
 *  - Binance's public futures API (paths under '/fapi/' and '/futures/data/') allows cross-origin
 *    requests, so the browser calls it directly. The base URL can be changed with VITE_BINANCE_API, for example
 *    to route it through a proxy where Binance is not reachable.
 *  - Binance's spot market data (paths under '/api/v3/') is called directly too, on Binance's
 *    market-data-only host data-api.binance.vision (VITE_BINANCE_SPOT_API to change it).
 *
 * This module also limits concurrency per provider, classifies failures and tracks whether each
 * provider is currently reachable, so the UI can say so instead of showing stale numbers silently.
 */
import type { DataSourceId } from '../types';
import { isStreamLive, onStreamEvent } from './stream';

/**
 * Why a request failed. 'request' means the source answered but rejected this particular request;
 * 'blocked' means the source refuses to serve this network location.
 */
export type DataErrorKind = 'network' | 'rate-limit' | 'server' | 'blocked' | 'request' | 'not-found';

/** Error thrown for every failed data request. */
export class DataError extends Error {
  readonly kind: DataErrorKind;
  constructor(kind: DataErrorKind, message: string) {
    super(message);
    this.name = 'DataError';
    this.kind = kind;
  }
}

/**
 * Fetches `path` (starting with '/', relative to the provider's API root; '/fapi/...' and
 * '/futures/data/...' are Binance,
 * everything else Yahoo Finance) and resolves with the parsed JSON.
 */
export type DataTransport = (path: string, signal?: AbortSignal) => Promise<unknown>;

/** Reachability of a data source, for status displays. */
export interface DataStatus {
  /** 'idle' until the first request settles. */
  state: 'idle' | 'ok' | 'error';
  /** When a request last succeeded (unix ms), or null. */
  lastSuccessAt: number | null;
  /** Plain-language reason for the current error state, or null. */
  message: string | null;
}

const SOURCE_IDS: readonly DataSourceId[] = ['yahoo', 'binance', 'binance-spot'];
const SOURCE_NAMES: Record<DataSourceId, string> = { yahoo: 'Yahoo Finance', binance: 'Binance', 'binance-spot': 'Binance Spot' };
const MAX_CONCURRENT: Record<DataSourceId, number> = { yahoo: 4, binance: 6, 'binance-spot': 6 };

const env = import.meta.env as Record<string, string | boolean | undefined>;

function baseFrom(name: string, fallback: string): string {
  const value = env[name];
  return typeof value === 'string' && value !== '' ? value.replace(/\/+$/, '') : fallback;
}

const BASES: Record<DataSourceId, string> = {
  yahoo: baseFrom('VITE_YAHOO_PROXY', '/api/yahoo'),
  binance: baseFrom('VITE_BINANCE_API', 'https://fapi.binance.com'),
  'binance-spot': baseFrom('VITE_BINANCE_SPOT_API', 'https://data-api.binance.vision'),
};

const IDLE: DataStatus = Object.freeze({ state: 'idle', lastSuccessAt: null, message: null });

interface Limiter {
  running: number;
  readonly waiting: Array<() => void>;
}

let customTransport: DataTransport | null = null;
let statuses: Record<DataSourceId, DataStatus> = { yahoo: IDLE, binance: IDLE, 'binance-spot': IDLE };
let combined: DataStatus = IDLE;
const statusListeners = new Set<() => void>();
const limiters: Record<DataSourceId, Limiter> = {
  yahoo: { running: 0, waiting: [] },
  binance: { running: 0, waiting: [] },
  'binance-spot': { running: 0, waiting: [] },
};

/** The provider a request path belongs to. */
export function sourceOfPath(path: string): DataSourceId {
  if (path.startsWith('/fapi/') || path.startsWith('/futures/data/')) return 'binance';
  // Everything else is Yahoo Finance: /v8/finance/chart, /v8/finance/spark, /v1/finance/search.
  return path.startsWith('/api/v3/') ? 'binance-spot' : 'yahoo';
}

/** An Error named 'AbortError', matching what fetch rejects with. */
export function abortError(): Error {
  const error = new Error('The request was aborted.');
  error.name = 'AbortError';
  return error;
}

/** True for the rejection of an aborted request. */
export function isAbortError(error: unknown): boolean {
  return typeof error === 'object' && error !== null && (error as { name?: unknown }).name === 'AbortError';
}

function describe(json: unknown): string | null {
  if (typeof json !== 'object' || json === null) return null;
  const root = json as Record<string, unknown>;
  // Binance: { code: -1121, msg: 'Invalid symbol.' }
  if (typeof root.msg === 'string' && root.msg !== '') return root.msg;
  // Yahoo: { chart: { error: { description } } }
  const holder = (root.chart ?? root.spark ?? root.finance) as Record<string, unknown> | undefined;
  const error = holder && typeof holder === 'object' ? (holder.error as Record<string, unknown> | null | undefined) : undefined;
  return error && typeof error.description === 'string' ? error.description : null;
}

const httpTransport: DataTransport = async (path, signal) => {
  if (env.MODE === 'test') {
    throw new DataError('network', 'Network access is disabled in tests. Install a transport with setDataTransport().');
  }
  const source = sourceOfPath(path);
  const name = SOURCE_NAMES[source];
  let response: Response;
  try {
    response = await fetch(BASES[source] + path, { signal, headers: { accept: 'application/json' } });
  } catch (error) {
    if (isAbortError(error)) throw error;
    throw new DataError('network', `${name} could not be reached.`);
  }
  // 418 is what Binance answers after repeated rate-limit violations.
  if (response.status === 429 || response.status === 418) throw new DataError('rate-limit', `${name} is limiting requests right now.`);
  if (response.status === 451) throw new DataError('blocked', `${name} does not serve this network location.`);
  let json: unknown = null;
  try {
    json = await response.json();
  } catch {
    json = null;
  }
  if (response.ok && json !== null) return json;
  const detail = describe(json);
  if (response.status === 404) throw new DataError('not-found', detail ?? `${name} has no data for this request.`);
  if (response.status >= 500 || json === null) {
    throw new DataError('server', `${name} answered with an error (HTTP ${response.status}).`);
  }
  throw new DataError('request', detail ?? `The request was rejected (HTTP ${response.status}).`);
};

function combine(): DataStatus {
  let lastSuccessAt: number | null = null;
  let message: string | null = null;
  let anyOk = false;
  for (const id of SOURCE_IDS) {
    const status = statuses[id];
    if (status.lastSuccessAt !== null && (lastSuccessAt === null || status.lastSuccessAt > lastSuccessAt)) lastSuccessAt = status.lastSuccessAt;
    if (status.state === 'error') message ??= status.message;
    if (status.state === 'ok') anyOk = true;
  }
  return { state: message !== null ? 'error' : anyOk ? 'ok' : 'idle', lastSuccessAt, message };
}

function setStatus(source: DataSourceId, next: DataStatus): void {
  const current = statuses[source];
  if (next.state === current.state && next.message === current.message && next.lastSuccessAt === current.lastSuccessAt) return;
  statuses = { ...statuses, [source]: next };
  combined = combine();
  for (const listener of Array.from(statusListeners)) listener();
}

function acquire(limiter: Limiter, max: number, signal?: AbortSignal): Promise<void> {
  if (signal?.aborted) return Promise.reject(abortError());
  if (limiter.running < max) {
    limiter.running += 1;
    return Promise.resolve();
  }
  return new Promise<void>((resolve, reject) => {
    const start = (): void => {
      signal?.removeEventListener('abort', onAbort);
      limiter.running += 1;
      resolve();
    };
    const onAbort = (): void => {
      const at = limiter.waiting.indexOf(start);
      if (at !== -1) limiter.waiting.splice(at, 1);
      reject(abortError());
    };
    signal?.addEventListener('abort', onAbort, { once: true });
    limiter.waiting.push(start);
  });
}

function release(limiter: Limiter): void {
  limiter.running -= 1;
  const next = limiter.waiting.shift();
  if (next) next();
}

/**
 * Performs one request (a few run at a time per provider; the rest queue). Resolves with parsed
 * JSON. Rejects with a {@link DataError}, or with an AbortError when `signal` aborts. Failures
 * that mean the provider itself is unavailable (network, rate limit, server error, blocked
 * location) switch that provider's status to 'error'; any success switches it back to 'ok'.
 * Each Binance market's status also follows its stream: while that delivers, the status is 'ok'.
 * Yahoo Finance's status follows its requests only.
 */
export async function request(path: string, signal?: AbortSignal): Promise<unknown> {
  const source = sourceOfPath(path);
  const limiter = limiters[source];
  await acquire(limiter, MAX_CONCURRENT[source], signal);
  try {
    const json = await (customTransport ?? httpTransport)(path, signal);
    setStatus(source, { state: 'ok', lastSuccessAt: Date.now(), message: null });
    return json;
  } catch (error) {
    if (!isAbortError(error)) {
      const kind = error instanceof DataError ? error.kind : 'network';
      // While a Binance stream is delivering, its prices are updating whatever a request does.
      const streamed = source !== 'yahoo' && isStreamLive(source);
      if (!streamed && (kind === 'network' || kind === 'rate-limit' || kind === 'server' || kind === 'blocked')) {
        const message = error instanceof Error ? error.message : `${SOURCE_NAMES[source]} could not be reached.`;
        setStatus(source, { state: 'error', lastSuccessAt: statuses[source].lastSuccessAt, message });
      }
    }
    throw error;
  } finally {
    release(limiter);
  }
}

/** A delivering stream is as good a sign of life as an answered request: record it now and then. */
const STREAM_SUCCESS_MS = 2_000;
onStreamEvent((_event, now, source) => {
  // Yahoo's requests and its stream reach different hosts (the requests go through a proxy): its
  // status follows the requests alone.
  if (source === 'yahoo') return;
  const last = statuses[source].lastSuccessAt;
  if (statuses[source].state === 'ok' && last !== null && now - last < STREAM_SUCCESS_MS) return;
  setStatus(source, { state: 'ok', lastSuccessAt: now, message: null });
});

/**
 * Current reachability of one provider, or of all of them together when `source` is omitted: then
 * the state is 'error' if any provider that was asked is failing (with that provider's message),
 * 'ok' if at least one has answered, and `lastSuccessAt` is the most recent success of any. The
 * object keeps its identity until something changes.
 */
export function getDataStatus(source?: DataSourceId): DataStatus {
  return source === undefined ? combined : (statuses[source] ?? IDLE);
}

/** Calls `listener` whenever {@link getDataStatus} changes for any provider. Returns an unsubscribe function. */
export function subscribeDataStatus(listener: () => void): () => void {
  statusListeners.add(listener);
  return () => {
    statusListeners.delete(listener);
  };
}

/**
 * Replaces the network transport for every provider (tests, or a different proxy implementation).
 * Pass null to restore the default HTTP transport.
 */
export function setDataTransport(transport: DataTransport | null): void {
  customTransport = transport;
}

/** Test seam: forget the reachability status. */
export function resetTransportState(): void {
  statuses = { yahoo: IDLE, binance: IDLE, 'binance-spot': IDLE };
  combined = IDLE;
}

/** Rejects with an AbortError as soon as `signal` aborts; otherwise mirrors `promise`. */
export function withAbort<T>(promise: Promise<T>, signal?: AbortSignal): Promise<T> {
  if (!signal) return promise;
  if (signal.aborted) return Promise.reject(abortError());
  return new Promise<T>((resolve, reject) => {
    const onAbort = (): void => reject(abortError());
    signal.addEventListener('abort', onAbort, { once: true });
    promise.then(
      (value) => {
        signal.removeEventListener('abort', onAbort);
        resolve(value);
      },
      (error: unknown) => {
        signal.removeEventListener('abort', onAbort);
        reject(error);
      },
    );
  });
}
