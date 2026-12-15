import { useEffect, useRef } from 'react';
import { describeDrawing } from '../../chart/drawings';
import { DRAWING_TOOL_META, isDrawingShown } from '../../chart/drawings/types';
import { getSymbol } from '../../data';
import { formatBarTime, formatPrice } from '../../lib/format';
import { selectDrawings, useChartStore } from '../../store';
import { Button, EmptyState, Icon, IconButton } from '../../ui';
import { setDrawingHidden } from './lib/drawingActions';
import { TOOL_ICONS, showDrawings } from './lib/drawingCommands';

/** Props for {@link ObjectsList}. */
export interface ObjectsListProps {
  /** Closes the surrounding popover. */
  onClose?: () => void;
  /** "Draw a trend line" in the empty state: arm the tool. */
  onDraw?: () => void;
}

/**
 * The charted symbol's drawings as a list: each row selects the drawing and offers lock / unlock
 * and delete. This is the keyboard and screen-reader path to manage drawings that are otherwise
 * only reachable with a pointer on the canvas.
 */
export function ObjectsList({ onClose, onDraw }: ObjectsListProps) {
  const symbol = useChartStore((state) => state.symbol);
  const interval = useChartStore((state) => state.interval);
  const drawings = useChartStore(selectDrawings);
  const selectedId = useChartStore((state) => state.selectedDrawingId);
  const visible = useChartStore((state) => state.drawingsVisible);

  const rootRef = useRef<HTMLDivElement | null>(null);
  /** Row index whose Delete button was used; focus moves to the row that takes its place. */
  const refocusRef = useRef<number | null>(null);

  useEffect(() => {
    const index = refocusRef.current;
    const root = rootRef.current;
    if (index === null || !root) return;
    refocusRef.current = null;
    const rows = root.querySelectorAll<HTMLElement>('.k-objects__select');
    const target = rows[Math.min(index, rows.length - 1)] ?? root;
    target.focus({ preventScroll: true });
  }, [drawings]);

  const precision = getSymbol(symbol)?.pricePrecision ?? 2;
  const describe = (drawing: (typeof drawings)[number]): string =>
    describeDrawing(
      drawing,
      (price) => formatPrice(price, precision),
      (time) => formatBarTime(time, interval),
    );

  return (
    <div ref={rootRef} className="k-objects" tabIndex={-1}>
      <header className="k-objects__header">
        <h3 className="k-objects__title">Drawings on {symbol}</h3>
        <span className="k-objects__count num">{drawings.length}</span>
      </header>
      {!visible && drawings.length > 0 ? (
        <p className="k-objects__note">
          <Icon name="eye-off" size={14} />
          <span>Drawings are hidden on the chart.</span>
          <Button size="sm" variant="ghost" onClick={showDrawings}>
            Show
          </Button>
        </p>
      ) : null}
      {drawings.length === 0 ? (
        <EmptyState
          size="sm"
          icon="trendline"
          title="No drawings yet"
          description="Pick a tool from the rail and click on the chart to mark levels, trends and zones."
        >
          {visible ? (
            <Button
              size="sm"
              variant="secondary"
              onClick={() => {
                onClose?.();
                onDraw?.();
              }}
            >
              Draw a trend line
            </Button>
          ) : (
            <Button size="sm" variant="secondary" onClick={showDrawings}>
              Show drawings
            </Button>
          )}
        </EmptyState>
      ) : (
        <ul className="k-objects__list">
          {drawings.map((drawing, index) => {
            const selected = drawing.id === selectedId;
            const locked = drawing.locked === true;
            const hidden = drawing.hidden === true;
            const description = describe(drawing);
            const typeLabel = DRAWING_TOOL_META[drawing.type].label;
            return (
              <li key={drawing.id} className="k-objects__row" data-selected={selected ? '' : undefined} data-hidden={hidden || !isDrawingShown(drawing, interval) ? '' : undefined}>
                <button
                  type="button"
                  className="k-objects__select"
                  aria-pressed={selected}
                  onClick={() => useChartStore.getState().selectDrawing(selected ? null : drawing.id)}
                >
                  <Icon name={TOOL_ICONS[drawing.type]} size={16} />
                  <span className="k-objects__text">{description}</span>
                </button>
                <IconButton
                  size="sm"
                  icon={hidden ? 'eye-off' : 'eye'}
                  label={`Hide ${typeLabel.toLowerCase()}`}
                  pressed={hidden}
                  onClick={() => setDrawingHidden(drawing, !hidden)}
                />
                <IconButton
                  size="sm"
                  icon={locked ? 'lock' : 'unlock'}
                  label={`Lock ${typeLabel.toLowerCase()}`}
                  pressed={locked}
                  onClick={() => useChartStore.getState().updateDrawing(symbol, drawing.id, { locked: !locked })}
                />
                <IconButton
                  size="sm"
                  icon="trash"
                  label={`Delete ${description}`}
                  onClick={() => {
                    refocusRef.current = index;
                    useChartStore.getState().removeDrawing(symbol, drawing.id);
                  }}
                />
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
