/**
 * Pointer, wheel and keyboard input for the chart surface.
 *
 * The controller owns the gesture state machine (pan, pinch, long-press scrub, axis drags,
 * double-tap) and the routing contract with the drawing layer; everything it decides is applied
 * through the narrow InputTarget interface, so it knows nothing about rendering.
 *
 * Routing with the drawing layer (see DrawingLayer in ../drawings/types):
 *  - a pointer that goes down in the price pane's plot is offered to the layer first; if the layer
 *    consumes it, the layer owns that pointer until it is released;
 *  - while the layer is busy every move/up/down is forwarded to it and the chart's own gestures
 *    (pan, zoom, pinch, wheel) are suppressed.
 *
 * Trackpad pinches arrive as ctrl+wheel in most browsers; Safari instead sends its own
 * gesturestart / gesturechange events, which are handled here as well.
 */
import type { DrawingLayer, DrawingPointer } from '../drawings/types';
import { VelocityTracker } from './kinetic';
import type { Hit } from './layout';

/** Hold time before a stationary touch turns into crosshair scrubbing. */
export const LONG_PRESS_MS = 350;
/** Movement (px) a touch / mouse may make and still count as stationary. */
const TOUCH_SLOP = 8;
const MOUSE_SLOP = 3;
const DOUBLE_TAP_MS = 320;
const DOUBLE_TAP_DISTANCE = 30;
const WHEEL_LINE_PX = 16;
const AXIS_DRAG_RATE = 0.006;

/** What the input controller needs from the chart engine. */
export interface InputTarget {
  /** Classify a point in container coordinates. */
  hit(x: number, y: number): Hit;
  hasData(): boolean;
  layer(): DrawingLayer;
  /** Container y of the top of the price pane (drawing-layer y = container y minus this). */
  pricePaneTop(): number;
  /** CSS cursor over the plot when nothing under the pointer asks for another (depends on the cursor mode). */
  plotCursor(): string;
  /** Height used to convert page-mode wheel deltas to pixels. */
  pageSize(): number;
  /** Pan by pixels; positive moves the content right (towards older bars). */
  scrollPx(dx: number): void;
  /** Pan a pane's value scale by pixels. Must be a no-op unless that scale is in manual mode. */
  shiftPrice(pane: number, dy: number): void;
  /** Zoom the time scale about container x. factor > 1 zooms in. */
  zoomAt(x: number, factor: number): void;
  /** Scale a pane's value range about its centre. factor > 1 shows a wider range. */
  scalePrice(pane: number, factor: number): void;
  /** Return a pane's value scale to auto mode. */
  autoScalePrice(pane: number): void;
  resetView(): void;
  /** Show / move the pointer crosshair at a container position. */
  showCrosshair(x: number, y: number, source: 'pointer' | 'touch'): void;
  /** Hide the pointer / touch crosshair (a keyboard crosshair is left alone). */
  hideCrosshair(): void;
  /** Start kinetic scrolling at `velocity` px/ms (positive = content moving right). */
  fling(velocity: number): void;
  stopFling(): void;
  /** Handle a key press on the focused chart. Returns true if it was used (caller prevents default). */
  handleKey(event: KeyboardEvent): boolean;
  /** The chart surface lost focus. */
  blur(): void;
}

/** Wheel deltas normalised to CSS pixels. */
export interface WheelDelta {
  dx: number;
  dy: number;
}

/**
 * Convert a wheel event's deltas to pixels: line mode is 16 px per line, page mode one
 * `pageSize` per page. Shift + vertical wheel is treated as a horizontal scroll (some platforms
 * do this natively, some do not).
 */
export function normalizeWheel(
  event: { deltaX: number; deltaY: number; deltaMode: number; shiftKey?: boolean },
  pageSize: number,
): WheelDelta {
  const unit = event.deltaMode === 1 ? WHEEL_LINE_PX : event.deltaMode === 2 ? Math.max(1, pageSize) : 1;
  let dx = (Number.isFinite(event.deltaX) ? event.deltaX : 0) * unit;
  let dy = (Number.isFinite(event.deltaY) ? event.deltaY : 0) * unit;
  if (event.shiftKey && dx === 0) {
    dx = dy;
    dy = 0;
  }
  return { dx, dy };
}

/**
 * Zoom factor for a vertical wheel delta in pixels. Scrolling up (negative delta) zooms in.
 * `pinch` (ctrl/⌘ + wheel, which is also how trackpads report pinches) uses a stronger rate
 * because those deltas are small. The result is limited to 0.5..2 per event.
 */
export function wheelZoomFactor(dy: number, pinch: boolean): number {
  const factor = Math.exp(-dy * (pinch ? 0.01 : 0.0015));
  return Math.min(2, Math.max(0.5, factor));
}

interface Point {
  x: number;
  y: number;
}

/**
 * Cumulative scale of a Safari gesture event (1 = unchanged since gesturestart), or null when the
 * event carries no usable scale. The event type is not in the DOM typings, hence the narrowing.
 */
export function gestureScale(event: Event): number | null {
  const scale: unknown = (event as Event & { scale?: unknown }).scale;
  return typeof scale === 'number' && Number.isFinite(scale) && scale > 0 ? scale : null;
}

/** Client position of an event that may or may not carry one (Safari gesture events do). */
function clientPoint(event: Event): { clientX: number; clientY: number } | null {
  const e = event as Event & { clientX?: unknown; clientY?: unknown };
  return typeof e.clientX === 'number' && typeof e.clientY === 'number' ? { clientX: e.clientX, clientY: e.clientY } : null;
}

type Gesture =
  | { kind: 'none' }
  | { kind: 'suppressed' }
  | { kind: 'layer'; pointerId: number }
  | { kind: 'pan'; pointerId: number; pane: number; startX: number; startY: number; lastX: number; lastY: number; moved: boolean; touch: boolean }
  | { kind: 'scrub'; pointerId: number }
  | { kind: 'priceScale'; pointerId: number; pane: number; lastY: number }
  | { kind: 'timeScale'; pointerId: number; anchorX: number; lastX: number }
  | { kind: 'pinch'; distance: number; midX: number };

const NONE: Gesture = { kind: 'none' };
const SUPPRESSED: Gesture = { kind: 'suppressed' };

function pointerKind(type: string): DrawingPointer['pointerType'] {
  return type === 'touch' || type === 'pen' ? type : 'mouse';
}

/**
 * Attaches every pointer, wheel, keyboard and gesture listener to the chart root and turns raw
 * events into calls on an InputTarget. One instance per chart; `destroy()` detaches everything.
 */
export class InputController {
  private readonly root: HTMLElement;
  private readonly target: InputTarget;
  private readonly pointers = new Map<number, Point>();
  private readonly tracker = new VelocityTracker();
  private gesture: Gesture = NONE;
  private longPressTimer: ReturnType<typeof setTimeout> | null = null;
  private lastTap: { time: number; x: number; y: number } | null = null;
  private down: { x: number; y: number; time: number } | null = null;
  private lastPointerType = 'mouse';
  private lastDownConsumed = false;
  /** Scale reported by the previous Safari gesture event of the current trackpad pinch. */
  private lastGestureScale = 1;
  private cursor = '';
  private destroyed = false;

  constructor(root: HTMLElement, target: InputTarget) {
    this.root = root;
    this.target = target;
    root.addEventListener('pointerdown', this.onPointerDown);
    root.addEventListener('pointermove', this.onPointerMove);
    root.addEventListener('pointerup', this.onPointerUp);
    root.addEventListener('pointercancel', this.onPointerCancel);
    root.addEventListener('lostpointercapture', this.onPointerCancel);
    root.addEventListener('pointerleave', this.onPointerLeave);
    root.addEventListener('wheel', this.onWheel, { passive: false });
    root.addEventListener('dblclick', this.onDoubleClick);
    root.addEventListener('keydown', this.onKeyDown);
    root.addEventListener('blur', this.onBlur);
    root.addEventListener('contextmenu', this.onContextMenu);
    root.addEventListener('gesturestart', this.onGestureStart);
    root.addEventListener('gesturechange', this.onGestureChange);
    root.addEventListener('gestureend', this.onGestureChange);
  }

  /** Remove every listener and timer. Idempotent. */
  destroy(): void {
    if (this.destroyed) return;
    this.destroyed = true;
    const root = this.root;
    root.removeEventListener('pointerdown', this.onPointerDown);
    root.removeEventListener('pointermove', this.onPointerMove);
    root.removeEventListener('pointerup', this.onPointerUp);
    root.removeEventListener('pointercancel', this.onPointerCancel);
    root.removeEventListener('lostpointercapture', this.onPointerCancel);
    root.removeEventListener('pointerleave', this.onPointerLeave);
    root.removeEventListener('wheel', this.onWheel);
    root.removeEventListener('dblclick', this.onDoubleClick);
    root.removeEventListener('keydown', this.onKeyDown);
    root.removeEventListener('blur', this.onBlur);
    root.removeEventListener('contextmenu', this.onContextMenu);
    root.removeEventListener('gesturestart', this.onGestureStart);
    root.removeEventListener('gesturechange', this.onGestureChange);
    root.removeEventListener('gestureend', this.onGestureChange);
    this.cancelLongPress();
    this.pointers.clear();
    this.gesture = NONE;
  }

  /** True while a long-press timer is waiting to fire (exposed for leak checks in tests). */
  hasPendingTimer(): boolean {
    return this.longPressTimer !== null;
  }

  private local(event: { clientX: number; clientY: number }): Point {
    const rect = this.root.getBoundingClientRect();
    return { x: event.clientX - rect.left, y: event.clientY - rect.top };
  }

  private layerPointer(pos: Point, event: PointerEvent): DrawingPointer {
    return {
      x: pos.x,
      y: pos.y - this.target.pricePaneTop(),
      pointerType: pointerKind(event.pointerType),
      shiftKey: event.shiftKey,
    };
  }

  private capture(pointerId: number): void {
    try {
      if (typeof this.root.setPointerCapture === 'function') this.root.setPointerCapture(pointerId);
    } catch {
      // The pointer may already be gone (synthetic events, fast taps); capture is best-effort.
    }
  }

  private release(pointerId: number): void {
    try {
      if (typeof this.root.releasePointerCapture === 'function') this.root.releasePointerCapture(pointerId);
    } catch {
      // Not captured: nothing to release.
    }
  }

  private cancelLongPress(): void {
    if (this.longPressTimer !== null) {
      clearTimeout(this.longPressTimer);
      this.longPressTimer = null;
    }
  }

  private setCursor(cursor: string): void {
    if (cursor === this.cursor) return;
    this.cursor = cursor;
    this.root.style.cursor = cursor;
  }

  private refreshCursor(pos: Point, hit: Hit): void {
    const g = this.gesture;
    if (g.kind === 'pan' && g.moved) {
      this.setCursor('grabbing');
      return;
    }
    const layer = this.target.layer();
    const layerY = pos.y - this.target.pricePaneTop();
    if (layer.isBusy()) {
      this.setCursor(layer.cursorAt(pos.x, layerY) ?? 'crosshair');
      return;
    }
    switch (hit.region) {
      case 'plot':
        this.setCursor((hit.pane === 0 ? layer.cursorAt(pos.x, layerY) : null) ?? this.target.plotCursor());
        break;
      case 'priceAxis':
        this.setCursor('ns-resize');
        break;
      case 'timeAxis':
        this.setCursor('ew-resize');
        break;
      default:
        this.setCursor('default');
    }
  }

  private twoPoints(): [Point, Point] | null {
    if (this.pointers.size < 2) return null;
    const it = this.pointers.values();
    const a = it.next().value;
    const b = it.next().value;
    return a && b ? [a, b] : null;
  }

  private readonly onPointerDown = (event: PointerEvent): void => {
    if (event.pointerType === 'mouse' && event.button !== 0) return;
    const target = this.target;
    const pos = this.local(event);
    const touch = event.pointerType === 'touch';
    target.stopFling();
    this.lastPointerType = event.pointerType || 'mouse';
    this.pointers.set(event.pointerId, pos);
    this.capture(event.pointerId);
    const layer = target.layer();

    if (this.pointers.size >= 2) {
      this.cancelLongPress();
      this.lastTap = null;
      this.down = null;
      if (this.pointers.size > 2) return;
      const g = this.gesture;
      if (g.kind === 'layer') layer.pointerCancel();
      if (g.kind === 'scrub') target.hideCrosshair();
      const pts = this.twoPoints();
      if (!pts || layer.isBusy() || !target.hasData()) {
        this.gesture = SUPPRESSED;
        return;
      }
      this.gesture = {
        kind: 'pinch',
        distance: Math.max(10, Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y)),
        midX: (pts[0].x + pts[1].x) / 2,
      };
      return;
    }

    this.down = { x: pos.x, y: pos.y, time: event.timeStamp };
    this.lastDownConsumed = false;
    const hit = target.hit(pos.x, pos.y);

    if ((hit.region === 'plot' && hit.pane === 0) || layer.isBusy()) {
      if (layer.pointerDown(this.layerPointer(pos, event))) {
        this.lastDownConsumed = true;
        this.lastTap = null;
        this.gesture = { kind: 'layer', pointerId: event.pointerId };
        this.refreshCursor(pos, hit);
        return;
      }
    }
    if (layer.isBusy() || !target.hasData()) {
      this.gesture = SUPPRESSED;
      return;
    }

    switch (hit.region) {
      case 'plot':
        this.tracker.reset();
        this.gesture = {
          kind: 'pan',
          pointerId: event.pointerId,
          pane: hit.pane,
          startX: pos.x,
          startY: pos.y,
          lastX: pos.x,
          lastY: pos.y,
          moved: false,
          touch,
        };
        if (touch) this.startLongPress(event.pointerId);
        break;
      case 'priceAxis':
        this.gesture = { kind: 'priceScale', pointerId: event.pointerId, pane: hit.pane, lastY: pos.y };
        break;
      case 'timeAxis':
        this.gesture = { kind: 'timeScale', pointerId: event.pointerId, anchorX: pos.x, lastX: pos.x };
        break;
      default:
        this.gesture = SUPPRESSED;
    }
  };

  private startLongPress(pointerId: number): void {
    this.cancelLongPress();
    this.longPressTimer = setTimeout(() => {
      this.longPressTimer = null;
      const g = this.gesture;
      const p = this.pointers.get(pointerId);
      if (g.kind !== 'pan' || g.pointerId !== pointerId || g.moved || !p) return;
      this.gesture = { kind: 'scrub', pointerId };
      this.lastTap = null;
      this.down = null;
      this.target.showCrosshair(p.x, p.y, 'touch');
    }, LONG_PRESS_MS);
  }

  private readonly onPointerMove = (event: PointerEvent): void => {
    const target = this.target;
    const pos = this.local(event);
    const tracked = this.pointers.get(event.pointerId);
    const layer = target.layer();

    if (!tracked) {
      // Hover (no button held). Touch has no hover.
      if (event.pointerType === 'touch') return;
      this.lastPointerType = event.pointerType || 'mouse';
      const hit = target.hit(pos.x, pos.y);
      if (layer.isBusy() || (hit.region === 'plot' && hit.pane === 0)) layer.pointerMove(this.layerPointer(pos, event));
      if (hit.region === 'plot') target.showCrosshair(pos.x, pos.y, 'pointer');
      else target.hideCrosshair();
      this.refreshCursor(pos, hit);
      return;
    }

    tracked.x = pos.x;
    tracked.y = pos.y;
    const g = this.gesture;
    switch (g.kind) {
      case 'layer': {
        if (g.pointerId !== event.pointerId) return;
        layer.pointerMove(this.layerPointer(pos, event));
        const hit = target.hit(pos.x, pos.y);
        if (event.pointerType !== 'touch') {
          if (hit.region === 'plot') target.showCrosshair(pos.x, pos.y, 'pointer');
          else target.hideCrosshair();
        }
        this.refreshCursor(pos, hit);
        return;
      }
      case 'pan': {
        if (g.pointerId !== event.pointerId) return;
        if (!g.moved) {
          const slop = g.touch ? TOUCH_SLOP : MOUSE_SLOP;
          if (Math.hypot(pos.x - g.startX, pos.y - g.startY) < slop) return;
          g.moved = true;
          g.lastX = pos.x;
          g.lastY = pos.y;
          this.cancelLongPress();
          this.tracker.reset();
          this.tracker.add(event.timeStamp, pos.x);
          this.setCursor('grabbing');
          return;
        }
        const dx = pos.x - g.lastX;
        const dy = pos.y - g.lastY;
        g.lastX = pos.x;
        g.lastY = pos.y;
        if (dx !== 0) target.scrollPx(dx);
        if (dy !== 0) target.shiftPrice(g.pane, dy);
        this.tracker.add(event.timeStamp, pos.x);
        if (!g.touch) target.showCrosshair(pos.x, pos.y, 'pointer');
        return;
      }
      case 'scrub':
        if (g.pointerId === event.pointerId) target.showCrosshair(pos.x, pos.y, 'touch');
        return;
      case 'priceScale': {
        if (g.pointerId !== event.pointerId) return;
        const dy = pos.y - g.lastY;
        g.lastY = pos.y;
        // Dragging down widens the range (zooms out); dragging up zooms in.
        if (dy !== 0) target.scalePrice(g.pane, Math.exp(dy * AXIS_DRAG_RATE));
        return;
      }
      case 'timeScale': {
        if (g.pointerId !== event.pointerId) return;
        const dx = pos.x - g.lastX;
        g.lastX = pos.x;
        // Dragging right spreads the bars (zooms in) about where the drag started.
        if (dx !== 0) target.zoomAt(g.anchorX, Math.exp(dx * AXIS_DRAG_RATE));
        return;
      }
      case 'pinch': {
        const pts = this.twoPoints();
        if (!pts) return;
        const distance = Math.max(10, Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y));
        const midX = (pts[0].x + pts[1].x) / 2;
        if (midX !== g.midX) target.scrollPx(midX - g.midX);
        if (distance !== g.distance) target.zoomAt(midX, distance / g.distance);
        g.distance = distance;
        g.midX = midX;
        return;
      }
      default:
        return;
    }
  };

  private readonly onPointerUp = (event: PointerEvent): void => {
    if (!this.pointers.has(event.pointerId)) return;
    const target = this.target;
    const pos = this.local(event);
    this.pointers.delete(event.pointerId);
    this.release(event.pointerId);
    const layer = target.layer();
    const g = this.gesture;
    const down = this.down;
    const isTap =
      down !== null &&
      Math.hypot(pos.x - down.x, pos.y - down.y) < TOUCH_SLOP &&
      event.timeStamp - down.time < LONG_PRESS_MS + 50;

    switch (g.kind) {
      case 'layer':
        if (g.pointerId !== event.pointerId) break;
        layer.pointerUp(this.layerPointer(pos, event));
        this.gesture = NONE;
        break;
      case 'pan':
        if (g.pointerId !== event.pointerId) break;
        this.cancelLongPress();
        this.gesture = NONE;
        if (!g.moved) {
          if (isTap) this.handleTap(pos, event);
        } else if (g.touch) {
          const velocity = this.tracker.velocity(event.timeStamp);
          if (velocity !== 0) target.fling(velocity);
        }
        break;
      case 'scrub':
        target.hideCrosshair();
        this.gesture = NONE;
        break;
      case 'pinch': {
        // Carry on as a one-finger pan with whichever finger is still down.
        const rest = this.pointers.entries().next().value;
        if (rest) {
          const [id, p] = rest;
          this.tracker.reset();
          this.gesture = {
            kind: 'pan',
            pointerId: id,
            pane: Math.max(0, target.hit(p.x, p.y).pane),
            startX: p.x,
            startY: p.y,
            lastX: p.x,
            lastY: p.y,
            moved: true,
            touch: true,
          };
        } else {
          this.gesture = NONE;
        }
        break;
      }
      case 'priceScale':
      case 'timeScale':
        if (g.pointerId !== event.pointerId) break;
        this.gesture = NONE;
        if (isTap) this.handleTap(pos, event);
        break;
      default:
        break;
    }
    if (this.pointers.size === 0) {
      this.gesture = NONE;
      this.down = null;
    }
    if (event.pointerType !== 'touch') {
      const hit = target.hit(pos.x, pos.y);
      // A drag that ends outside the plot (on an axis) must not leave its crosshair behind: no
      // hover move follows until the mouse moves again.
      if (hit.region !== 'plot') target.hideCrosshair();
      this.refreshCursor(pos, hit);
    } else {
      this.setCursor('crosshair');
    }
  };

  /** Touch taps: two quick taps close together act like a double-click. Mice use `dblclick`. */
  private handleTap(pos: Point, event: PointerEvent): void {
    if (event.pointerType !== 'touch') return;
    const prev = this.lastTap;
    if (
      prev &&
      event.timeStamp - prev.time < DOUBLE_TAP_MS &&
      Math.hypot(pos.x - prev.x, pos.y - prev.y) < DOUBLE_TAP_DISTANCE
    ) {
      this.lastTap = null;
      this.doubleActivate(pos);
    } else {
      this.lastTap = { time: event.timeStamp, x: pos.x, y: pos.y };
    }
  }

  private doubleActivate(pos: Point): void {
    const target = this.target;
    const hit = target.hit(pos.x, pos.y);
    if (hit.region === 'priceAxis') {
      target.autoScalePrice(hit.pane);
      return;
    }
    if (hit.region !== 'plot' && hit.region !== 'timeAxis') return;
    const layer = target.layer();
    // A double-click while drawing (or on a drawing) belongs to the drawing layer.
    if (layer.isBusy() || layer.getTool() !== 'cursor') return;
    target.resetView();
  }

  private readonly onPointerCancel = (event: PointerEvent): void => {
    if (!this.pointers.has(event.pointerId)) return;
    this.pointers.delete(event.pointerId);
    this.cancelLongPress();
    const g = this.gesture;
    if (g.kind === 'layer') this.target.layer().pointerCancel();
    if (g.kind === 'scrub') this.target.hideCrosshair();
    this.gesture = this.pointers.size === 0 ? NONE : SUPPRESSED;
    this.down = null;
    this.lastTap = null;
  };

  private readonly onPointerLeave = (event: PointerEvent): void => {
    if (event.pointerType === 'touch' || this.pointers.has(event.pointerId)) return;
    this.target.hideCrosshair();
  };

  private readonly onWheel = (event: WheelEvent): void => {
    const target = this.target;
    if (!target.hasData()) return;
    const pos = this.local(event);
    const hit = target.hit(pos.x, pos.y);
    if (hit.region === 'none') return;
    // From here on the chart owns the gesture, so the page must not scroll or zoom.
    event.preventDefault();
    target.stopFling();
    if (target.layer().isBusy() || this.pointers.size > 0) return;

    const { dx, dy } = normalizeWheel(event, target.pageSize());
    if (event.ctrlKey || event.metaKey) {
      if (dy !== 0) target.zoomAt(pos.x, wheelZoomFactor(dy, true));
    } else if (hit.region === 'priceAxis') {
      if (dy !== 0) target.scalePrice(hit.pane, 1 / wheelZoomFactor(dy, false));
    } else if (Math.abs(dx) > Math.abs(dy)) {
      target.scrollPx(-dx);
    } else if (dy !== 0) {
      target.zoomAt(pos.x, wheelZoomFactor(dy, false));
    }
    if (hit.region === 'plot') target.showCrosshair(pos.x, pos.y, 'pointer');
  };

  /**
   * Safari trackpad pinch. The default action (page zoom) is cancelled whenever the chart has
   * data; the zoom itself is skipped while fingers are on a touch screen, because those pinches
   * are already handled through pointer events.
   */
  private readonly onGestureStart = (event: Event): void => {
    if (!this.target.hasData()) return;
    event.preventDefault();
    this.lastGestureScale = 1;
  };

  private readonly onGestureChange = (event: Event): void => {
    const target = this.target;
    if (!target.hasData()) return;
    event.preventDefault();
    const scale = gestureScale(event);
    if (scale === null) return;
    const previous = this.lastGestureScale;
    this.lastGestureScale = scale;
    if (scale === previous || this.pointers.size > 0 || target.layer().isBusy()) return;
    const point = clientPoint(event);
    const rect = this.root.getBoundingClientRect();
    // Zoom about the cursor when the event says where it is, otherwise about the middle.
    const x = point ? point.clientX - rect.left : rect.width / 2;
    target.stopFling();
    target.zoomAt(x, Math.min(2, Math.max(0.5, scale / previous)));
  };

  private readonly onDoubleClick = (event: MouseEvent): void => {
    // Touch double-taps are detected from pointer events (browsers differ on dblclick for touch).
    if (this.lastPointerType === 'touch' || this.lastDownConsumed) return;
    if (!this.target.hasData()) return;
    this.doubleActivate(this.local(event));
  };

  private readonly onKeyDown = (event: KeyboardEvent): void => {
    if (event.defaultPrevented) return;
    if (this.target.handleKey(event)) event.preventDefault();
  };

  private readonly onBlur = (): void => {
    this.target.blur();
  };

  private readonly onContextMenu = (event: Event): void => {
    // A long-press must scrub the crosshair, not open the browser's context menu.
    if (this.lastPointerType === 'touch') event.preventDefault();
  };
}
