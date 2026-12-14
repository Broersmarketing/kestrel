import { useEffect, useRef, useState } from 'react';
import type { KeyboardEvent, PointerEvent as ReactPointerEvent } from 'react';
import { BOTTOM_PANEL_MAX_HEIGHT, BOTTOM_PANEL_MIN_HEIGHT, useChartStore, useUiStore } from '../../store';
import { ErrorBoundary, Icon, IconButton, Tooltip, useId } from '../../ui';
import { useDataSource } from '../common/useDataSource';
import { HOTKEYS } from '../settings/shortcuts';
import { TradingPanel } from '../trading/TradingPanel';
import './TradingDock.css';

/** Props for {@link TradingDock}. */
export interface TradingDockProps {
  /** Whether the panel is expanded. */
  open: boolean;
  /** Called when the user collapses or expands the panel. */
  onOpenChange: (open: boolean) => void;
}

/** Space the chart always keeps above the dock, in CSS px. */
const MIN_CHART_HEIGHT = 180;
const KEY_STEP = 24;
const KEY_STEP_LARGE = 96;

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

/**
 * The paper trading dock under the chart. Expanded, it shows the trading panel below a resize
 * handle (a focusable separator: drag it, or use the arrow keys, Home and End; double-click or
 * Enter collapses). Collapsed, a slim bar remains that expands the panel again. The height is
 * kept in the interface store, so it survives reloads.
 */
export function TradingDock({ open, onOpenChange }: TradingDockProps) {
  const storedHeight = useUiStore((state) => state.bottomPanelHeight);
  const setStoredHeight = useUiStore((state) => state.setBottomPanelHeight);
  // The ticket trades the charted symbol, so the collapsed bar names that symbol's price source.
  const sourceLabel = useDataSource(useChartStore((state) => state.symbol)).label;
  const rootRef = useRef<HTMLElement | null>(null);
  const handleRef = useRef<HTMLDivElement | null>(null);
  const expandRef = useRef<HTMLButtonElement | null>(null);
  const dragRef = useRef<{ pointerId: number; startY: number; startHeight: number } | null>(null);
  const [dragHeight, setDragHeight] = useState<number | null>(null);
  /** Where keyboard focus should land after the next collapse / expand. */
  const focusAfterToggle = useRef<'handle' | 'expand' | null>(null);
  const bodyId = useId();

  // The panel mounts the first time the dock opens and then stays mounted (hidden while
  // collapsed), so an order being drafted is not lost by collapsing the dock.
  const [everOpened, setEverOpened] = useState(open);
  if (open && !everOpened) setEverOpened(true);

  useEffect(() => {
    const target = focusAfterToggle.current;
    focusAfterToggle.current = null;
    if (target === 'expand') expandRef.current?.focus();
    else if (target === 'handle') handleRef.current?.focus();
  }, [open]);

  const height = dragHeight ?? storedHeight;

  /** Largest height that still leaves the chart its minimum, never below the panel minimum. */
  const maxHeight = (): number => {
    const available = rootRef.current?.parentElement?.clientHeight ?? 0;
    if (available <= 0) return BOTTOM_PANEL_MAX_HEIGHT;
    return clamp(available - MIN_CHART_HEIGHT, BOTTOM_PANEL_MIN_HEIGHT, BOTTOM_PANEL_MAX_HEIGHT);
  };

  const collapse = (): void => {
    focusAfterToggle.current = 'expand';
    onOpenChange(false);
  };
  const expand = (): void => {
    focusAfterToggle.current = 'handle';
    onOpenChange(true);
  };

  const onPointerDown = (event: ReactPointerEvent<HTMLDivElement>): void => {
    if (event.button !== 0) return;
    dragRef.current = { pointerId: event.pointerId, startY: event.clientY, startHeight: storedHeight };
    if (typeof event.currentTarget.setPointerCapture === 'function') {
      try {
        event.currentTarget.setPointerCapture(event.pointerId);
      } catch {
        // The pointer is already gone; the drag simply ends on pointerup / cancel.
      }
    }
  };
  const onPointerMove = (event: ReactPointerEvent<HTMLDivElement>): void => {
    const drag = dragRef.current;
    if (!drag || drag.pointerId !== event.pointerId) return;
    const delta = drag.startY - event.clientY;
    if (dragHeight === null && Math.abs(delta) < 2) return;
    setDragHeight(clamp(Math.round(drag.startHeight + delta), BOTTOM_PANEL_MIN_HEIGHT, maxHeight()));
  };
  const endDrag = (event: ReactPointerEvent<HTMLDivElement>): void => {
    const drag = dragRef.current;
    if (!drag || drag.pointerId !== event.pointerId) return;
    dragRef.current = null;
    if (dragHeight !== null) setStoredHeight(dragHeight);
    setDragHeight(null);
  };

  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>): void => {
    if (event.altKey || event.ctrlKey || event.metaKey) return;
    const step = event.shiftKey ? KEY_STEP_LARGE : KEY_STEP;
    let next: number;
    switch (event.key) {
      case 'ArrowUp':
        next = storedHeight + step;
        break;
      case 'ArrowDown':
        next = storedHeight - step;
        break;
      case 'Home':
        next = BOTTOM_PANEL_MIN_HEIGHT;
        break;
      case 'End':
        next = BOTTOM_PANEL_MAX_HEIGHT;
        break;
      case 'Enter':
        event.preventDefault();
        collapse();
        return;
      default:
        return;
    }
    event.preventDefault();
    setStoredHeight(clamp(next, BOTTOM_PANEL_MIN_HEIGHT, maxHeight()));
  };

  return (
    <aside ref={rootRef} className="k-dock" aria-label="Paper trading dock" data-open={open || undefined} data-dragging={dragHeight !== null || undefined}>
      {open ? (
        <Tooltip content="Drag or use the arrow keys to resize. Double-click or Enter collapses." placement="top" delay={700}>
          <div
            ref={handleRef}
            className="k-dock__handle"
            role="separator"
            tabIndex={0}
            aria-orientation="horizontal"
            aria-label="Resize paper trading panel"
            aria-controls={bodyId}
            aria-valuemin={BOTTOM_PANEL_MIN_HEIGHT}
            aria-valuemax={BOTTOM_PANEL_MAX_HEIGHT}
            aria-valuenow={height}
            aria-valuetext={`${height} pixels tall`}
            onPointerDown={onPointerDown}
            onPointerMove={onPointerMove}
            onPointerUp={endDrag}
            onPointerCancel={endDrag}
            onDoubleClick={collapse}
            onKeyDown={onKeyDown}
          >
            <span className="k-dock__grip" aria-hidden="true" />
          </div>
        </Tooltip>
      ) : (
        <div className="k-dock__bar" onClick={expand}>
          <Icon name="trade" size={14} className="k-dock__bar-icon" />
          <span className="k-dock__bar-title">Paper trading</span>
          <span className="k-dock__bar-note">{sourceLabel} prices, pretend money</span>
          <IconButton
            ref={expandRef}
            icon="chevron-up"
            size="sm"
            label="Expand paper trading panel"
            shortcut={HOTKEYS.toggleTrading[0]}
            aria-expanded={false}
            aria-controls={everOpened ? bodyId : undefined}
            className="k-dock__expand"
            onClick={(event) => {
              event.stopPropagation();
              expand();
            }}
          />
        </div>
      )}
      {everOpened ? (
        <div id={bodyId} className="k-dock__body" hidden={!open} style={{ blockSize: height }}>
          <ErrorBoundary size="sm" title="The trading panel stopped working">
            <TradingPanel variant="dock" />
          </ErrorBoundary>
        </div>
      ) : null}
    </aside>
  );
}
