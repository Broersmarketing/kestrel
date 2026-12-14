/**
 * The drawing layer's interaction state machine. It owns the drawing list, the armed tool, the
 * selection, an in-progress creation and an in-progress drag, and turns pointer / key events into
 * edits that are reported to the host once per completed gesture.
 *
 * All geometry and data-space edits live in geometry.ts / edit.ts; painting lives in render.ts.
 */
import { formatPrice } from '../../lib/format';
import { DEFAULT_DRAWING_COLOR } from '../../palette';
import {
  constrainHorizontal,
  createDrawing,
  isDegenerate,
  moveHandle,
  normalizePoint,
  nudgeDrawing,
  pointsEqual,
  tickDecimals,
  translateDrawing,
} from './edit';
import type { Pt } from './geometry';
import { distance, handlePositions, hitTestDrawing } from './geometry';
import type { PriceFormatter } from './render';
import { renderDrawing, renderHandles } from './render';
import type {
  CoordSpace,
  Drawing,
  DrawingKey,
  DrawingLayer,
  DrawingLayerHost,
  DrawingPoint,
  DrawingPointer,
  DrawingStyle,
  DrawingTool,
  DrawingType,
} from './types';
import { DRAWING_TOOL_META } from './types';

/** Hit tolerance in px for mouse and pen. */
export const HIT_TOLERANCE_MOUSE = 6;
/** Hit tolerance in px for touch. */
export const HIT_TOLERANCE_TOUCH = 16;
/** Magnet radius in px for mouse and pen. */
export const SNAP_RADIUS_MOUSE = 10;
/** Magnet radius in px for touch. */
export const SNAP_RADIUS_TOUCH = 18;
/** A press that travels further than this before release places the second point of a two-point tool. */
export const CREATE_DRAG_THRESHOLD = 6;

const EDIT_DRAG_THRESHOLD_MOUSE = 3;
const EDIT_DRAG_THRESHOLD_TOUCH = 8;
const PREVIEW_ID = '__preview__';

/** An armed tool and how far the user has got with it. Exists whenever the tool is not 'cursor'. */
interface Creation {
  type: DrawingType;
  /** First anchor of a two-point tool, once placed. */
  first: DrawingPoint | null;
  /** Latest pointer position resolved to data space; drives the preview. */
  cursor: DrawingPoint | null;
  /** True between pointerDown and pointerUp. */
  pressed: boolean;
  /** Pixel position of the press that placed `first`, while that press is still held. */
  pressOrigin: Pt | null;
}

/** A press on an existing drawing that may turn into a move or reshape. */
interface Drag {
  target: 'body' | { handle: number };
  /** The stored drawing being dragged (identity is used to find it in the list). */
  original: Drawing;
  /** Edited copy shown while dragging; `original` itself until something changes. */
  working: Drawing;
  origin: Pt;
  threshold: number;
  /** True once the pointer travelled past the threshold. */
  moved: boolean;
  locked: boolean;
}

interface Hit {
  drawing: Drawing;
  target: 'body' | { handle: number };
}

function hitTolerance(pointerType: DrawingPointer['pointerType']): number {
  return pointerType === 'touch' ? HIT_TOLERANCE_TOUCH : HIT_TOLERANCE_MOUSE;
}

function snapRadius(pointerType: DrawingPointer['pointerType']): number {
  return pointerType === 'touch' ? SNAP_RADIUS_TOUCH : SNAP_RADIUS_MOUSE;
}

/**
 * Pointer position as a data point: the magnet's snapped candle value when there is one within
 * reach, otherwise the raw time (whole ms) and price under the pointer.
 */
function resolvePoint(coords: CoordSpace, p: DrawingPointer): DrawingPoint {
  const snapped = coords.snap(p.x, p.y, snapRadius(p.pointerType));
  if (snapped) return { time: snapped.time, price: snapped.price };
  return { time: Math.round(coords.xToTime(p.x)), price: coords.yToPrice(p.y) };
}

/**
 * Creates the drawing layer for one chart.
 *
 * Behaviour summary (the full event-routing contract is on `DrawingLayer` in types.ts):
 *  - Return values: `pointerDown` returns true when a tool is armed or a drawing was hit;
 *    `pointerMove` returns true only while `isBusy()` (hover and armed-but-idle moves return false
 *    so the engine keeps updating its crosshair); `pointerUp` returns true when it ends a press
 *    this layer consumed.
 *  - `isBusy()` is true while a pointer is held on a tool/drawing or the first point of a
 *    two-point tool has been placed — not merely because a tool is armed.
 *  - Creation finishes on pointer up. A degenerate second point (same spot as the first; equal
 *    prices for fib) is ignored and the tool keeps waiting for a valid one, so no zero-length
 *    drawing is ever emitted. On completion the layer resets its own tool to 'cursor' and then
 *    calls onChange('add') → onSelect(id) → onToolDone().
 *  - Setters (`setDrawings`, `setTool`, `setSelected`, `setDefaultStyle`) never call back into the
 *    host except `requestRender`, so they are safe to call from host callbacks.
 *  - Drawings handed to `setDrawings` are never mutated; edits produce new objects and untouched
 *    drawings keep their identity.
 */
export function createDrawingLayer(host: DrawingLayerHost): DrawingLayer {
  let drawings: Drawing[] = [];
  let tool: DrawingTool = 'cursor';
  let selected: string | null = null;
  let hovered: string | null = null;
  let style: DrawingStyle = { color: DEFAULT_DRAWING_COLOR, lineWidth: 2, lineStyle: 'solid' };
  let creation: Creation | null = null;
  let drag: Drag | null = null;

  function freshCreation(type: DrawingType): Creation {
    return { type, first: null, cursor: null, pressed: false, pressOrigin: null };
  }

  function findById(id: string | null): Drawing | undefined {
    return id === null ? undefined : drawings.find((d) => d.id === id);
  }

  /** Selected drawing's handles first, then topmost (last in the array) drawing wins. */
  function findHit(coords: CoordSpace, x: number, y: number, tolerance: number): Hit | null {
    const current = findById(selected);
    if (current) {
      const hit = hitTestDrawing(current, coords, x, y, tolerance);
      if (hit !== null && hit !== 'body') return { drawing: current, target: hit };
    }
    for (let i = drawings.length - 1; i >= 0; i--) {
      const hit = hitTestDrawing(drawings[i], coords, x, y, tolerance);
      if (hit !== null) return { drawing: drawings[i], target: hit };
    }
    return null;
  }

  function select(id: string | null): void {
    if (selected === id) return;
    selected = id;
    host.onSelect(id);
  }

  /** Point for the tool's first (or only) anchor. */
  function firstPoint(coords: CoordSpace, p: DrawingPointer, type: DrawingType): DrawingPoint {
    return normalizePoint(type, resolvePoint(coords, p), coords.minTick);
  }

  /** Point for the second anchor, honouring the Shift constraint against the first. */
  function secondPoint(coords: CoordSpace, p: DrawingPointer, type: DrawingType, first: DrawingPoint): DrawingPoint {
    return constrainHorizontal(type, first, resolvePoint(coords, p), p.shiftKey);
  }

  function finishCreation(type: DrawingType, points: DrawingPoint[]): void {
    const drawing = createDrawing(type, points, style);
    drawings = [...drawings, drawing];
    creation = null;
    tool = 'cursor';
    hovered = null;
    selected = drawing.id;
    host.onChange(drawings.slice(), { kind: 'add', id: drawing.id });
    // The owner may have replaced the list from inside onChange; only announce a selection that still exists.
    if (selected === drawing.id) host.onSelect(drawing.id);
    host.onToolDone();
    host.requestRender();
  }

  function cancelCreation(): void {
    creation = null;
    tool = 'cursor';
    host.onToolDone();
    host.requestRender();
  }

  function updateDrag(active: Drag, coords: CoordSpace, p: DrawingPointer): void {
    if (!active.moved) {
      if (distance(active.origin, p) <= active.threshold) return;
      active.moved = true;
    }
    if (active.locked) return;
    if (active.target === 'body') {
      const dTime = coords.xToTime(p.x) - coords.xToTime(active.origin.x);
      const dPrice = coords.yToPrice(p.y) - coords.yToPrice(active.origin.y);
      if (!Number.isFinite(dTime) || !Number.isFinite(dPrice)) return;
      active.working = translateDrawing(active.original, dTime, dPrice, coords.minTick);
    } else {
      active.working = moveHandle(active.original, active.target.handle, resolvePoint(coords, p), {
        minTick: coords.minTick,
        horizontal: p.shiftKey,
      });
    }
  }

  function revertDrag(): void {
    if (!drag) return;
    drag = null;
    host.requestRender();
  }

  function removeSelected(): boolean {
    const target = findById(selected);
    if (!target) return false;
    if (drag) drag = null;
    drawings = drawings.filter((d) => d !== target);
    selected = null;
    if (hovered === target.id) hovered = null;
    host.onChange(drawings.slice(), { kind: 'remove', id: target.id });
    host.onSelect(null);
    host.requestRender();
    return true;
  }

  function nudgeSelected(e: DrawingKey): boolean {
    if (tool !== 'cursor' || drag || e.altKey || e.ctrlKey || e.metaKey) return false;
    const target = findById(selected);
    if (!target || target.locked) return false;
    const coords = host.coords();
    if (!coords) return false;
    const amount = e.shiftKey ? 10 : 1;
    let bars = 0;
    let ticks = 0;
    if (e.key === 'ArrowLeft') bars = -amount;
    else if (e.key === 'ArrowRight') bars = amount;
    else if (e.key === 'ArrowUp') ticks = amount;
    else ticks = -amount;
    const next = nudgeDrawing(target, coords, bars, ticks);
    if (next === target) return false;
    drawings = drawings.map((d) => (d === target ? next : d));
    host.onChange(drawings.slice(), { kind: 'update', id: next.id });
    host.requestRender();
    return true;
  }

  function priceFormatter(coords: CoordSpace): PriceFormatter {
    const custom = host.formatPrice;
    if (typeof custom === 'function') return (price) => custom.call(host, price);
    const decimals = tickDecimals(coords.minTick);
    return (price) => formatPrice(price, decimals);
  }

  function renderPreview(ctx: CanvasRenderingContext2D, coords: CoordSpace, format: PriceFormatter): void {
    if (!creation) return;
    const theme = host.theme();
    const { type, first, cursor } = creation;
    const base = { id: PREVIEW_ID, type, color: style.color, lineWidth: style.lineWidth, lineStyle: style.lineStyle };
    if (DRAWING_TOOL_META[type].points === 1) {
      if (cursor) renderDrawing(ctx, { ...base, points: [cursor] }, coords, theme, format);
      return;
    }
    if (!first) {
      // Not started: show where the first anchor would land (useful with the magnet on).
      if (cursor) renderHandles(ctx, [{ x: coords.timeToX(cursor.time), y: coords.priceToY(cursor.price) }], theme);
      return;
    }
    const second = cursor ?? first;
    const preview: Drawing = { ...base, points: [first, second] };
    if (!isDegenerate(type, preview.points)) renderDrawing(ctx, preview, coords, theme, format);
    const anchors = [first, second].map((pt) => ({ x: coords.timeToX(pt.time), y: coords.priceToY(pt.price) }));
    renderHandles(ctx, anchors, theme);
  }

  return {
    setDrawings(next) {
      drawings = next.slice();
      if (selected !== null && !drawings.some((d) => d.id === selected)) selected = null;
      if (hovered !== null && !drawings.some((d) => d.id === hovered)) hovered = null;
      // A drag only survives if the very object being dragged is still in the list.
      if (drag && !drawings.includes(drag.original)) drag = null;
      host.requestRender();
    },

    getDrawings() {
      return drawings.slice();
    },

    setTool(next) {
      if (next === tool) return;
      tool = next;
      creation = next === 'cursor' ? null : freshCreation(next);
      drag = null;
      hovered = null;
      host.requestRender();
    },

    getTool() {
      return tool;
    },

    setSelected(id) {
      const next = id !== null && drawings.some((d) => d.id === id) ? id : null;
      if (next === selected) return;
      selected = next;
      if (drag && drag.original.id !== next) drag = null;
      host.requestRender();
    },

    getSelected() {
      return selected;
    },

    setDefaultStyle(next) {
      style = { color: next.color, lineWidth: next.lineWidth, lineStyle: next.lineStyle };
      if (creation) host.requestRender();
    },

    pointerDown(p) {
      const coords = host.coords();
      if (creation) {
        if (!coords) return true;
        const active = creation;
        active.pressed = true;
        active.pressOrigin = null;
        if (DRAWING_TOOL_META[active.type].points === 1) {
          active.cursor = firstPoint(coords, p, active.type);
        } else if (!active.first) {
          active.first = firstPoint(coords, p, active.type);
          active.cursor = active.first;
          active.pressOrigin = { x: p.x, y: p.y };
        } else {
          active.cursor = secondPoint(coords, p, active.type, active.first);
        }
        host.requestRender();
        return true;
      }

      if (drag) revertDrag();
      if (!coords) return false;
      const hit = findHit(coords, p.x, p.y, hitTolerance(p.pointerType));
      if (!hit) {
        if (selected !== null) {
          select(null);
          host.requestRender();
        }
        return false;
      }
      drag = {
        target: hit.target,
        original: hit.drawing,
        working: hit.drawing,
        origin: { x: p.x, y: p.y },
        threshold: p.pointerType === 'touch' ? EDIT_DRAG_THRESHOLD_TOUCH : EDIT_DRAG_THRESHOLD_MOUSE,
        moved: false,
        locked: hit.drawing.locked === true,
      };
      select(hit.drawing.id);
      host.requestRender();
      return true;
    },

    pointerMove(p) {
      const coords = host.coords();
      if (creation) {
        const busy = creation.pressed || creation.first !== null;
        if (!coords) return busy;
        creation.cursor = creation.first
          ? secondPoint(coords, p, creation.type, creation.first)
          : firstPoint(coords, p, creation.type);
        host.requestRender();
        return busy;
      }
      if (drag) {
        if (coords) {
          updateDrag(drag, coords, p);
          host.requestRender();
        }
        return true;
      }
      if (!coords) return false;
      const hit = p.pointerType === 'touch' ? null : findHit(coords, p.x, p.y, hitTolerance(p.pointerType));
      const id = hit ? hit.drawing.id : null;
      if (id !== hovered) {
        hovered = id;
        host.requestRender();
      }
      return false;
    },

    pointerUp(p) {
      const coords = host.coords();
      if (creation) {
        const active = creation;
        if (!active.pressed) return false;
        active.pressed = false;
        const origin = active.pressOrigin;
        active.pressOrigin = null;
        if (!coords) return true;
        if (DRAWING_TOOL_META[active.type].points === 1) {
          finishCreation(active.type, [firstPoint(coords, p, active.type)]);
          return true;
        }
        if (!active.first) return true;
        if (origin && distance(origin, p) <= CREATE_DRAG_THRESHOLD) {
          // A plain click: the first point is placed, the second comes from the next click.
          active.cursor = active.first;
          host.requestRender();
          return true;
        }
        const second = secondPoint(coords, p, active.type, active.first);
        active.cursor = second;
        if (isDegenerate(active.type, [active.first, second])) {
          host.requestRender();
          return true;
        }
        finishCreation(active.type, [active.first, second]);
        return true;
      }

      if (!drag) return false;
      const active = drag;
      if (coords) updateDrag(active, coords, p);
      drag = null;
      if (active.moved && !active.locked && !pointsEqual(active.original.points, active.working.points)) {
        const { original, working } = active;
        drawings = drawings.map((d) => (d === original ? working : d));
        host.onChange(drawings.slice(), { kind: 'update', id: working.id });
      }
      host.requestRender();
      return true;
    },

    pointerCancel() {
      if (creation && creation.pressed) {
        // Drop a first point that only exists because of the aborted press; keep an earlier one.
        if (creation.pressOrigin) creation.first = null;
        creation.pressed = false;
        creation.pressOrigin = null;
        creation.cursor = creation.first;
      }
      drag = null;
      hovered = null;
      host.requestRender();
    },

    keyDown(e) {
      switch (e.key) {
        case 'Escape':
          if (creation) {
            cancelCreation();
            return true;
          }
          if (drag) {
            revertDrag();
            return true;
          }
          if (selected !== null) {
            select(null);
            host.requestRender();
            return true;
          }
          return false;
        case 'Delete':
        case 'Backspace':
          if (e.altKey || e.ctrlKey || e.metaKey) return false;
          return removeSelected();
        case 'ArrowLeft':
        case 'ArrowRight':
        case 'ArrowUp':
        case 'ArrowDown':
          return nudgeSelected(e);
        default:
          return false;
      }
    },

    cursorAt(x, y) {
      if (tool !== 'cursor') return 'crosshair';
      if (drag) {
        if (drag.locked) return drag.moved ? 'not-allowed' : 'pointer';
        if (drag.target === 'body') return 'move';
        if (drag.original.type === 'hline') return 'ns-resize';
        if (drag.original.type === 'vline') return 'ew-resize';
        return 'grabbing';
      }
      const coords = host.coords();
      if (!coords) return null;
      const hit = findHit(coords, x, y, HIT_TOLERANCE_MOUSE);
      if (!hit) return null;
      if (hit.drawing.locked) return 'pointer';
      if (hit.target === 'body') return 'move';
      if (hit.drawing.type === 'hline') return 'ns-resize';
      if (hit.drawing.type === 'vline') return 'ew-resize';
      return 'grab';
    },

    isBusy() {
      if (drag) return true;
      return creation !== null && (creation.pressed || creation.first !== null);
    },

    render(ctx) {
      const coords = host.coords();
      if (!coords) return;
      const theme = host.theme();
      const format = priceFormatter(coords);
      ctx.save();
      try {
        let selectedDrawing: Drawing | null = null;
        for (const stored of drawings) {
          const drawing = drag && drag.original === stored ? drag.working : stored;
          const isSelected = drawing.id === selected;
          renderDrawing(ctx, drawing, coords, theme, format, { selected: isSelected, hovered: drawing.id === hovered });
          if (isSelected) selectedDrawing = drawing;
        }
        if (selectedDrawing) {
          renderHandles(ctx, handlePositions(selectedDrawing, coords), theme, selectedDrawing.locked === true);
        }
        renderPreview(ctx, coords, format);
      } finally {
        ctx.restore();
      }
    },
  };
}
