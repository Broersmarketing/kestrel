/**
 * The market-data streams: one WebSocket per market, each opened only while something on screen
 * needs it.
 *
 *  - 'binance':      Binance futures, for the perpetuals
 *  - 'binance-spot': Binance spot, for the spot pairs
 *  - 'yahoo':        Yahoo Finance's price stream, for every Yahoo Finance symbol (stocks, ETFs,
 *                    currency pairs, coins in US dollars, indices). It carries the last price of
 *                    each subscribed ticker. US exchanges, currencies and coins arrive in real time;
 *                    other exchanges arrive with the same delay Yahoo applies everywhere else.
 *
 * Callers say which streams they want (`wantStream`, again and again for as long as they do) and
 * listen for the events (`onStreamEvent`, which also says which market an event came from: the
 * same ticker, e.g. BTCUSDT, exists on both Binance markets). A scheduler task opens a market's
 * socket when one of its streams is wanted, subscribes and unsubscribes as wants come and go,
 * reconnects with a growing pause after a failure, and closes the socket when nothing is wanted or
 * the tab has been in the background for a while.
 *
 * The stream is an addition to polling, never a replacement for it: the caches keep their polling
 * code and only skip a request while the stream is delivering that figure. When the stream cannot
 * be opened or goes quiet, polling resumes by itself within seconds.
 *
 * `isStreamLive(source)` is what allows the UI to call that market's prices real-time, so it is
 * strict: the socket must be open and a market-data message the app uses must have arrived within
 * the market's live window (on Yahoo, a regular-hours price: the only kind the app uses). To tell a
 * delivering connection from a silent one even when the wanted markets are not trading, busy
 * streams are always part of the subscription: Bitcoin's mark price on futures (every second),
 * Bitcoin's daily candlestick on spot (every two seconds), and on Yahoo three coins (about every
 * five seconds, around the clock) and the euro (about every second on weekdays).
 *
 * On Yahoo that only proves the connection: each ticker is known to the stream by an id of its own,
 * and one the stream does not recognise is silently never sent. So a Yahoo symbol is only called
 * real-time once the stream has delivered a regular-hours price for that very id on the current
 * connection (`hasStreamDelivered(id, 'yahoo')`).
 *
 * Endpoints: wss://fstream.binance.com/market/stream (futures; host: VITE_BINANCE_WS),
 * wss://data-stream.binance.vision/stream (spot, Binance's market-data-only host;
 * host: VITE_BINANCE_SPOT_WS) and wss://streamer.finance.yahoo.com/?version=2 (Yahoo Finance;
 * URL: VITE_YAHOO_WS). All three accept connections from any web page, so no proxy is involved.
 */
import { klineStreamName, markPriceStreamName, parseStreamMessage } from './binance';
import type { StreamEvent } from './binance';
import { registerTask, want } from './scheduler';
import { decodePricingMessage } from './yahooStream';
import type { PricingMessage } from './yahooStream';
import type { DataSourceId } from '../types';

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
/** Binance: live means a market-data message arrived within this window. */
const LIVE_WINDOW_MS = 5_000;
/** Binance: an open socket that has delivered nothing for this long is replaced. */
const STALE_MS = 15_000;
/** Yahoo: its busiest round-the-clock tickers update about every five seconds, so its windows are wider. */
const YAHOO_LIVE_WINDOW_MS = 12_000;
const YAHOO_STALE_MS = 30_000;
const CONNECT_TIMEOUT_MS = 10_000;
const FIRST_RETRY_MS = 1_000;
const MAX_RETRY_MS = 30_000;
/** Binance accepts at most this many streams in one subscribe request. */
const MAX_PARAMS = 200;
/** The markets that have a stream. */
export type StreamSource = Extract<DataSourceId, 'binance' | 'binance-spot' | 'yahoo'>;

/** A price pushed by Yahoo Finance's stream. `ticker` is the stream's id (see {@link yahooStreamId}). */
export interface PriceEvent extends PricingMessage {
  type: 'price';
}

/** Anything a stream delivers: Binance's candlesticks and mark prices, Yahoo's prices. */
export type MarketEvent = StreamEvent | PriceEvent;

const env = import.meta.env as Record<string, string | boolean | undefined>;

function hostFrom(name: string, fallback: string): string {
  const value = env[name];
  return typeof value === 'string' && value !== '' ? value.replace(/\/+$/, '') : fallback;
}

interface MarketConfig {
  url: () => string;
  /** Streams that produce messages whether or not the wanted markets trade: proof the connection delivers. */
  heartbeat: readonly string[];
  /** The text messages that subscribe to (or unsubscribe from) these streams. */
  subscribe: (names: readonly string[], id: () => number) => string[];
  unsubscribe: (names: readonly string[], id: () => number) => string[];
  /** The market-data event in one received message, or null for anything else. */
  parse: (data: string) => MarketEvent | null;
  /** Whether an event is market data the app uses: only those keep the connection live. */
  counts: (event: MarketEvent) => boolean;
  /**
   * For a market whose streams each have to prove themselves (Yahoo): the stream an event belongs
   * to. Absent where the connection being live is proof enough.
   */
  streamOf?: (event: MarketEvent) => string;
  liveWindowMs: number;
  staleMs: number;
}

/** Binance accepts at most MAX_PARAMS streams per request, each request with its own id. */
function binanceRequests(method: 'SUBSCRIBE' | 'UNSUBSCRIBE', names: readonly string[], id: () => number): string[] {
  const out: string[] = [];
  for (let i = 0; i < names.length; i += MAX_PARAMS) out.push(JSON.stringify({ method, params: names.slice(i, i + MAX_PARAMS), id: id() }));
  return out;
}

function parseBinance(data: string): MarketEvent | null {
  try {
    return parseStreamMessage(JSON.parse(data));
  } catch {
    return null;
  }
}

function parseYahoo(data: string): MarketEvent | null {
  const message = decodePricingMessage(data);
  return message ? { type: 'price', ...message } : null;
}

const binanceConfig = (url: () => string, heartbeat: string): MarketConfig => ({
  url,
  heartbeat: [heartbeat],
  subscribe: (names, id) => binanceRequests('SUBSCRIBE', names, id),
  unsubscribe: (names, id) => binanceRequests('UNSUBSCRIBE', names, id),
  parse: parseBinance,
  counts: () => true,
  liveWindowMs: LIVE_WINDOW_MS,
  staleMs: STALE_MS,
});

const MARKETS: Readonly<Record<StreamSource, MarketConfig>> = {
  binance: binanceConfig(() => `${hostFrom('VITE_BINANCE_WS', 'wss://fstream.binance.com')}/market/stream`, markPriceStreamName('BTCUSDT')),
  'binance-spot': binanceConfig(() => `${hostFrom('VITE_BINANCE_SPOT_WS', 'wss://data-stream.binance.vision')}/stream`, klineStreamName('BTCUSDT', '1D')),
  yahoo: {
    url: () => hostFrom('VITE_YAHOO_WS', 'wss://streamer.finance.yahoo.com/?version=2'),
    heartbeat: ['BTC-USD', 'ETH-USD', 'SOL-USD', 'EURUSD=X'],
    subscribe: (names) => [JSON.stringify({ subscribe: names })],
    unsubscribe: (names) => [JSON.stringify({ unsubscribe: names })],
    parse: parseYahoo,
    // Quotes and bars only take regular-hours prices: pre-market and after-hours ones prove nothing.
    counts: (event) => event.type === 'price' && event.marketHours === 'regular',
    streamOf: (event) => (event.type === 'price' ? event.ticker : ''),
    liveWindowMs: YAHOO_LIVE_WINDOW_MS,
    staleMs: YAHOO_STALE_MS,
  },
};

/**
 * The id Yahoo's stream uses for a Yahoo Finance ticker. They are the same except for currency
 * pairs against the US dollar, which the stream knows by the other currency alone: USDJPY=X is
 * JPY=X there.
 */
export function yahooStreamId(ticker: string): string {
  const pair = /^USD([A-Z]{3})=X$/.exec(ticker);
  return pair ? `${pair[1]}=X` : ticker;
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

type EventListener = (event: MarketEvent, at: number, source: StreamSource) => void;

const eventListeners = new Set<EventListener>();
const stateListeners = new Set<() => void>();
let hiddenTimer: ReturnType<typeof setTimeout> | null = null;

/** Counts the changes reported to the state listeners (see {@link getStreamStateVersion}). */
let stateVersion = 0;

function emitState(): void {
  stateVersion += 1;
  for (const listener of Array.from(stateListeners)) {
    try {
      listener();
    } catch {
      // Listener errors are the listener's problem.
    }
  }
}

/** The connection to one market's stream, and what it has been asked to deliver. */
class MarketStream {
  factory: StreamSocketFactory | null;
  private socket: StreamSocket | null = null;
  private open = false;
  private startedAt = 0;
  /** Last message with market data of any kind: an open socket without any is replaced. */
  private lastMessageAt = 0;
  /** Last message with market data the app uses: the connection is live while this is recent. */
  private lastEventAt = 0;
  private lastWantedAt = 0;
  private failures = 0;
  private retryAt = 0;
  private liveNow = false;
  private nextId = 1;
  private readonly wanted = new Map<string, number>();
  /** Streams this socket has been asked to deliver. */
  private readonly subscribed = new Set<string>();
  /** Subscribed streams that have delivered on this socket (markets with `streamOf` only). */
  private readonly delivered = new Set<string>();

  constructor(
    readonly source: StreamSource,
    private readonly config: MarketConfig,
    factory: StreamSocketFactory | null,
  ) {
    this.factory = factory;
  }

  get live(): boolean {
    return this.liveNow;
  }

  get hasSocket(): boolean {
    return this.socket !== null;
  }

  /** Whether the connection is live and the stream `name` has proved itself on it (see `MarketConfig.streamOf`). */
  hasDelivered(name: string): boolean {
    return this.liveNow && (this.config.streamOf === undefined || this.delivered.has(name));
  }

  private setLive(next: boolean): void {
    if (this.liveNow === next) return;
    this.liveNow = next;
    if (next) this.failures = 0;
    emitState();
  }

  private refreshLive(now: number): void {
    this.setLive(this.open && this.lastEventAt > 0 && now - this.lastEventAt <= this.config.liveWindowMs);
  }

  /** Lets go of the current socket. With `failed`, the next attempt waits (longer after each failure). */
  drop(failed: boolean): void {
    const current = this.socket;
    this.socket = null;
    this.open = false;
    this.lastMessageAt = 0;
    this.lastEventAt = 0;
    this.subscribed.clear();
    this.delivered.clear();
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
      this.retryAt = Date.now() + Math.min(MAX_RETRY_MS, FIRST_RETRY_MS * 2 ** this.failures);
      this.failures += 1;
    }
    this.setLive(false);
  }

  /** Forgets every failure, so the next wanted stream connects at once. */
  forgetFailures(): void {
    this.failures = 0;
    this.retryAt = 0;
  }

  reset(): void {
    this.drop(false);
    this.wanted.clear();
    this.forgetFailures();
    this.lastWantedAt = 0;
  }

  want(name: string, now: number): void {
    this.wanted.set(name, now);
    this.lastWantedAt = now;
  }

  clearWanted(): void {
    this.wanted.clear();
  }

  private send(messages: readonly string[]): void {
    if (!this.socket || !this.open) return;
    for (const message of messages) this.socket.send(message);
  }

  /** Brings the socket's subscriptions in line with what is wanted right now. */
  private syncSubscriptions(): void {
    if (!this.socket || !this.open) return;
    const heartbeat = new Set(this.config.heartbeat);
    const add: string[] = [];
    const remove: string[] = [];
    for (const name of heartbeat) {
      if (!this.subscribed.has(name)) add.push(name);
    }
    for (const name of this.wanted.keys()) {
      if (!heartbeat.has(name) && !this.subscribed.has(name)) add.push(name);
    }
    for (const name of this.subscribed) {
      if (!heartbeat.has(name) && !this.wanted.has(name)) remove.push(name);
    }
    const nextId = (): number => {
      const id = this.nextId;
      this.nextId += 1;
      return id;
    };
    try {
      if (add.length > 0) this.send(this.config.subscribe(add, nextId));
      if (remove.length > 0) this.send(this.config.unsubscribe(remove, nextId));
    } catch {
      this.drop(true);
      return;
    }
    for (const name of add) this.subscribed.add(name);
    let forgotten = false;
    for (const name of remove) {
      this.subscribed.delete(name);
      if (this.delivered.delete(name)) forgotten = true;
    }
    // A stream that had proved itself no longer counts as delivered: what may be called real-time changed.
    if (forgotten && this.liveNow) emitState();
  }

  private handleMessage(data: unknown): void {
    if (typeof data !== 'string') return;
    const event = this.config.parse(data);
    if (!event) return;
    const now = Date.now();
    this.lastMessageAt = now;
    if (this.config.counts(event)) {
      this.lastEventAt = now;
      const name = this.config.streamOf?.(event);
      const first = name !== undefined && this.subscribed.has(name) && !this.delivered.has(name);
      if (first) this.delivered.add(name);
      const wasLive = this.liveNow;
      this.refreshLive(now);
      // A stream proving itself changes what may be called real-time; refreshLive has already said
      // so when the connection itself just became live.
      if (first && this.liveNow && wasLive) emitState();
    }
    for (const listener of Array.from(eventListeners)) {
      try {
        listener(event, now, this.source);
      } catch {
        // A failing consumer must not stop the others.
      }
    }
  }

  private connect(now: number): void {
    if (!this.factory) return;
    this.startedAt = now;
    let created: StreamSocket;
    try {
      created = this.factory(this.config.url());
    } catch {
      this.drop(true);
      return;
    }
    this.socket = created;
    created.onopen = () => {
      if (this.socket !== created) return;
      this.open = true;
      this.startedAt = Date.now();
      this.syncSubscriptions();
    };
    created.onmessage = (data) => {
      if (this.socket === created) this.handleMessage(data);
    };
    const lost = (): void => {
      if (this.socket === created) this.drop(true);
    };
    created.onclose = lost;
    created.onerror = lost;
  }

  tick(now: number): void {
    for (const [name, at] of this.wanted) {
      if (now - at > WANTED_MS) this.wanted.delete(name);
    }
    if (!this.factory) return;
    if (this.wanted.size === 0) {
      if (this.socket && now - this.lastWantedAt > IDLE_CLOSE_MS) this.drop(false);
      else this.refreshLive(now);
      return;
    }
    if (!this.socket) {
      if (now >= this.retryAt) this.connect(now);
      return;
    }
    if (!this.open) {
      if (now - this.startedAt > CONNECT_TIMEOUT_MS) this.drop(true);
      return;
    }
    // Open but silent: the connection is not delivering. Replace it.
    if (now - Math.max(this.lastMessageAt, this.startedAt) > this.config.staleMs) {
      this.drop(true);
      return;
    }
    this.syncSubscriptions();
    this.refreshLive(now);
  }
}

const markets: Readonly<Record<StreamSource, MarketStream>> = {
  binance: new MarketStream('binance', MARKETS.binance, defaultFactory()),
  'binance-spot': new MarketStream('binance-spot', MARKETS['binance-spot'], defaultFactory()),
  yahoo: new MarketStream('yahoo', MARKETS.yahoo, defaultFactory()),
};
const allMarkets = (): MarketStream[] => [markets.binance, markets['binance-spot'], markets.yahoo];

/** Every market that has a stream. */
export const STREAM_SOURCES: readonly StreamSource[] = ['binance', 'binance-spot', 'yahoo'];

registerTask((now) => {
  for (const market of allMarkets()) market.tick(now);
});

if (typeof document !== 'undefined') {
  // The scheduler does not run in a background tab, so the sockets would otherwise stay open there.
  document.addEventListener('visibilitychange', () => {
    if (hiddenTimer !== null) clearTimeout(hiddenTimer);
    hiddenTimer = null;
    // Nothing to close: no timer, so an idle app stays completely idle.
    if (document.hidden && allMarkets().some((market) => market.hasSocket)) {
      hiddenTimer = setTimeout(() => {
        hiddenTimer = null;
        if (document.hidden) for (const market of allMarkets()) market.drop(false);
      }, HIDDEN_CLOSE_MS);
    }
  });
}

/**
 * Asks for the stream `name` on the market of `source` (default: Binance futures): for Binance a
 * stream name (see `klineStreamName`, `markPriceStreamName`), for Yahoo a stream id (see
 * {@link yahooStreamId}). Call it for as long as the stream's events are needed; a stream nobody
 * asked for in the last few seconds is unsubscribed. Does nothing where no stream is available.
 */
export function wantStream(name: string, source: StreamSource = 'binance'): void {
  const market = markets[source];
  if (!market.factory) return;
  market.want(name, Date.now());
  want();
}

/**
 * Calls `listener` for every market-data event any stream delivers, with the market it came
 * from. Returns an unsubscribe function.
 */
export function onStreamEvent(listener: EventListener): () => void {
  eventListeners.add(listener);
  return () => {
    eventListeners.delete(listener);
  };
}

/**
 * True while the stream of `source` (default: futures) is connected and delivering: a market-data
 * message arrived within the last few seconds. Only then may that market's prices be described
 * as real-time.
 */
export function isStreamLive(source: StreamSource = 'binance'): boolean {
  return markets[source].live;
}

/**
 * True while the stream of `source` is live (see {@link isStreamLive}) and, on Yahoo, the stream
 * `name` (a stream id, see {@link yahooStreamId}) has delivered a regular-hours price since the
 * connection opened and is still subscribed. Only then may that Yahoo symbol be described as
 * real-time. On Binance the same as {@link isStreamLive}.
 */
export function hasStreamDelivered(name: string, source: StreamSource = 'binance'): boolean {
  return markets[source].hasDelivered(name);
}

/**
 * A number that changes whenever {@link isStreamLive} or {@link hasStreamDelivered} changes for any
 * market or stream: a snapshot for what {@link subscribeStreamState} reports, since a single
 * stream's first price changes neither market's {@link isStreamLive}.
 */
export function getStreamStateVersion(): number {
  return stateVersion;
}

/** Calls `listener` whenever {@link isStreamLive} or {@link hasStreamDelivered} changes for any market. Returns an unsubscribe function. */
export function subscribeStreamState(listener: () => void): () => void {
  stateListeners.add(listener);
  return () => {
    stateListeners.delete(listener);
  };
}

/**
 * Replaces how the stream's socket of `source` (default: futures) is opened (tests, or a custom
 * connection). Pass null to turn that stream off, so its market is polled. Any open connection
 * of that market is closed.
 */
export function setStreamSocketFactory(next: StreamSocketFactory | null, source: StreamSource = 'binance'): void {
  const market = markets[source];
  market.drop(false);
  market.factory = next;
  market.forgetFailures();
  if (next === null) market.clearWanted();
}

/** Closes every connection and forgets what was wanted. A stream reopens when it is wanted again. */
export function resetStream(): void {
  for (const market of allMarkets()) market.reset();
}
