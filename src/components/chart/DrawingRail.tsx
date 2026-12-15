import { useEffect, useRef, useState } from 'react';
import type { MouseEvent } from 'react';
import { DRAWING_TOOL_GROUPS, DRAWING_TOOL_GROUP_LABELS, DRAWING_TOOL_META } from '../../chart/drawings/types';
import type { DrawingTool, DrawingToolGroup } from '../../chart/drawings/types';
import { CURSOR_MODES } from '../../chart';
import { selectDrawings, useChartStore, useToolsStore } from '../../store';
import { ConfirmDialog, Divider, IconButton, Popover, toast } from '../../ui';
import type { IconButtonProps, Placement } from '../../ui';
import { useRovingToolbar } from './hooks/useRovingToolbar';
import { useScrollEdges } from './hooks/useScrollEdges';
import { REDO_SHORTCUT, TOOL_ICONS, TOOL_SHORTCUTS, UNDO_SHORTCUT, armTool, redoDrawings, toggleDrawingsVisible, undoDrawings } from './lib/drawingCommands';
import { CURSOR_MODE_ICONS, CURSOR_MODE_LABELS, cursorFavoriteId } from './lib/toolCatalog';
import { ObjectsList } from './ObjectsList';
import { ToolRows, ToolSections } from './ToolRows';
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

/** Props for {@link ToolGroupButton}. */
interface ToolGroupButtonProps {
  group: DrawingToolGroup;
  orientation: DrawingRailProps['orientation'];
  itemProps: (id: string) => object;
  onArm: (tool: DrawingTool, event?: MouseEvent<HTMLButtonElement>) => void;
}

/**
 * One tool group of the rail: a button for the group's current tool (the one last used from it)
 * and a chevron that opens every tool of the group under its headings, each with a favourite star.
 */
function ToolGroupButton({ group, orientation, itemProps, onArm }: ToolGroupButtonProps) {
  const activeTool = useChartStore((state) => state.activeTool);
  const drawingsVisible = useChartStore((state) => state.drawingsVisible);
  const remembered = useToolsStore((state) => state.groupTools[group]);
  const [open, setOpen] = useState(false);
  const tool = activeTool !== 'cursor' && DRAWING_TOOL_META[activeTool].group === group ? activeTool : remembered;
  const label = DRAWING_TOOL_META[tool].label;
  const tooltipPlacement: Placement = orientation === 'vertical' ? 'right' : 'bottom';
  return (
    <div className="k-rail__split">
      <RailButton
        {...itemProps(group)}
        icon={TOOL_ICONS[tool]}
        label={drawingsVisible ? label : `${label} (unavailable while drawings are hidden)`}
        shortcut={TOOL_SHORTCUTS[tool]}
        pressed={activeTool === tool}
        unavailable={!drawingsVisible}
        tooltipPlacement={tooltipPlacement}
        onClick={(event) => onArm(tool, event)}
      />
      <Popover
        open={open}
        onOpenChange={setOpen}
        aria-label={DRAWING_TOOL_GROUP_LABELS[group]}
        placement={orientation === 'vertical' ? 'right-start' : 'bottom-start'}
        className="k-tool-popover"
        trigger={
          <IconButton
            {...itemProps(`${group}-menu`)}
            icon={orientation === 'vertical' ? 'chevron-right' : 'chevron-down'}
            label={`More ${DRAWING_TOOL_GROUP_LABELS[group].toLowerCase()}`}
            size="sm"
            className="k-rail__more"
            tooltipPlacement={tooltipPlacement}
          />
        }
      >
        <ToolSections group={group} onPick={() => setOpen(false)} />
      </Popover>
    </div>
  );
}

/**
 * The drawing toolbar: Cursor (with a flyout of cursor styles) and one button per tool group
 * (each with a flyout of all its tools); then measure and zoom in; then the modes (magnet, stay
 * in drawing mode, lock all drawings, hide drawings); then undo, redo, the objects list, the
 * favourites-bar toggle and "remove all".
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
  const cursorMode = useToolsStore((state) => state.cursorMode);
  const favoritesBarOpen = useToolsStore((state) => state.favoritesBarOpen);
  const keepDrawing = useToolsStore((state) => state.keepDrawing);
  const lockAll = useToolsStore((state) => state.lockAllDrawings);
  const [objectsOpen, setObjectsOpen] = useState(false);
  const [cursorMenuOpen, setCursorMenuOpen] = useState(false);
  const [confirmClear, setConfirmClear] = useState(false);
  const roving = useRovingToolbar('cursor');
  const ref = useRef<HTMLDivElement | null>(null);
  // The rail scrolls when it does not fit (a phone's strip, a short window): fade the edge with more.
  const edges = useScrollEdges(ref, orientation === 'vertical' ? 'y' : 'x');
  const tooltipPlacement = orientation === 'vertical' ? 'right' : 'bottom';

  // Each group keeps showing the tool last used from it, however it was armed.
  useEffect(() => {
    if (activeTool !== 'cursor') useToolsStore.getState().rememberGroupTool(activeTool);
  }, [activeTool]);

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
      <div className="k-rail__split">
        <IconButton
          {...roving.itemProps('cursor')}
          icon={CURSOR_MODE_ICONS[cursorMode]}
          label={`Cursor: ${CURSOR_MODE_LABELS[cursorMode]}`}
          shortcut="escape"
          pressed={activeTool === 'cursor'}
          tooltipPlacement={tooltipPlacement}
          onClick={() => arm('cursor')}
        />
        <Popover
          open={cursorMenuOpen}
          onOpenChange={setCursorMenuOpen}
          aria-label="Cursor style"
          placement={orientation === 'vertical' ? 'right-start' : 'bottom-start'}
          className="k-tool-popover"
          trigger={
            <IconButton
              {...roving.itemProps('cursor-menu')}
              icon={orientation === 'vertical' ? 'chevron-right' : 'chevron-down'}
              label="Cursor styles"
              size="sm"
              className="k-rail__more"
              tooltipPlacement={tooltipPlacement}
            />
          }
        >
          <p className="k-tool-popover__title">Cursor style</p>
        <ToolRows ids={CURSOR_MODES.map(cursorFavoriteId)} onPick={() => setCursorMenuOpen(false)} />
        </Popover>
      </div>
      {DRAWING_TOOL_GROUPS.map((group) => (
        <ToolGroupButton key={group} group={group} orientation={orientation} itemProps={roving.itemProps} onArm={arm} />
      ))}
      <Divider className="k-rail__divider" orientation={orientation === 'vertical' ? 'horizontal' : 'vertical'} />
      <IconButton
        {...roving.itemProps('measure')}
        icon={TOOL_ICONS.measure}
        label="Measure: price change, bars and time between two points"
        pressed={activeTool === 'measure'}
        tooltipPlacement={tooltipPlacement}
        onClick={(event) => arm('measure', event)}
      />
      <IconButton
        {...roving.itemProps('zoom-area')}
        icon={TOOL_ICONS.zoomArea}
        label="Zoom in on a range of bars"
        pressed={activeTool === 'zoomArea'}
        tooltipPlacement={tooltipPlacement}
        onClick={(event) => arm('zoomArea', event)}
      />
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
        {...roving.itemProps('keep-drawing')}
        icon="pencil-lock"
        label="Stay in drawing mode: keep the tool after each drawing"
        pressed={keepDrawing}
        tooltipPlacement={tooltipPlacement}
        onClick={() => useToolsStore.getState().toggleKeepDrawing()}
      />
      <IconButton
        {...roving.itemProps('lock-all')}
        icon={lockAll ? 'lock' : 'unlock'}
        label="Lock all drawings"
        pressed={lockAll}
        tooltipPlacement={tooltipPlacement}
        onClick={() => useToolsStore.getState().toggleLockAllDrawings()}
      />
      <IconButton
        {...roving.itemProps('visibility')}
        icon={drawingsVisible ? 'eye' : 'eye-off'}
        label="Hide drawings"
        pressed={!drawingsVisible}
        tooltipPlacement={tooltipPlacement}
        onClick={toggleDrawingsVisible}
      />
      <Divider className="k-rail__divider" orientation={orientation === 'vertical' ? 'horizontal' : 'vertical'} />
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
      <IconButton
        {...roving.itemProps('favorites')}
        icon={favoritesBarOpen ? 'star-filled' : 'star'}
        label="Favourites toolbar"
        pressed={favoritesBarOpen}
        tooltipPlacement={tooltipPlacement}
        onClick={() => useToolsStore.getState().toggleFavoritesBar()}
      />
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
