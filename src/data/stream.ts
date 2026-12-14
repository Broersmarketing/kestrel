/**
 * Binance's futures market-data stream: one WebSocket, opened only while something on screen
 * needs it.
 *
 * Callers say which streams they want (`wantStream`, again and again for as long as they do) and
 * listen for the events (`onStreamEvent`). A scheduler task opens the socket when a stream is
 * wanted, subscribes and unsubscribes as wants come and go, reconnects with a growing pause after
 * a failure, and closes the socket when nothing is wanted or the tab has been in the background
 * for a while.
 *
 * The stream is an addition to polling, never a replacement for it: the caches keep their polling
 * code and only skip a request while the stream is delivering that figure. When the stream cannot
 * be opened or goes quiet, polling resumes by itself within seconds.
 *
 * `isStreamLive()` is what allows the UI to call Binance prices real-time, so it is strict: the
 * socket must be open and a market-data message must have arrived in the last few seconds. To
 * tell a delivering connection from a silent one even when the wanted contracts are not trading,
 * one stream that produces a message every second (a mark price) is always part of the
 * subscription.
 *
 * Endpoint: wss://fstream.binance.com/market/stream (the "market" route carries candlesticks and
 * mark prices). The host can be changed with the VITE_BINANCE_WS environment variable.
 */
import { markPriceStreamName, parseStreamMessage } from './binance';
import type { StreamEvent } from './binance';
import { registerTask, want } from './scheduler';

/** The part of a WebSocket this module uses. `onmessage` receives the text of one message. */
export interface StreamSocket {
  send(data: string): void;
  close(): void;
  onopen: (() => void) | null;
  onmessage: ((data: unknown) => void) | null;
  onclose: (() => void) | null;
  onerror: (() => void) | null;
}

/** Opens a socket to `url`. May throw when the connection cannot even be attempted. */
export type StreamSocketFactory = (url: string) => StreamSocket;

/** A stream stays subscribed this long after it was last wanted. */
const WANTED_MS = 8_000;
/** The socket is closed after this long without any wanted stream. */
const IDLE_CLOSE_MS = 20_000;
/** The socket is closed after the tab has been in the background this long. */
const HIDDEN_CLOSE_MS = 15_000;
/** Live means: a market-data message arrived within this window. */
const LIVE_WINDOW_MS = 5_000;
/** An open socket that has delivered nothing for this long is replaced. */
const STALE_MS = 15_000;
const CONNECT_TIMEOUT_MS = 10_000;
const FIRST_RETRY_MS = 1_000;
const MAX_RETRY_MS = 30_000;
/** Binance accepts at most this many streams in one subscribe request. */
const MAX_PARAMS = 200;
/** Produces a message every second whether or not anything trades: proof the connection delivers. */
const HEARTBEAT_STREAM = markPriceStreamName('BTCUSDT');

const env = import.meta.env as Record<string, string | boolean | undefined>;

function streamUrl(): string {
  const value = env.VITE_BINANCE_WS;
  const base = typeof value === 'string' && value !== '' ? value.replace(/\/+$/, '') : 'wss://fstream.binance.com';
  return `${base}/market/stream`;
}

function browserSocket(url: string): StreamSocket {
  const ws = new WebSocket(url);
  const socket: StreamSocket = {
    send: (data) => ws.send(data),
    close: () => ws.close(),
    onopen: null,
    onmessage: null,
    onclose: null,
    onerror: null,
  };
  ws.onopen = () => socket.onopen?.();
  ws.onmessage = (event) => socket.onmessage?.(event.data);
  ws.onclose = () => socket.onclose?.();
  ws.onerror = () => socket.onerror?.();
  return socket;
}

/** No stream under test (tests install a fake socket) or where WebSocket does not exist. */
function defaultFactory(): StreamSocketFactory | null {
  if (env.MODE === 'test' || typeof WebSocket === 'undefined') return null;
  return browserSocket;
}

type EventListener = (event: StreamEvent, at: number) => void;

let factory: StreamSocketFactory | null = defaultFactory();
let socket: StreamSocket | null = null;
let open = false;
let startedAt = 0;
let lastEventAt = 0;
let lastWantedAt = 0;
let failures = 0;
let retryAt = 0;
let live = false;
let nextId = 1;
let hiddenTimer: ReturnType<typeof setTimeout> | null = null;
const wanted = new Map<string, number>();
/** Streams this socket has been asked to deliver. */
const subscribed = new Set<string>();
const eventListeners = new Set<EventListener>();
const stateListeners = new Set<() => void>();

function emitState(): void {
  for (const listener of Array.from(stateListeners)) {
    try {
      listener();
    } catch {
      // Listener errors are the listener's problem.
    }
  }
}

function setLive(next: boolean): void {
  if (live === next) return;
  live = next;
  if (next) failures = 0;
  emitState();
}

function refreshLive(now: number): void {
  setLive(open && lastEventAt > 0 && now - lastEventAt <= LIVE_WINDOW_MS);
}

/** Lets go of the current socket. With `failed`, the next attempt waits (longer after each failure). */
function drop(failed: boolean): void {
  const current = socket;
  socket = null;
  open = false;
  lastEventAt = 0;
  subscribed.clear();
  if (current) {
    current.onopen = null;
    current.onmessage = null;
    current.onclose = null;
    current.onerror = null;
    try {
      current.close();
    } catch {
      // Already closed.
    }
  }
  if (failed) {
    retryAt = Date.now() + Math.min(MAX_RETRY_MS, FIRST_RETRY_MS * 2 ** failures);
    failures += 1;
  }
  setLive(false);
}

function send(method: 'SUBSCRIBE' | 'UNSUBSCRIBE', params: readonly string[]): void {
  if (!socket || !open) return;
  for (let i = 0; i < params.length; i += MAX_PARAMS) {
    socket.send(JSON.stringify({ method, params: params.slice(i, i + MAX_PARAMS), id: nextId }));
    nextId += 1;
  }
}

/** Brings the socket's subscriptions in line with what is wanted right now. */
function syncSubscriptions(): void {
  if (!socket || !open) return;
  const add: string[] = [];
  const remove: string[] = [];
  if (!subscribed.has(HEARTBEAT_STREAM)) add.push(HEARTBEAT_STREAM);
  for (const name of wanted.keys()) {
    if (name !== HEARTBEAT_STREAM && !subscribed.has(name)) add.push(name);
  }
  for (const name of subscribed) {
    if (name !== HEARTBEAT_STREAM && !wanted.has(name)) remove.push(name);
  }
  try {
    if (add.length > 0) send('SUBSCRIBE', add);
    if (remove.length > 0) send('UNSUBSCRIBE', remove);
  } catch {
    drop(true);
    return;
  }
  for (const name of add) subscribed.add(name);
  for (const name of remove) subscribed.delete(name);
}

function handleMessage(data: unknown): void {
  if (typeof data !== 'string') return;
  let json: unknown;
  try {
    json = JSON.parse(data);
  } catch {
    return;
  }
  const event = parseStreamMessage(json);
  if (!event) return;
  const now = Date.now();
  lastEventAt = now;
  refreshLive(now);
  for (const listener of Array.from(eventListeners)) {
    try {
      listener(event, now);
    } catch {
      // A failing consumer must not stop the others.
    }
  }
}

function connect(now: number): void {
  if (!factory) return;
  startedAt = now;
  let created: StreamSocket;
  try {
    created = factory(streamUrl());
  } catch {
    drop(true);
    return;
  }
  socket = created;
  created.onopen = () => {
    if (socket !== created) return;
    open = true;
    startedAt = Date.now();
    syncSubscriptions();
  };
  created.onmessage = (data) => {
    if (socket === created) handleMessage(data);
  };
  const lost = (): void => {
    if (socket === created) drop(true);
  };
  created.onclose = lost;
  created.onerror = lost;
}

function tick(now: number): void {
  for (const [name, at] of wanted) {
    if (now - at > WANTED_MS) wanted.delete(name);
  }
  if (!factory) return;
  if (wanted.size === 0) {
    if (socket && now - lastWantedAt > IDLE_CLOSE_MS) drop(false);
    else refreshLive(now);
    return;
  }
  if (!socket) {
    if (now >= retryAt) connect(now);
    return;
  }
  if (!open) {
    if (now - startedAt > CONNECT_TIMEOUT_MS) drop(true);
    return;
  }
  // Open but silent: the connection is not delivering. Replace it.
  if (now - Math.max(lastEventAt, startedAt) > STALE_MS) {
    drop(true);
    return;
  }
  syncSubscriptions();
  refreshLive(now);
}

registerTask(tick);

if (typeof document !== 'undefined') {
  // The scheduler does not run in a background tab, so the socket would otherwise stay open there.
  document.addEventListener('visibilitychange', () => {
    if (hiddenTimer !== null) clearTimeout(hiddenTimer);
    hiddenTimer = null;
    // Nothing to close: no timer, so an idle app stays completely idle.
    if (document.hidden && socket) {
      hiddenTimer = setTimeout(() => {
        hiddenTimer = null;
        if (document.hidden) drop(false);
      }, HIDDEN_CLOSE_MS);
    }
  });
}

/**
 * Asks for the stream `name` (see `klineStreamName`, `markPriceStreamName`). Call it for as long
 * as the stream's events are needed; a stream nobody asked for in the last few seconds is
 * unsubscribed. Does nothing where no stream is available.
 */
export function wantStream(name: string): void {
  if (!factory) return;
  const now = Date.now();
  wanted.set(name, now);
  lastWantedAt = now;
  want();
}

/** Calls `listener` for every market-data event the stream delivers. Returns an unsubscribe function. */
export function onStreamEvent(listener: EventListener): () => void {
  eventListeners.add(listener);
  return () => {
    eventListeners.delete(listener);
  };
}

/**
 * True while the stream is connected and delivering: a market-data message arrived within the
 * last few seconds. Only then may Binance prices be described as real-time.
 */
export function isStreamLive(): boolean {
  return live;
}

/** Calls `listener` whenever {@link isStreamLive} changes. Returns an unsubscribe function. */
export function subscribeStreamState(listener: () => void): () => void {
  stateListeners.add(listener);
  return () => {
    stateListeners.delete(listener);
  };
}

/**
 * Replaces how the stream's socket is opened (tests, or a custom connection). Pass null to turn
 * the stream off, so everything is polled. Any open connection is closed.
 */
export function setStreamSocketFactory(next: StreamSocketFactory | null): void {
  drop(false);
  factory = next;
  failures = 0;
  retryAt = 0;
  if (next === null) wanted.clear();
}

/** Closes the connection and forgets what was wanted. It reopens when a stream is wanted again. */
export function resetStream(): void {
  drop(false);
  wanted.clear();
  failures = 0;
  retryAt = 0;
  lastWantedAt = 0;
}
