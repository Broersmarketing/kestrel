import { useLayoutEffect, useRef, useState } from 'react';
import type { PointerEvent, RefObject } from 'react';
import type { BarPosition } from '../../../store';

/** Gap kept between a floating bar and the edges of the chart. */
export const BAR_EDGE = 8;

/** Where `bar` is on screen, relative to the chart stage (includes the default spot's transform). */
export function measuredPosition(bar: HTMLElement): BarPosition {
  const stage = bar.offsetParent as HTMLElement | null;
  const box = bar.getBoundingClientRect();
  const origin = stage?.getBoundingClientRect() ?? { left: 0, top: 0 };
  return { x: Math.round(box.left - origin.left), y: Math.round(box.top - origin.top) };
}

/** `pos` moved so all of `bar` stays inside the chart stage, BAR_EDGE from its edges. */
export function clampPosition(pos: BarPosition, bar: HTMLElement): BarPosition {
  const stage = bar.offsetParent as HTMLElement | null;
  if (!stage) return pos;
  const maxX = Math.max(BAR_EDGE, stage.clientWidth - bar.offsetWidth - BAR_EDGE);
  const maxY = Math.max(BAR_EDGE, stage.clientHeight - bar.offsetHeight - BAR_EDGE);
  return { x: Math.min(maxX, Math.max(BAR_EDGE, pos.x)), y: Math.min(maxY, Math.max(BAR_EDGE, pos.y)) };
}

/** Options of {@link useDraggableBar}. */
export interface DraggableBarOptions {
  /** The bar. Its offset parent is the area it moves in. */
  ref: RefObject<HTMLElement | null>;
  /** The remembered spot, or null while the bar is at its default spot. */
  saved: BarPosition | null;
  /** Remembers a spot (null: back to the default). */
  save: (position: BarPosition | null) => void;
  /** Values that change the bar's size; a remembered spot is clamped again when they change. */
  sizeKey?: unknown;
}

/**
 * Lets a floating bar be moved by a grip: dragging it (the spot is saved when the drag ends),
 * `moveBy` from the arrow keys, and a double-click to put it back at its default spot. A saved
 * spot that no longer fits (the chart got smaller, or the bar wider) is pulled back into view.
 */
export function useDraggableBar({ ref, saved, save, sizeKey }: DraggableBarOptions) {
  const drag = useRef<{ pointerId: number; dx: number; dy: number } | null>(null);
  const [live, setLive] = useState<BarPosition | null>(null);
  const position = live ?? saved;

  useLayoutEffect(() => {
    const bar = ref.current;
    if (!bar || !saved || live) return;
    const clamped = clampPosition(saved, bar);
    if (clamped.x !== saved.x || clamped.y !== saved.y) setLive(clamped);
  }, [ref, saved, live, sizeKey]);

  const gripProps = {
    onPointerDown(event: PointerEvent<HTMLElement>): void {
      if (event.button !== 0) return;
      const bar = ref.current;
      if (!bar) return;
      event.preventDefault();
      event.currentTarget.setPointerCapture(event.pointerId);
      const at = measuredPosition(bar);
      drag.current = { pointerId: event.pointerId, dx: event.clientX - at.x, dy: event.clientY - at.y };
      setLive(at);
    },
    onPointerMove(event: PointerEvent<HTMLElement>): void {
      const d = drag.current;
      const bar = ref.current;
      if (!d || d.pointerId !== event.pointerId || !bar) return;
      setLive(clampPosition({ x: event.clientX - d.dx, y: event.clientY - d.dy }, bar));
    },
    onPointerUp(event: PointerEvent<HTMLElement>): void {
      const d = drag.current;
      if (!d || d.pointerId !== event.pointerId) return;
      drag.current = null;
      if (live) save(live);
      setLive(null);
    },
    onPointerCancel(event: PointerEvent<HTMLElement>): void {
      gripProps.onPointerUp(event);
    },
    onDoubleClick(): void {
      save(null);
    },
  };

  /** Moves the bar by (dx, dy) px from where it is now, and remembers the spot. */
  const moveBy = (dx: number, dy: number): void => {
    const bar = ref.current;
    if (!bar) return;
    const at = position ?? measuredPosition(bar);
    save(clampPosition({ x: at.x + dx, y: at.y + dy }, bar));
  };

  return { position, dragging: drag.current !== null, gripProps, moveBy };
}
