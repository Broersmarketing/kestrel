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
import { completeDrawing, completePoints } from './tools';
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
import { DRAWING_TOOL_META, MAX_FREEHAND_POINTS, MAX_OPEN_POINTS } from './types';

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
const MEASURE_ID = '__measure__';
/** Pixels a freehand stroke must travel before another point is recorded. */
const FREEHAND_STEP = 2;
/** Clicking within this many pixels of an open path's last point finishes it. */
const FINISH_RADIUS = 5;

/** An armed tool and how far the user has got with it. Exists whenever the tool is not 'cursor'. */
interface Creation {
  type: DrawingType;
  /** Anchors placed so far (for a one-point tool, always empty until it is finished). */
  placed: DrawingPoint[];
  /** Latest pointer position resolved to data space; drives the preview. */
  cursor: DrawingPoint | null;
  /** True between pointerDown and pointerUp. */
  pressed: boolean;
  /** Pixel position of the press that placed the first anchor, while that press is still held. */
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
 *  - View tools (measure, zoom) never touch the drawing list. A finished measurement stays on
 *    screen until the next press or tool; a finished zoom area is handed to `onZoomRange`. Both
 *    then return to the cursor through `onToolDone`.
 *  - With `setKeepTool(true)` a finished drawing leaves its tool armed (no `onToolDone`), and with
 *    `setLockAll(true)` every drawing behaves as locked.
 */
export function createDrawingLayer(host: DrawingLayerHost): DrawingLayer {
  let drawings: Drawing[] = [];
  let tool: DrawingTool = 'cursor';
  let selected: string | null = null;
  let hovered: string | null = null;
  let style: DrawingStyle = { color: DEFAULT_DRAWING_COLOR, lineWidth: 2, lineStyle: 'solid' };
  let creation: Creation | null = null;
  let drag: Drag | null = null;
  let eraser = false;
  let keepTool = false;
  let lockAll = false;
  /** The measure tool's last result, shown until the next press. Never part of `drawings`. */
  let measurement: Drawing | null = null;

  function isLocked(drawing: Drawing): boolean {
    return lockAll || drawing.locked === true;
  }

  function freshCreation(type: DrawingType): Creation {
    return { type, placed: [], cursor: null, pressed: false, pressOrigin: null };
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

  /** Point for a later anchor, honouring the Shift constraint against the previous one. */
  function nextPoint(coords: CoordSpace, p: DrawingPointer, type: DrawingType, previous: DrawingPoint): DrawingPoint {
    return constrainHorizontal(type, previous, resolvePoint(coords, p), p.shiftKey);
  }

  /** Anchors a fixed-count tool needs from the user (open and freehand tools: no fixed count). */
  function needed(type: DrawingType): number | null {
    const meta = DRAWING_TOOL_META[type];
    return meta.open || meta.freehand ? null : meta.points;
  }

  /** A view tool is done: show the measurement or hand over the zoom range, then back to the cursor. */
  function finishViewTool(type: DrawingType, placed: DrawingPoint[]): void {
    creation = null;
    tool = 'cursor';
    hovered = null;
    if (type === 'measure') {
      measurement = { id: MEASURE_ID, type, points: placed.slice(0, 2), color: style.color, lineWidth: style.lineWidth, lineStyle: style.lineStyle };
    } else {
      host.onZoomRange?.(Math.min(placed[0].time, placed[1].time), Math.max(placed[0].time, placed[1].time));
    }
    host.onToolDone();
    host.requestRender();
  }

  function finishCreation(type: DrawingType, placed: DrawingPoint[]): void {
    if (DRAWING_TOOL_META[type].transient) {
      finishViewTool(type, placed);
      return;
    }
    const done = completeDrawing(type, placed, host.coords());
    if (!done) {
      // Nothing can be made from these points (a bars pattern over no bars): keep waiting.
      host.requestRender();
      return;
    }
    const drawing = createDrawing(type, done.points, style);
    if (done.bars) drawing.bars = done.bars;
    drawings = [...drawings, drawing];
    // Stay in drawing mode: the same tool is armed again for the next drawing.
    creation = keepTool ? freshCreation(type) : null;
    if (!keepTool) tool = 'cursor';
    hovered = null;
    selected = drawing.id;
    host.onChange(drawings.slice(), { kind: 'add', id: drawing.id });
    // The owner may have replaced the list from inside onChange; only announce a selection that still exists.
    if (selected === drawing.id) host.onSelect(drawing.id);
    if (tool === 'cursor') host.onToolDone();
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
    if (!target || isLocked(target)) return false;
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
    const { type, placed, cursor } = creation;
    const meta = DRAWING_TOOL_META[type];
    const base = { id: PREVIEW_ID, type, color: style.color, lineWidth: style.lineWidth, lineStyle: style.lineStyle, text: meta.text };
    const toPx = (pt: DrawingPoint): Pt => ({ x: coords.timeToX(pt.time), y: coords.priceToY(pt.price) });
    if (meta.freehand) {
      if (placed.length >= 2) renderDrawing(ctx, { ...base, points: placed }, coords, theme, format);
      else if (cursor) renderHandles(ctx, [toPx(cursor)], theme);
      return;
    }
    if (meta.points === 1 && !meta.open) {
      if (cursor) renderDrawing(ctx, { ...base, points: completePoints(type, [cursor], coords) }, coords, theme, format);
      return;
    }
    if (placed.length === 0) {
      // Not started: show where the first anchor would land (useful with the magnet on).
      if (cursor) renderHandles(ctx, [toPx(cursor)], theme);
      return;
    }
    const points = [...placed, cursor ?? placed[placed.length - 1]];
    const count = needed(type);
    if (count === null || points.length >= count) {
      const preview: Drawing = { ...base, points };
      if (!isDegenerate(type, preview.points)) renderDrawing(ctx, preview, coords, theme, format);
    } else {
      // Not enough points for the shape yet: connect the anchors so far.
      ctx.save();
      ctx.strokeStyle = style.color;
      ctx.lineWidth = style.lineWidth;
      ctx.setLineDash([4, 4]);
      ctx.beginPath();
      points.map(toPx).forEach((q, i) => (i === 0 ? ctx.moveTo(q.x, q.y) : ctx.lineTo(q.x, q.y)));
      ctx.stroke();
      ctx.restore();
    }
    renderHandles(ctx, points.map(toPx), theme);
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

    setEraser(on) {
      if (on === eraser) return;
      eraser = on;
      if (on && drag) revertDrag();
      host.requestRender();
    },

    setKeepTool(on) {
      keepTool = on;
    },

    setLockAll(on) {
      if (on === lockAll) return;
      lockAll = on;
      if (on && drag) revertDrag();
      host.requestRender();
    },

    hasMeasurement() {
      return measurement !== null;
    },

    clearMeasurement() {
      if (!measurement) return;
      measurement = null;
      host.requestRender();
    },

    setTool(next) {
      if (next === tool) return;
      tool = next;
      creation = next === 'cursor' ? null : freshCreation(next);
      drag = null;
      hovered = null;
      measurement = null;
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
        const meta = DRAWING_TOOL_META[active.type];
        if (meta.freehand) {
          active.placed = [firstPoint(coords, p, active.type)];
          active.cursor = active.placed[0];
        } else if (meta.points === 1 && !meta.open) {
          active.cursor = firstPoint(coords, p, active.type);
        } else if (active.placed.length === 0) {
          active.placed = [firstPoint(coords, p, active.type)];
          active.cursor = active.placed[0];
          active.pressOrigin = { x: p.x, y: p.y };
        } else {
          active.cursor = nextPoint(coords, p, active.type, active.placed[active.placed.length - 1]);
        }
        host.requestRender();
        return true;
      }

      if (drag) revertDrag();
      if (measurement) {
        // Any press clears the last measurement, and then does what it would have done anyway.
        measurement = null;
        host.requestRender();
      }
      if (!coords) return false;
      const hit = findHit(coords, p.x, p.y, hitTolerance(p.pointerType));
      if (eraser) {
        if (!hit) return false;
        if (isLocked(hit.drawing)) return true;
        const target = hit.drawing;
        drawings = drawings.filter((d) => d !== target);
        if (hovered === target.id) hovered = null;
        host.onChange(drawings.slice(), { kind: 'remove', id: target.id });
        if (selected === target.id) select(null);
        host.requestRender();
        return true;
      }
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
        locked: isLocked(hit.drawing),
      };
      select(hit.drawing.id);
      host.requestRender();
      return true;
    },

    pointerMove(p) {
      const coords = host.coords();
      if (creation) {
        const active = creation;
        const busy = active.pressed || active.placed.length > 0;
        if (!coords) return busy;
        if (DRAWING_TOOL_META[active.type].freehand) {
          if (active.pressed && active.placed.length > 0) {
            const last = active.placed[active.placed.length - 1];
            const lx = coords.timeToX(last.time);
            const ly = coords.priceToY(last.price);
            if (Math.hypot(p.x - lx, p.y - ly) >= FREEHAND_STEP && active.placed.length < MAX_FREEHAND_POINTS) {
              active.placed.push(resolvePoint(coords, p));
            }
          }
          active.cursor = resolvePoint(coords, p);
          host.requestRender();
          return busy;
        }
        const last = active.placed[active.placed.length - 1];
        active.cursor = last ? nextPoint(coords, p, active.type, last) : firstPoint(coords, p, active.type);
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
        const meta = DRAWING_TOOL_META[active.type];
        if (meta.freehand) {
          if (active.placed.length >= 2 && !isDegenerate(active.type, active.placed)) finishCreation(active.type, active.placed);
          else {
            // A click without a stroke draws nothing; the tool stays armed.
            active.placed = [];
            host.requestRender();
          }
          return true;
        }
        if (meta.points === 1 && !meta.open) {
          finishCreation(active.type, [firstPoint(coords, p, active.type)]);
          return true;
        }
        if (active.placed.length === 0) return true;
        const count = needed(active.type);
        if (origin && active.placed.length === 1) {
          if (distance(origin, p) <= CREATE_DRAG_THRESHOLD) {
            // A plain click: the first point is placed, the next comes from the next click.
            active.cursor = active.placed[0];
            host.requestRender();
            return true;
          }
          // Pressed and dragged: the release places the second point.
        }
        const last = active.placed[active.placed.length - 1];
        const next = nextPoint(coords, p, active.type, last);
        active.cursor = next;
        if (count === null) {
          // Open path: clicking the last point again finishes it.
          const lx = coords.timeToX(last.time);
          const ly = coords.priceToY(last.price);
          if (Math.hypot(p.x - lx, p.y - ly) <= FINISH_RADIUS) {
            if (active.placed.length >= meta.points) finishCreation(active.type, active.placed);
            host.requestRender();
            return true;
          }
          active.placed.push(next);
          if (active.placed.length >= MAX_OPEN_POINTS) finishCreation(active.type, active.placed);
          else host.requestRender();
          return true;
        }
        const candidate = [...active.placed, next];
        if (candidate.length >= count) {
          if (isDegenerate(active.type, candidate)) {
            host.requestRender();
            return true;
          }
          finishCreation(active.type, candidate);
          return true;
        }
        if (next.time !== last.time || next.price !== last.price) active.placed.push(next);
        host.requestRender();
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
        // Drop a first point that only exists because of the aborted press; keep earlier ones.
        if (creation.pressOrigin || DRAWING_TOOL_META[creation.type].freehand) creation.placed = [];
        creation.pressed = false;
        creation.pressOrigin = null;
        creation.cursor = creation.placed[creation.placed.length - 1] ?? null;
      }
      drag = null;
      hovered = null;
      host.requestRender();
    },

    keyDown(e) {
      switch (e.key) {
        case 'Escape':
          if (creation) {
            // An open path with enough points is finished, not thrown away.
            const meta = DRAWING_TOOL_META[creation.type];
            if (meta.open && creation.placed.length >= meta.points && !creation.pressed) finishCreation(creation.type, creation.placed);
            else cancelCreation();
            return true;
          }
          if (drag) {
            revertDrag();
            return true;
          }
          if (measurement) {
            measurement = null;
            host.requestRender();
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
        if (drag.original.type === 'hray') return 'move';
        return 'grabbing';
      }
      const coords = host.coords();
      if (!coords) return null;
      const hit = findHit(coords, x, y, HIT_TOLERANCE_MOUSE);
      if (!hit) return null;
      if (eraser) return isLocked(hit.drawing) ? 'not-allowed' : null;
      if (isLocked(hit.drawing)) return 'pointer';
      if (hit.target === 'body') return 'move';
      if (hit.drawing.type === 'hline') return 'ns-resize';
      if (hit.drawing.type === 'vline') return 'ew-resize';
      return 'grab';
    },

    isBusy() {
      if (drag) return true;
      return creation !== null && (creation.pressed || creation.placed.length > 0);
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
          renderDrawing(ctx, drawing, coords, theme, format, { selected: isSelected, hovered: drawing.id === hovered, invalidate: host.requestRender });
          if (isSelected) selectedDrawing = drawing;
        }
        if (selectedDrawing) {
          renderHandles(ctx, handlePositions(selectedDrawing, coords), theme, isLocked(selectedDrawing));
        }
        if (measurement) renderDrawing(ctx, measurement, coords, theme, format);
        renderPreview(ctx, coords, format);
      } finally {
        ctx.restore();
      }
    },
  };
}
