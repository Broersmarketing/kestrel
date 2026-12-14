/**
 * Test doubles for the drawing layer: a linear coordinate space, a recording host and a recording
 * canvas context. Only imported by *.test.ts files.
 */
import type {
  CoordSpace,
  Drawing,
  DrawingChangeKind,
  DrawingLayerHost,
  DrawingLayerTheme,
  DrawingPoint,
  DrawingPointer,
  DrawingType,
} from './types';

/** Time at x = 0 in the fake coordinate space. */
export const T0 = 1_700_000_000_000;
/** Duration of one bar in the fake coordinate space. */
export const BAR_MS = 60_000;
/** Pixel distance between adjacent bars in the fake coordinate space. */
export const BAR_PX = 10;
/** Price at y = 0 in the fake coordinate space. */
export const TOP_PRICE = 200;
/** Pixels per 1.00 of price in the fake coordinate space. */
export const PX_PER_PRICE = 4;

/** Fake coordinate space plus the list of magnet targets `snap` searches. */
export interface FakeCoords extends CoordSpace {
  /** Data points the magnet may snap to; empty = magnet off. */
  magnets: DrawingPoint[];
  /** Radii `snap` was called with, in order. */
  snapRadii: number[];
}

/**
 * Linear 800x400 space: x = (time - T0) / BAR_MS * BAR_PX, y = (TOP_PRICE - price) * PX_PER_PRICE.
 * `snap` returns the first entry of `magnets` within the radius.
 */
export function makeCoords(overrides: Partial<CoordSpace> = {}): FakeCoords {
  const coords: FakeCoords = {
    width: 800,
    height: 400,
    minTick: 0.01,
    magnets: [],
    snapRadii: [],
    timeToX: (time) => ((time - T0) / BAR_MS) * BAR_PX,
    xToTime: (x) => T0 + (x / BAR_PX) * BAR_MS,
    priceToY: (price) => (TOP_PRICE - price) * PX_PER_PRICE,
    yToPrice: (y) => TOP_PRICE - y / PX_PER_PRICE,
    snap(x, y, radius) {
      coords.snapRadii.push(radius);
      for (const m of coords.magnets) {
        if (Math.hypot(coords.timeToX(m.time) - x, coords.priceToY(m.price) - y) <= radius) return m;
      }
      return null;
    },
    ...overrides,
  };
  return coords;
}

/** Time under pixel column `x` in the default fake space. */
export function timeAt(x: number): number {
  return T0 + (x / BAR_PX) * BAR_MS;
}

/** Price under pixel row `y` in the default fake space. */
export function priceAt(y: number): number {
  return TOP_PRICE - y / PX_PER_PRICE;
}

/** Data point under pixel (x, y) in the default fake space. */
export function dataAt(x: number, y: number): DrawingPoint {
  return { time: timeAt(x), price: priceAt(y) };
}

/** Theme used by the fake host. */
export const TEST_THEME: DrawingLayerTheme = {
  selection: '#3366ff',
  background: '#101418',
  text: '#d0d4da',
  font: '11px sans-serif',
};

/** Recording host: every callback is appended to `log` and to its own typed list. */
export interface FakeHost extends DrawingLayerHost {
  space: FakeCoords | null;
  log: string[];
  changes: { drawings: Drawing[]; kind: DrawingChangeKind; id: string }[];
  selections: (string | null)[];
  toolDone: number;
  renders: number;
}

/** Builds a recording host around `space` (pass null to simulate a chart without data). */
export function makeHost(space: FakeCoords | null = makeCoords()): FakeHost {
  const host: FakeHost = {
    space,
    log: [],
    changes: [],
    selections: [],
    toolDone: 0,
    renders: 0,
    coords: () => host.space,
    requestRender: () => {
      host.renders += 1;
    },
    theme: () => TEST_THEME,
    onChange(drawings, change) {
      host.log.push(`change:${change.kind}`);
      host.changes.push({ drawings, kind: change.kind, id: change.id });
    },
    onSelect(id) {
      host.log.push(`select:${id === null ? 'null' : 'id'}`);
      host.selections.push(id);
    },
    onToolDone() {
      host.log.push('toolDone');
      host.toolDone += 1;
    },
  };
  return host;
}

/** Pointer event at pixel (x, y); mouse without Shift unless overridden. */
export function ptr(x: number, y: number, extra: Partial<DrawingPointer> = {}): DrawingPointer {
  return { x, y, pointerType: 'mouse', shiftKey: false, ...extra };
}

/** Key event without modifiers unless overridden. */
export function key(name: string, extra: Partial<{ shiftKey: boolean; altKey: boolean; ctrlKey: boolean; metaKey: boolean }> = {}) {
  return { key: name, shiftKey: false, altKey: false, ctrlKey: false, metaKey: false, ...extra };
}

let counter = 0;

/** Drawing fixture anchored at the given PIXEL positions of the default fake space. */
export function drawingAt(type: DrawingType, pixels: [number, number][], extra: Partial<Drawing> = {}): Drawing {
  counter += 1;
  return {
    id: `d${counter}`,
    type,
    points: pixels.map(([x, y]) => dataAt(x, y)),
    color: '#4f8ff7',
    lineWidth: 2,
    lineStyle: 'solid',
    ...extra,
  };
}

/** One recorded canvas call or property assignment. */
export interface CtxCall {
  name: string;
  args: unknown[];
}

/** Recording canvas stub plus helpers to inspect what was painted. */
export interface FakeCtx {
  ctx: CanvasRenderingContext2D;
  calls: CtxCall[];
  /** Number of calls to the named method. */
  count(name: string): number;
  /** Values assigned to the named property, in order. */
  assigned(name: string): unknown[];
  /** Largest save() depth minus restore() depth still open at the end (0 = balanced). */
  depth(): number;
  /** True if restore() was ever called without a matching save(). */
  underflowed(): boolean;
}

/**
 * CanvasRenderingContext2D stand-in built on a Proxy: every method call and property assignment is
 * recorded; `measureText` returns a width of 6 px per character.
 */
export function makeCtx(): FakeCtx {
  const calls: CtxCall[] = [];
  const props = new Map<string, unknown>();
  let depth = 0;
  let underflow = false;
  const target: Record<string, unknown> = {};
  const proxy = new Proxy(target, {
    get(_t, prop) {
      if (typeof prop !== 'string') return undefined;
      if (props.has(prop)) return props.get(prop);
      return (...args: unknown[]) => {
        calls.push({ name: prop, args });
        if (prop === 'save') depth += 1;
        if (prop === 'restore') {
          depth -= 1;
          if (depth < 0) underflow = true;
        }
        if (prop === 'measureText') return { width: String(args[0]).length * 6 };
        return undefined;
      };
    },
    set(_t, prop, value) {
      if (typeof prop === 'string') {
        props.set(prop, value);
        calls.push({ name: `set:${prop}`, args: [value] });
      }
      return true;
    },
  });
  return {
    ctx: proxy as unknown as CanvasRenderingContext2D,
    calls,
    count: (name) => calls.filter((c) => c.name === name).length,
    assigned: (name) => calls.filter((c) => c.name === `set:${name}`).map((c) => c.args[0]),
    depth: () => depth,
    underflowed: () => underflow,
  };
}
