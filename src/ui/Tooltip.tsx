import { cloneElement, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { FocusEvent, HTMLAttributes, PointerEvent as ReactPointerEvent, ReactElement, ReactNode, Ref } from 'react';
import { composeHandlers, mergeProps, mergeRefs } from './dom';
import { useEvent } from './hooks/useEvent';
import { useId } from './hooks/useId';
import { Kbd } from './Kbd';
import { isKeyboardModality, trackModality } from './modality';
import { Portal } from './Portal';
import { computePosition, getViewportSize } from './position';
import type { Placement } from './position';
import './Tooltip.css';

/** Props the tooltip reads from and injects into its trigger element. */
export interface TooltipTriggerProps {
  ref?: Ref<HTMLElement>;
  onPointerEnter?: (event: ReactPointerEvent<HTMLElement>) => void;
  onPointerLeave?: (event: ReactPointerEvent<HTMLElement>) => void;
  onPointerDown?: (event: ReactPointerEvent<HTMLElement>) => void;
  onFocus?: (event: FocusEvent<HTMLElement>) => void;
  onBlur?: (event: FocusEvent<HTMLElement>) => void;
  'aria-describedby'?: string;
  'aria-expanded'?: boolean | 'true' | 'false';
}

/**
 * Props for {@link Tooltip}. Any other DOM props and the `ref` are passed on to the child (event
 * handlers are chained after the child's own), so a Tooltip-wrapped button still works as the
 * `trigger` of a Popover or Menu.
 */
export interface TooltipProps extends Omit<HTMLAttributes<HTMLElement>, 'content' | 'children'> {
  /** Tooltip text. When empty no tooltip is shown; the child is still rendered. */
  content: ReactNode;
  /** Optional hotkey combo (`'mod+k'`) rendered after the text as key caps. */
  shortcut?: string;
  /** Preferred side. Flips and shifts to stay inside the viewport. Default 'top'. */
  placement?: Placement;
  /** Hover delay in ms before the tooltip appears. Keyboard focus shows it immediately. Default 400. */
  delay?: number;
  /**
   * Never show the tooltip. It is also suppressed automatically while the child reports
   * `aria-expanded="true"`, i.e. while the popover or menu it triggers is open.
   */
  disabled?: boolean;
  /**
   * Link the tooltip to the trigger with `aria-describedby` while it is visible. Default true.
   * Set false when the tooltip only repeats the trigger's accessible name (icon buttons).
   */
  describeChild?: boolean;
  /** A single element that accepts pointer/focus handlers and forwards them to a DOM node. */
  children: ReactElement<TooltipTriggerProps>;
  /** Merged with the child's own ref. */
  ref?: Ref<HTMLElement>;
}

/**
 * Shows a short hint next to its child: after a ~400 ms hover with a mouse or pen, or immediately
 * on keyboard focus. It never appears for touch input, hides on Escape, pointer down, blur and
 * scroll, is positioned inside the viewport, and is not interactive.
 */
export function Tooltip({ content, shortcut, placement = 'top', delay = 400, disabled: disabledProp = false, describeChild = true, children, ref, ...forwarded }: TooltipProps) {
  // The child's own props with anything a wrapper (Popover, Menu) injected into this Tooltip.
  const child = mergeProps(children.props, forwarded);
  const disabled = disabledProp || child['aria-expanded'] === true || child['aria-expanded'] === 'true';
  const id = useId();
  const [open, setOpen] = useState(false);
  const anchorRef = useRef<HTMLElement | null>(null);
  const bubbleRef = useRef<HTMLDivElement | null>(null);
  const timerRef = useRef<number | null>(null);
  const hasContent = content !== null && content !== undefined && content !== false && content !== '';
  const visible = open && !disabled && hasContent;

  const clearTimer = useEvent(() => {
    if (timerRef.current !== null) {
      window.clearTimeout(timerRef.current);
      timerRef.current = null;
    }
  });
  const hide = useEvent(() => {
    clearTimer();
    setOpen(false);
  });

  useEffect(() => {
    trackModality();
    return clearTimer;
  }, [clearTimer]);

  useLayoutEffect(() => {
    if (!visible) return;
    const anchor = anchorRef.current;
    const bubble = bubbleRef.current;
    if (!anchor || !bubble) return;
    const rect = anchor.getBoundingClientRect();
    const result = computePosition({
      anchor: { left: rect.left, top: rect.top, width: rect.width, height: rect.height },
      floating: { width: bubble.offsetWidth, height: bubble.offsetHeight },
      viewport: getViewportSize(),
      placement,
      offset: 6,
      padding: 6,
    });
    bubble.style.left = `${result.left}px`;
    bubble.style.top = `${result.top}px`;
    bubble.dataset.side = result.side;
  }, [visible, placement, content, shortcut]);

  useEffect(() => {
    if (!visible) return;
    const onKeyDown = (event: KeyboardEvent): void => {
      if (event.key === 'Escape') hide();
    };
    const onScroll = (): void => hide();
    document.addEventListener('keydown', onKeyDown, true);
    window.addEventListener('scroll', onScroll, true);
    window.addEventListener('resize', onScroll);
    return () => {
      document.removeEventListener('keydown', onKeyDown, true);
      window.removeEventListener('scroll', onScroll, true);
      window.removeEventListener('resize', onScroll);
    };
  }, [visible, hide]);

  const childRef = children.props.ref;
  const mergedRef = useMemo(() => (ref ? mergeRefs<HTMLElement>(childRef, ref) : childRef), [childRef, ref]);

  if (!hasContent) return cloneElement(children, { ...child, ref: mergedRef });

  const describedBy = visible && describeChild ? [child['aria-describedby'], id].filter(Boolean).join(' ') : child['aria-describedby'];

  const trigger = cloneElement(children, {
    ...child,
    ref: mergedRef,
    'aria-describedby': describedBy,
    onPointerEnter: composeHandlers(child.onPointerEnter, (event) => {
      if (event.pointerType === 'touch' || disabled) return;
      anchorRef.current = event.currentTarget;
      clearTimer();
      timerRef.current = window.setTimeout(() => {
        timerRef.current = null;
        setOpen(true);
      }, Math.max(0, delay));
    }),
    onPointerLeave: composeHandlers(child.onPointerLeave, () => hide()),
    onPointerDown: composeHandlers(child.onPointerDown, () => hide()),
    onFocus: composeHandlers(child.onFocus, (event) => {
      if (disabled || !isKeyboardModality()) return;
      anchorRef.current = event.currentTarget;
      clearTimer();
      setOpen(true);
    }),
    onBlur: composeHandlers(child.onBlur, () => hide()),
  });

  return (
    <>
      {trigger}
      {visible ? (
        <Portal>
          <div ref={bubbleRef} id={id} role="tooltip" className="k-tooltip">
            <span className="k-tooltip__text">{content}</span>
            {shortcut ? <Kbd combo={shortcut} className="k-tooltip__kbd" /> : null}
          </div>
        </Portal>
      ) : null}
    </>
  );
}
