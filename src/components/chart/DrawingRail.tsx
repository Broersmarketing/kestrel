import { useRef, useState } from 'react';
import type { MouseEvent } from 'react';
import { DRAWING_TOOL_META, DRAWING_TYPES } from '../../chart/drawings/types';
import type { DrawingTool } from '../../chart/drawings/types';
import { selectDrawings, useChartStore } from '../../store';
import { ConfirmDialog, Divider, IconButton, Popover, toast } from '../../ui';
import type { IconButtonProps } from '../../ui';
import { useRovingToolbar } from './hooks/useRovingToolbar';
import { useScrollEdges } from './hooks/useScrollEdges';
import { REDO_SHORTCUT, TOOL_ICONS, TOOL_SHORTCUTS, UNDO_SHORTCUT, armTool, redoDrawings, toggleDrawingsVisible, undoDrawings } from './lib/drawingCommands';
import { ObjectsList } from './ObjectsList';
import { useChartViewStore } from './viewStore';
import './DrawingRail.css';

/** Props for {@link DrawingRail}. */
export interface DrawingRailProps {
  /** 'vertical' beside the chart (desktop, tablet); 'horizontal' is a scrollable strip (phones). */
  orientation: 'vertical' | 'horizontal';
}

/** A rail button that stays focusable while unavailable, so its tooltip can say why. */
function RailButton({ unavailable, onClick, ...props }: IconButtonProps & { unavailable?: boolean }) {
  return (
    <IconButton
      {...props}
      aria-disabled={unavailable || undefined}
      onClick={(event) => {
        if (unavailable) {
          event.preventDefault();
          return;
        }
        onClick?.(event);
      }}
    />
  );
}

/**
 * The drawing toolbar: Cursor and the six drawing tools as toggle buttons, then magnet, show /
 * hide drawings, undo, redo, the objects list and "remove all".
 *
 * It is a single Tab stop with roving focus: the arrow keys move between buttons, Home and End
 * jump to the ends. Arming a tool from the keyboard moves focus to the chart surface, where the
 * arrow keys move the crosshair and Enter places a point.
 */
export function DrawingRail({ orientation }: DrawingRailProps) {
  const view = useChartViewStore();
  const symbol = useChartStore((state) => state.symbol);
  const activeTool = useChartStore((state) => state.activeTool);
  const magnet = useChartStore((state) => state.magnet);
  const drawingsVisible = useChartStore((state) => state.drawingsVisible);
  const canUndo = useChartStore((state) => state.canUndo);
  const canRedo = useChartStore((state) => state.canRedo);
  const drawingCount = useChartStore((state) => selectDrawings(state).length);
  const [objectsOpen, setObjectsOpen] = useState(false);
  const [confirmClear, setConfirmClear] = useState(false);
  const roving = useRovingToolbar('cursor');
  const ref = useRef<HTMLDivElement | null>(null);
  // The rail scrolls when it does not fit (a phone's strip, a short window): fade the edge with more.
  const edges = useScrollEdges(ref, orientation === 'vertical' ? 'y' : 'x');
  const tooltipPlacement = orientation === 'vertical' ? 'right' : 'bottom';

  /** `event.detail` is 0 for a click produced by Enter or Space. */
  const arm = (tool: DrawingTool, event?: MouseEvent<HTMLButtonElement>): void => {
    const next = tool !== 'cursor' && activeTool === tool ? 'cursor' : tool;
    if (!armTool(next)) return;
    if (next !== 'cursor' && event?.detail === 0) view.getState().chart?.focus();
  };

  const clearAll = (): void => {
    const count = drawingCount;
    useChartStore.getState().clearDrawings(symbol);
    setConfirmClear(false);
    toast({
      id: 'chart-drawings-cleared',
      title: `Removed ${count} ${count === 1 ? 'drawing' : 'drawings'} from ${symbol}`,
      action: { label: 'Undo', onClick: undoDrawings },
    });
  };

  return (
    <div
      ref={ref}
      className="k-rail"
      role="toolbar"
      aria-label="Drawing tools"
      aria-orientation={orientation}
      data-orientation={orientation}
      data-more-start={edges.start ? '' : undefined}
      data-more-end={edges.end ? '' : undefined}
      {...roving.toolbarProps}
    >
      <IconButton
        {...roving.itemProps('cursor')}
        icon="cursor"
        label="Cursor"
        shortcut="escape"
        pressed={activeTool === 'cursor'}
        tooltipPlacement={tooltipPlacement}
        onClick={() => arm('cursor')}
      />
      {DRAWING_TYPES.map((type) => (
        <RailButton
          key={type}
          {...roving.itemProps(type)}
          icon={TOOL_ICONS[type]}
          label={drawingsVisible ? DRAWING_TOOL_META[type].label : `${DRAWING_TOOL_META[type].label} (unavailable while drawings are hidden)`}
          shortcut={TOOL_SHORTCUTS[type]}
          pressed={activeTool === type}
          unavailable={!drawingsVisible}
          tooltipPlacement={tooltipPlacement}
          onClick={(event) => arm(type, event)}
        />
      ))}
      <Divider className="k-rail__divider" orientation={orientation === 'vertical' ? 'horizontal' : 'vertical'} />
      <IconButton
        {...roving.itemProps('magnet')}
        icon="magnet"
        label="Magnet: snap points to bar prices"
        pressed={magnet}
        tooltipPlacement={tooltipPlacement}
        onClick={() => useChartStore.getState().toggleMagnet()}
      />
      <IconButton
        {...roving.itemProps('visibility')}
        icon={drawingsVisible ? 'eye' : 'eye-off'}
        label="Hide drawings"
        pressed={!drawingsVisible}
        tooltipPlacement={tooltipPlacement}
        onClick={toggleDrawingsVisible}
      />
      <RailButton
        {...roving.itemProps('undo')}
        icon="undo"
        label="Undo drawing change"
        shortcut={UNDO_SHORTCUT}
        unavailable={!canUndo}
        tooltipPlacement={tooltipPlacement}
        onClick={undoDrawings}
      />
      <RailButton
        {...roving.itemProps('redo')}
        icon="redo"
        label="Redo drawing change"
        shortcut={REDO_SHORTCUT}
        unavailable={!canRedo}
        tooltipPlacement={tooltipPlacement}
        onClick={redoDrawings}
      />
      <Popover
        open={objectsOpen}
        onOpenChange={setObjectsOpen}
        aria-label={`Drawings on ${symbol}`}
        placement={orientation === 'vertical' ? 'right-end' : 'bottom-end'}
        className="k-objects-popover"
        trigger={<IconButton {...roving.itemProps('objects')} icon="list" label="Drawings list" tooltipPlacement={tooltipPlacement} />}
      >
        <ObjectsList
          onClose={() => setObjectsOpen(false)}
          onDraw={() => {
            if (armTool('trendline')) view.getState().chart?.focus();
          }}
        />
      </Popover>
      <RailButton
        {...roving.itemProps('clear')}
        icon="trash"
        label={`Remove all drawings on ${symbol}`}
        unavailable={drawingCount === 0}
        tooltipPlacement={tooltipPlacement}
        onClick={() => setConfirmClear(true)}
      />
      <ConfirmDialog
        open={confirmClear}
        danger
        title={`Remove all drawings on ${symbol}?`}
        message={`This removes ${drawingCount} ${drawingCount === 1 ? 'drawing' : 'drawings'} from ${symbol}. Drawings on other symbols are kept. You can undo this afterwards.`}
        confirmLabel="Remove all"
        onConfirm={clearAll}
        onCancel={() => setConfirmClear(false)}
      />
    </div>
  );
}
