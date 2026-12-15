/**
 * Test doubles for exercising the chart engine in jsdom, which has no canvas, no layout and no
 * ResizeObserver. Only imported by *.test.ts files.
 */
import type { Candle } from '../../types';
import type { Drawing, DrawingKey, DrawingLayer, DrawingLayerHost, DrawingPointer, DrawingTool } from '../drawings/types';

/** One recorded call on a fake 2D context. */
export interface CanvasCall {
  name: string;
  args: unknown[];
}

/** A stand-in for CanvasRenderingContext2D that accepts every call and records it. */
export interface FakeContext {
  ctx: CanvasRenderingContext2D;
  calls: CanvasCall[];
  /** Number of recorded calls to a method. */
  count(name: string): number;
  /** Forget recorded calls. */
  reset(): void;
}

/**
 * Proxy-based fake 2D context: any method can be called (and is recorded), any property can be
 * set and read back, measureText returns a width proportional to the text length, and
 * createLinearGradient returns an object with addColorStop.
 */
export function createFakeContext(): FakeContext {
  const calls: CanvasCall[] = [];
  const props = new Map<string, unknown>();
  const methods = new Map<string, (...args: unknown[]) => unknown>();
  const special: Record<string, (...args: unknown[]) => unknown> = {
    measureText: (text) => ({ width: String(text).length * 6.5 }),
    createLinearGradient: () => ({ addColorStop: () => undefined }),
  };
  const ctx = new Proxy(
    {},
    {
      get(_target, prop) {
        if (typeof prop !== 'string') return undefined;
        if (props.has(prop)) return props.get(prop);
        let fn = methods.get(prop);
        if (!fn) {
          const impl = special[prop];
          fn = (...args: unknown[]) => {
            calls.push({ name: prop, args });
            return impl ? impl(...args) : undefined;
          };
          methods.set(prop, fn);
        }
        return fn;
      },
      set(_target, prop, value) {
        if (typeof prop === 'string') props.set(prop, value);
        return true;
      },
    },
  ) as unknown as CanvasRenderingContext2D;
  return {
    ctx,
    calls,
    count: (name) => calls.reduce((n, c) => (c.name === name ? n + 1 : n), 0),
    reset: () => {
      calls.length = 0;
    },
  };
}

/** Controls returned by installChartEnvironment. */
export interface ChartEnvironment {
  /** Fake context of a canvas (created on first getContext). */
  contextOf(canvas: HTMLCanvasElement): FakeContext;
  /** Change the size every element reports through clientWidth / clientHeight. */
  setSize(width: number, height: number): void;
  /** Invoke every ResizeObserver callback, as the browser would after a size change. */
  triggerResize(): void;
  /** Run queued animation frames until none are left. Returns how many callbacks ran. */
  flushFrames(): number;
  /** Run only the frames queued right now (frames they schedule stay queued). */
  flushFramesOnce(): number;
  /** Animation frames currently queued. */
  pendingFrames(): number;
  /** Live ResizeObserver instances that have not been disconnected. */
  activeObservers(): number;
  /** Listeners currently registered (added and not removed) on `target`. */
  listenerCount(target: EventTarget): number;
  /** Undo every stub. */
  restore(): void;
}

/**
 * Install the browser features the engine needs: canvas contexts, element sizes, a manual
 * requestAnimationFrame queue, ResizeObserver, and a registry of event listeners for leak checks.
 */
export function installChartEnvironment(width = 800, height = 500): ChartEnvironment {
  const size = { width, height };
  const contexts = new WeakMap<HTMLCanvasElement, FakeContext>();
  const frames = new Map<number, FrameRequestCallback>();
  let nextFrame = 1;
  const observers = new Set<{ callback: ResizeObserverCallback; observer: ResizeObserver }>();
  const listeners = new Map<EventTarget, Set<string>>();
  const listenerIds = new WeakMap<object, number>();
  let nextListenerId = 1;

  const listenerKey = (type: string, listener: unknown): string => {
    if (typeof listener !== 'function' && (typeof listener !== 'object' || listener === null)) return `${type}:null`;
    let id = listenerIds.get(listener);
    if (id === undefined) {
      id = nextListenerId++;
      listenerIds.set(listener, id);
    }
    return `${type}:${id}`;
  };

  const proto = HTMLCanvasElement.prototype;
  const originalGetContext = Object.getOwnPropertyDescriptor(proto, 'getContext');
  Object.defineProperty(proto, 'getContext', {
    configurable: true,
    writable: true,
    value(this: HTMLCanvasElement) {
      let fake = contexts.get(this);
      if (!fake) {
        fake = createFakeContext();
        contexts.set(this, fake);
      }
      return fake.ctx;
    },
  });

  const elementProto = HTMLElement.prototype;
  const originalClientWidth = Object.getOwnPropertyDescriptor(elementProto, 'clientWidth');
  const originalClientHeight = Object.getOwnPropertyDescriptor(elementProto, 'clientHeight');
  Object.defineProperty(elementProto, 'clientWidth', { configurable: true, get: () => size.width });
  Object.defineProperty(elementProto, 'clientHeight', { configurable: true, get: () => size.height });

  const targetProto = EventTarget.prototype;
  const originalAdd = targetProto.addEventListener;
  const originalRemove = targetProto.removeEventListener;
  targetProto.addEventListener = function (this: EventTarget, type: string, listener: EventListenerOrEventListenerObject | null, options?: boolean | AddEventListenerOptions) {
    let set = listeners.get(this);
    if (!set) {
      set = new Set();
      listeners.set(this, set);
    }
    set.add(listenerKey(type, listener));
    return originalAdd.call(this, type, listener, options);
  };
  targetProto.removeEventListener = function (this: EventTarget, type: string, listener: EventListenerOrEventListenerObject | null, options?: boolean | EventListenerOptions) {
    listeners.get(this)?.delete(listenerKey(type, listener));
    return originalRemove.call(this, type, listener, options);
  };

  const globals = globalThis as unknown as Record<string, unknown>;
  const saved: Record<string, unknown> = {
    requestAnimationFrame: globals.requestAnimationFrame,
    cancelAnimationFrame: globals.cancelAnimationFrame,
    ResizeObserver: globals.ResizeObserver,
  };
  globals.requestAnimationFrame = (callback: FrameRequestCallback): number => {
    const id = nextFrame++;
    frames.set(id, callback);
    return id;
  };
  globals.cancelAnimationFrame = (id: number): void => {
    frames.delete(id);
  };
  class FakeResizeObserver {
    private readonly entry: { callback: ResizeObserverCallback; observer: ResizeObserver };
    constructor(callback: ResizeObserverCallback) {
      this.entry = { callback, observer: this as unknown as ResizeObserver };
    }
    observe(): void {
      observers.add(this.entry);
    }
    unobserve(): void {
      observers.delete(this.entry);
    }
    disconnect(): void {
      observers.delete(this.entry);
    }
  }
  globals.ResizeObserver = FakeResizeObserver;

  return {
    contextOf(canvas) {
      let fake = contexts.get(canvas);
      if (!fake) {
        fake = createFakeContext();
        contexts.set(canvas, fake);
      }
      return fake;
    },
    setSize(w, h) {
      size.width = w;
      size.height = h;
    },
    triggerResize() {
      for (const entry of Array.from(observers)) entry.callback([], entry.observer);
    },
    flushFrames() {
      let ran = 0;
      while (frames.size > 0 && ran < 1000) {
        const [id, callback] = frames.entries().next().value as [number, FrameRequestCallback];
        frames.delete(id);
        callback(performance.now());
        ran++;
      }
      return ran;
    },
    flushFramesOnce() {
      const batch = Array.from(frames.entries());
      frames.clear();
      for (const [, callback] of batch) callback(performance.now());
      return batch.length;
    },
    pendingFrames: () => frames.size,
    activeObservers: () => observers.size,
    listenerCount: (target) => listeners.get(target)?.size ?? 0,
    restore() {
      if (originalGetContext) Object.defineProperty(proto, 'getContext', originalGetContext);
      if (originalClientWidth) Object.defineProperty(elementProto, 'clientWidth', originalClientWidth);
      else delete (elementProto as unknown as Record<string, unknown>).clientWidth;
      if (originalClientHeight) Object.defineProperty(elementProto, 'clientHeight', originalClientHeight);
      else delete (elementProto as unknown as Record<string, unknown>).clientHeight;
      targetProto.addEventListener = originalAdd;
      targetProto.removeEventListener = originalRemove;
      for (const key of Object.keys(saved)) globals[key] = saved[key];
      frames.clear();
      observers.clear();
    },
  };
}

/** A fake drawing layer that records what the engine sends it and lets tests script its answers. */
export interface FakeDrawingLayer extends DrawingLayer {
  host: DrawingLayerHost;
  /** Every pointer / key / lifecycle call, in order, e.g. 'down', 'move', 'up', 'cancel', 'key:Escape', 'render'. */
  log: string[];
  /** Last pointer passed to pointerDown / pointerMove / pointerUp. */
  lastPointer: DrawingPointer | null;
  /** What pointerDown / pointerUp return. */
  consumePointer: boolean;
  /** Keys that keyDown reports as consumed. */
  consumeKeys: Set<string>;
  busy: boolean;
  /** What hasMeasurement returns; clearMeasurement turns it off (and logs 'clearMeasurement'). */
  measuring: boolean;
  cursor: string | null;
}

/** Create a scriptable DrawingLayer double bound to `host`. */
export function createFakeDrawingLayer(host: DrawingLayerHost): FakeDrawingLayer {
  let drawings: Drawing[] = [];
  let tool: DrawingTool = 'cursor';
  let selected: string | null = null;
  const layer: FakeDrawingLayer = {
    host,
    log: [],
    lastPointer: null,
    consumePointer: false,
    consumeKeys: new Set<string>(),
    busy: false,
    measuring: false,
    cursor: null,
    setDrawings(next) {
      drawings = next.slice();
    },
    getDrawings: () => drawings.slice(),
    setTool(next) {
      tool = next;
    },
    getTool: () => tool,
    setSelected(id) {
      selected = id;
    },
    getSelected: () => selected,
    setDefaultStyle() {
      layer.log.push('style');
    },
    setEraser(on) {
      layer.log.push(on ? 'eraser:on' : 'eraser:off');
    },
    setKeepTool(on) {
      layer.log.push(on ? 'keep:on' : 'keep:off');
    },
    setLockAll(on) {
      layer.log.push(on ? 'lockAll:on' : 'lockAll:off');
    },
    hasMeasurement: () => layer.measuring,
    clearMeasurement() {
      if (!layer.measuring) return;
      layer.measuring = false;
      layer.log.push('clearMeasurement');
    },
    pointerDown(p) {
      layer.log.push('down');
      layer.lastPointer = p;
      return layer.consumePointer;
    },
    pointerMove(p) {
      layer.log.push('move');
      layer.lastPointer = p;
      return layer.busy;
    },
    pointerUp(p) {
      layer.log.push('up');
      layer.lastPointer = p;
      return layer.consumePointer;
    },
    pointerCancel() {
      layer.log.push('cancel');
    },
    keyDown(e: DrawingKey) {
      layer.log.push(`key:${e.key}`);
      return layer.consumeKeys.has(e.key);
    },
    cursorAt: () => layer.cursor,
    isBusy: () => layer.busy,
    render() {
      layer.log.push('render');
    },
  };
  return layer;
}

/** Options for makeCandles. */
export interface CandleSeriesOptions {
  /** Open time of the first bar (unix ms). */
  start?: number;
  /** Spacing between bars in ms. */
  step?: number;
  /** Close of the bar before the first one. */
  price?: number;
}

/**
 * Deterministic candle series: `count` bars, evenly spaced, wandering smoothly around `price`.
 * Bar `i` has volume 1000 + i so tests can identify bars.
 */
export function makeCandles(count: number, options: CandleSeriesOptions = {}): Candle[] {
  const { start = Date.UTC(2026, 0, 5, 14, 30), step = 60_000, price = 100 } = options;
  const out: Candle[] = [];
  let last = price;
  for (let i = 0; i < count; i++) {
    const open = last;
    const close = price + Math.sin(i / 7) * 5 + Math.cos(i / 3);
    const high = Math.max(open, close) + 0.5;
    const low = Math.min(open, close) - 0.5;
    out.push({ time: start + i * step, open, high, low, close, volume: 1000 + i });
    last = close;
  }
  return out;
}

interface PointerInit {
  pointerId?: number;
  pointerType?: 'mouse' | 'touch' | 'pen';
  button?: number;
  buttons?: number;
  shiftKey?: boolean;
}

/** Dispatch a pointer event at client coordinates on `target` (works with or without PointerEvent support). */
export function firePointer(target: Element, type: string, x: number, y: number, init: PointerInit = {}): Event {
  const base = {
    bubbles: true,
    cancelable: true,
    clientX: x,
    clientY: y,
    button: init.button ?? 0,
    buttons: init.buttons ?? 0,
    shiftKey: init.shiftKey ?? false,
  };
  const extra = { pointerId: init.pointerId ?? 1, pointerType: init.pointerType ?? 'mouse', isPrimary: true };
  let event: Event;
  if (typeof PointerEvent === 'function') {
    event = new PointerEvent(type, { ...base, ...extra });
  } else {
    event = new MouseEvent(type, base);
    for (const [key, value] of Object.entries(extra)) Object.defineProperty(event, key, { value });
  }
  target.dispatchEvent(event);
  return event;
}

/** Dispatch a wheel event at client coordinates on `target`. Returns the event (check defaultPrevented). */
export function fireWheel(target: Element, x: number, y: number, init: WheelEventInit = {}): WheelEvent {
  const event = new WheelEvent('wheel', { bubbles: true, cancelable: true, clientX: x, clientY: y, ...init });
  target.dispatchEvent(event);
  return event;
}

/** Dispatch a keydown on `target`. Returns the event (check defaultPrevented). */
export function fireKey(target: Element, key: string, init: KeyboardEventInit = {}): KeyboardEvent {
  const event = new KeyboardEvent('keydown', { bubbles: true, cancelable: true, key, ...init });
  target.dispatchEvent(event);
  return event;
}
