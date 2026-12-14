import { cloneElement, createContext, useContext, useEffect, useLayoutEffect, useMemo, useRef } from 'react';
import type { KeyboardEvent, MouseEvent, ReactElement, ReactNode, Ref, RefObject } from 'react';
import { cx } from './cx';
import { composeHandlers, focusAndReveal, focusElement, getTabbable, mergeRefs } from './dom';
import { PHONE_QUERY } from './hooks/useBreakpoint';
import { useControllableState } from './hooks/useControllableState';
import { useEvent } from './hooks/useEvent';
import { useId } from './hooks/useId';
import { useMediaQuery } from './hooks/useMediaQuery';
import { lockScroll } from './layers';
import { Portal } from './Portal';
import { computePosition, getViewportSize } from './position';
import type { Placement, Rect } from './position';
import './Popover.css';

/** A viewport point to anchor to instead of an element (context menus). */
export interface AnchorPoint {
  x: number;
  y: number;
}

/** What a popover is positioned against when it has no `trigger`. */
export type PopoverAnchor = RefObject<Element | null> | AnchorPoint;

/** Props the popover reads from and injects into its trigger element. */
export interface PopoverTriggerProps {
  ref?: Ref<HTMLElement>;
  onClick?: (event: MouseEvent<HTMLElement>) => void;
  onKeyDown?: (event: KeyboardEvent<HTMLElement>) => void;
  'aria-expanded'?: boolean | 'true' | 'false';
  'aria-haspopup'?: boolean | 'true' | 'false' | 'dialog' | 'menu' | 'listbox' | 'tree' | 'grid';
  'aria-controls'?: string;
}

/** Passed to function children of {@link Popover}. */
export interface PopoverApi {
  /** Closes the popover and returns focus to its trigger. */
  close: () => void;
}

/** Props for {@link Popover}. */
export interface PopoverProps {
  /**
   * The element that toggles the popover. It is cloned to receive `ref`, `onClick` and the
   * `aria-haspopup` / `aria-expanded` / `aria-controls` attributes, so it must forward them to a
   * DOM node (Button and IconButton do).
   */
  trigger?: ReactElement<PopoverTriggerProps>;
  /** Position against this element or point instead of the trigger (for controlled popovers). */
  anchor?: PopoverAnchor;
  /** Controlled open state. */
  open?: boolean;
  /** Initial open state when uncontrolled. Default false. */
  defaultOpen?: boolean;
  /** Called when the popover wants to open or close. */
  onOpenChange?: (open: boolean) => void;
  /** Preferred placement; flips and shifts to stay in the viewport. Default 'bottom-start'. */
  placement?: Placement;
  /** Gap between anchor and panel in px. Default 6. */
  offset?: number;
  /** ARIA role of the panel. Default 'dialog'. */
  role?: 'dialog' | 'menu' | 'listbox' | 'group';
  /** Accessible name of the panel. Provide this or `aria-labelledby`. */
  'aria-label'?: string;
  'aria-labelledby'?: string;
  /** Id of the panel (generated when omitted). */
  id?: string;
  className?: string;
  /** Make the panel at least as wide as its anchor. */
  matchAnchorWidth?: boolean;
  /**
   * Where focus goes on open: the first tabbable element ('first', default; falls back to the
   * panel), the panel itself ('container'), nowhere ('none'), or the element returned by a function.
   */
  initialFocus?: 'first' | 'container' | 'none' | ((content: HTMLElement) => HTMLElement | null);
  /** Give focus back to the trigger when the popover closes and focus would otherwise be lost. Default true. */
  returnFocus?: boolean;
  /** Render as a bottom sheet with a backdrop on phones (max-width 767px). Default true. */
  sheetOnPhone?: boolean;
  /** Extra key handling on the panel. Runs first; call `preventDefault()` to skip the built-in keys. */
  onKeyDown?: (event: KeyboardEvent<HTMLDivElement>) => void;
  /** Ref to the panel element. */
  contentRef?: Ref<HTMLDivElement>;
  /** Panel content, or a function receiving `{ close }`. */
  children: ReactNode | ((api: PopoverApi) => ReactNode);
}

interface PopoverTree {
  /** Registers a nested popover panel so clicks/focus inside it count as "inside" its ancestors. */
  register: (el: HTMLElement) => () => void;
}

const PopoverTreeContext = createContext<PopoverTree | null>(null);

function isAnchorPoint(anchor: PopoverAnchor): anchor is AnchorPoint {
  return 'x' in anchor && 'y' in anchor;
}

/**
 * An anchored floating panel rendered in a portal.
 *
 * - Placement flips to the opposite side and shifts along the edge to stay inside the viewport, and
 *   follows the anchor on scroll and resize. If it is taller than the available space it scrolls.
 * - Closes on Escape, on a pointer press outside, when focus moves outside, and when Tab leaves
 *   the panel. If focus would be lost on close it returns to the trigger.
 * - On phones it becomes a bottom sheet with a dimmed backdrop.
 * - Nested popovers (a Menu inside a Popover) are treated as part of their parent.
 */
export function Popover({
  trigger,
  anchor,
  open: openProp,
  defaultOpen = false,
  onOpenChange,
  placement = 'bottom-start',
  offset = 6,
  role = 'dialog',
  'aria-label': ariaLabel,
  'aria-labelledby': ariaLabelledBy,
  id: idProp,
  className,
  matchAnchorWidth = false,
  initialFocus = 'first',
  returnFocus = true,
  sheetOnPhone = true,
  onKeyDown,
  contentRef: contentRefProp,
  children,
}: PopoverProps) {
  const [open, setOpen] = useControllableState({ value: openProp, defaultValue: defaultOpen, onChange: onOpenChange });
  const id = useId(idProp);
  const triggerRef = useRef<HTMLElement | null>(null);
  const contentRef = useRef<HTMLDivElement | null>(null);
  const previousFocusRef = useRef<HTMLElement | null>(null);
  const nestedRef = useRef(new Set<HTMLElement>());
  const parentTree = useContext(PopoverTreeContext);
  const isSheet = useMediaQuery(PHONE_QUERY) && sheetOnPhone;

  const tree = useMemo<PopoverTree>(
    () => ({
      register: (el) => {
        nestedRef.current.add(el);
        const up = parentTree?.register(el);
        return () => {
          nestedRef.current.delete(el);
          up?.();
        };
      },
    }),
    [parentTree],
  );

  const close = useEvent(() => {
    if (open) setOpen(false);
  });

  const anchorElement = (): Element | null => {
    if (anchor && !isAnchorPoint(anchor)) return anchor.current;
    return triggerRef.current;
  };

  const anchorRect = (): Rect | null => {
    if (anchor && isAnchorPoint(anchor)) return { left: anchor.x, top: anchor.y, width: 0, height: 0 };
    const el = anchorElement();
    if (!el) return null;
    const rect = el.getBoundingClientRect();
    return { left: rect.left, top: rect.top, width: rect.width, height: rect.height };
  };

  const isInside = useEvent((node: Node): boolean => {
    if (contentRef.current?.contains(node)) return true;
    if (triggerRef.current?.contains(node)) return true;
    const el = anchorElement();
    if (el?.contains(node)) return true;
    for (const nested of nestedRef.current) {
      if (nested.contains(node)) return true;
    }
    return false;
  });

  /** True for nodes inside this panel or a nested panel (unlike `isInside`, the trigger does not count). */
  const isInsideContent = useEvent((node: Node): boolean => {
    if (contentRef.current?.contains(node)) return true;
    for (const nested of nestedRef.current) {
      if (nested.contains(node)) return true;
    }
    return false;
  });

  /** The element that should get focus back when the popover closes. */
  const returnTarget = useEvent((): HTMLElement | null => {
    const anchorEl = anchor && !isAnchorPoint(anchor) ? anchor.current : null;
    const candidates = [triggerRef.current, anchorEl instanceof HTMLElement ? anchorEl : null, previousFocusRef.current];
    return candidates.find((el) => el !== null && el.isConnected) ?? null;
  });

  const focusReturnTarget = (): void => {
    if (returnFocus) focusElement(returnTarget());
  };

  const updatePosition = useEvent(() => {
    const content = contentRef.current;
    if (!content) return;
    if (isSheet) {
      content.style.left = '';
      content.style.top = '';
      content.style.maxHeight = '';
      content.style.minWidth = '';
      delete content.dataset.side;
      return;
    }
    const rect = anchorRect();
    if (!rect) return;
    // Lifting the height limit to measure the natural size resets the panel's scroll offset.
    const scrollTop = content.scrollTop;
    content.style.maxHeight = '';
    if (matchAnchorWidth) content.style.minWidth = `${Math.round(rect.width)}px`;
    const viewport = getViewportSize();
    const input = { anchor: rect, viewport, placement, offset, rtl: getComputedStyle(content).direction === 'rtl' };
    const size = { width: content.offsetWidth, height: content.offsetHeight };
    let result = computePosition({ ...input, floating: size });
    const vertical = result.side === 'top' || result.side === 'bottom';
    const limit = vertical ? result.available : viewport.height - 16;
    if (size.height > limit && limit > 0) {
      content.style.maxHeight = `${Math.floor(limit)}px`;
      result = computePosition({ ...input, floating: { width: size.width, height: Math.floor(limit) } });
    }
    content.style.left = `${result.left}px`;
    content.style.top = `${result.top}px`;
    content.dataset.side = result.side;
    if (scrollTop > 0 && content.scrollTop !== scrollTop) content.scrollTop = scrollTop;
  });

  // Position on open and after every render while open (content may have changed size).
  useLayoutEffect(() => {
    if (open) updatePosition();
  });

  // Focus management and nested registration.
  useLayoutEffect(() => {
    if (!open) return;
    const content = contentRef.current;
    if (!content) return;
    const active = document.activeElement;
    previousFocusRef.current = active instanceof HTMLElement && active !== document.body ? active : null;
    const unregister = parentTree?.register(content);

    let target: HTMLElement | null = null;
    if (typeof initialFocus === 'function') target = initialFocus(content) ?? content;
    else if (initialFocus === 'first') target = getTabbable(content)[0] ?? content;
    else if (initialFocus === 'container') target = content;
    // The panel is already positioned (layout effect above), so an item below the fold of a
    // scrolling panel (e.g. the last menu item after ArrowUp) can be brought into view.
    if (target && target !== content) focusAndReveal(target);
    else focusElement(target);

    return () => {
      unregister?.();
      if (!returnFocus) return;
      const now = document.activeElement;
      const lost = !now || now === document.body || content.contains(now);
      if (lost) focusElement(returnTarget());
    };
    // `initialFocus` and `returnFocus` are deliberately read once per open.
  }, [open, parentTree, returnTarget]);

  // Dismissal and repositioning listeners.
  useEffect(() => {
    if (!open) return;
    const onPointerDown = (event: PointerEvent): void => {
      if (event.target instanceof Node && !isInside(event.target)) close();
    };
    const onFocusIn = (event: FocusEvent): void => {
      if (event.target instanceof Node && event.target !== document.body && !isInside(event.target)) close();
    };
    let frame = 0;
    const onViewportChange = (): void => {
      if (frame) return;
      frame = window.requestAnimationFrame(() => {
        frame = 0;
        updatePosition();
      });
    };
    // Scrolling inside the panel (or a nested one) does not move the anchor.
    const onScroll = (event: Event): void => {
      if (event.target instanceof Node && isInsideContent(event.target)) return;
      onViewportChange();
    };
    document.addEventListener('pointerdown', onPointerDown, true);
    document.addEventListener('focusin', onFocusIn);
    window.addEventListener('resize', onViewportChange);
    window.addEventListener('scroll', onScroll, true);
    const content = contentRef.current;
    const observer = typeof ResizeObserver === 'function' && content ? new ResizeObserver(onViewportChange) : null;
    if (observer && content) observer.observe(content);
    return () => {
      document.removeEventListener('pointerdown', onPointerDown, true);
      document.removeEventListener('focusin', onFocusIn);
      window.removeEventListener('resize', onViewportChange);
      window.removeEventListener('scroll', onScroll, true);
      observer?.disconnect();
      if (frame) window.cancelAnimationFrame(frame);
    };
  }, [open, close, updatePosition, isInside, isInsideContent]);

  // Bottom sheets cover the page, so stop it scrolling behind them.
  useEffect(() => {
    if (!open || !isSheet) return;
    return lockScroll();
  }, [open, isSheet]);

  const handleKeyDown = (event: KeyboardEvent<HTMLDivElement>): void => {
    onKeyDown?.(event);
    if (event.defaultPrevented) return;
    if (event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      focusReturnTarget();
      close();
      return;
    }
    if (event.key === 'Tab') {
      const content = contentRef.current;
      if (!content) return;
      const tabbable = getTabbable(content);
      const active = document.activeElement;
      const first = tabbable[0];
      const last = tabbable[tabbable.length - 1];
      const leaving = tabbable.length === 0 || (event.shiftKey ? active === first || active === content : active === last);
      if (leaving) {
        event.preventDefault();
        focusReturnTarget();
        close();
      }
    }
  };

  const triggerOwnRef = trigger?.props.ref;
  const mergedTriggerRef = useMemo(() => mergeRefs<HTMLElement>(triggerRef, triggerOwnRef), [triggerOwnRef]);
  const mergedContentRef = useMemo(() => mergeRefs<HTMLDivElement>(contentRef, contentRefProp), [contentRefProp]);

  const triggerNode = trigger
    ? cloneElement(trigger, {
        ref: mergedTriggerRef,
        'aria-haspopup': role === 'menu' ? 'menu' : role === 'listbox' ? 'listbox' : 'dialog',
        'aria-expanded': open,
        'aria-controls': open ? id : undefined,
        onClick: composeHandlers(trigger.props.onClick, () => setOpen(!open)),
      })
    : null;

  const api: PopoverApi = {
    close: () => {
      focusReturnTarget();
      close();
    },
  };

  return (
    <>
      {triggerNode}
      {open ? (
        <Portal>
          {isSheet ? <div className="k-popover__backdrop" aria-hidden="true" /> : null}
          <PopoverTreeContext.Provider value={tree}>
            <div
              ref={mergedContentRef}
              id={id}
              role={role}
              aria-label={ariaLabel}
              aria-labelledby={ariaLabelledBy}
              tabIndex={-1}
              className={cx('k-popover', isSheet && 'k-popover--sheet', className)}
              onKeyDown={handleKeyDown}
            >
              {isSheet ? <div className="k-popover__grabber" aria-hidden="true" /> : null}
              {typeof children === 'function' ? children(api) : children}
            </div>
          </PopoverTreeContext.Provider>
        </Portal>
      ) : null}
    </>
  );
}
