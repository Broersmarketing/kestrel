/**
 * Pure placement maths for floating UI (popovers, menus, tooltips). No DOM access: callers measure
 * and pass rectangles in viewport coordinates.
 */

/** Side of the anchor the floating element sits on. */
export type Side = 'top' | 'bottom' | 'left' | 'right';

/** Alignment along the anchor's edge. */
export type Align = 'start' | 'center' | 'end';

/** Preferred placement: a side, optionally with `-start` / `-end` alignment (default is centred). */
export type Placement = Side | `${Side}-start` | `${Side}-end`;

/** A rectangle in viewport coordinates. */
export interface Rect {
  left: number;
  top: number;
  width: number;
  height: number;
}

/** Input for {@link computePosition}. */
export interface PositionInput {
  /** The anchor's bounding rectangle. Use zero width/height for a point (context menus). */
  anchor: Rect;
  /** Measured size of the floating element. */
  floating: { width: number; height: number };
  /** Size of the layout viewport. */
  viewport: { width: number; height: number };
  placement: Placement;
  /** Gap between anchor and floating element, px. Default 6. */
  offset?: number;
  /** Minimum distance kept from the viewport edges, px. Default 8. */
  padding?: number;
  /** Mirror `start`/`end` for right-to-left layouts (top/bottom sides only). */
  rtl?: boolean;
}

/** Result of {@link computePosition}. */
export interface PositionResult {
  /** Left edge of the floating element, viewport px. */
  left: number;
  /** Top edge of the floating element, viewport px. */
  top: number;
  /** The side actually used after flipping. */
  side: Side;
  align: Align;
  /** Space available on the chosen side along its main axis; use it as a max size so content scrolls. */
  available: number;
}

const OPPOSITE: Record<Side, Side> = { top: 'bottom', bottom: 'top', left: 'right', right: 'left' };

/** Splits `'bottom-start'` into `{ side: 'bottom', align: 'start' }`. A bare side is centred. */
export function parsePlacement(placement: Placement): { side: Side; align: Align } {
  const [side, align] = placement.split('-') as [Side, Align | undefined];
  return { side, align: align ?? 'center' };
}

function clamp(value: number, min: number, max: number): number {
  if (max < min) return min;
  return Math.min(max, Math.max(min, value));
}

/**
 * Places a floating element next to an anchor.
 * 1. Flip: if it does not fit on the preferred side and the opposite side has more room, use the
 *    opposite side.
 * 2. Shift: slide along both axes so it stays `padding` px inside the viewport. If it is larger
 *    than the viewport it is pinned to the top/left padding edge.
 */
export function computePosition(input: PositionInput): PositionResult {
  const { anchor, floating, viewport, placement, offset = 6, padding = 8, rtl = false } = input;
  const parsed = parsePlacement(placement);
  let side = parsed.side;
  let align = parsed.align;
  if (rtl && (side === 'top' || side === 'bottom') && align !== 'center') {
    align = align === 'start' ? 'end' : 'start';
  }

  const space: Record<Side, number> = {
    top: anchor.top - padding - offset,
    bottom: viewport.height - (anchor.top + anchor.height) - padding - offset,
    left: anchor.left - padding - offset,
    right: viewport.width - (anchor.left + anchor.width) - padding - offset,
  };
  const vertical = side === 'top' || side === 'bottom';
  const needed = vertical ? floating.height : floating.width;
  if (needed > space[side] && space[OPPOSITE[side]] > space[side]) side = OPPOSITE[side];

  let left: number;
  let top: number;
  if (vertical) {
    top = side === 'bottom' ? anchor.top + anchor.height + offset : anchor.top - offset - floating.height;
    if (align === 'start') left = anchor.left;
    else if (align === 'end') left = anchor.left + anchor.width - floating.width;
    else left = anchor.left + anchor.width / 2 - floating.width / 2;
  } else {
    left = side === 'right' ? anchor.left + anchor.width + offset : anchor.left - offset - floating.width;
    if (align === 'start') top = anchor.top;
    else if (align === 'end') top = anchor.top + anchor.height - floating.height;
    else top = anchor.top + anchor.height / 2 - floating.height / 2;
  }

  left = clamp(left, padding, viewport.width - floating.width - padding);
  top = clamp(top, padding, viewport.height - floating.height - padding);

  return { left: Math.round(left), top: Math.round(top), side, align: parsed.align, available: Math.max(0, space[side]) };
}

/** Reads the layout viewport size. Returns a generous fallback where no window exists. */
export function getViewportSize(): { width: number; height: number } {
  if (typeof window === 'undefined') return { width: 1280, height: 800 };
  const root = document.documentElement;
  return {
    width: root.clientWidth || window.innerWidth,
    height: root.clientHeight || window.innerHeight,
  };
}
