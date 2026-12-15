import { useRef, useState } from 'react';
import { CURSOR_MODES } from '../../chart';
import { DRAWING_TOOL_GROUPS, VIEW_TOOL_TYPES } from '../../chart/drawings/types';
import type { DrawingType } from '../../chart/drawings/types';
import type { CSSProperties, KeyboardEvent } from 'react';
import { useChartStore, useToolsStore } from '../../store';
import { Divider, Icon, IconButton, Popover } from '../../ui';
import { BAR_EDGE, useDraggableBar } from './hooks/useDraggableBar';
import { useRovingToolbar } from './hooks/useRovingToolbar';
import { activateFavorite, cursorFavoriteId, favoriteIcon, favoriteLabel, isFavoriteActive } from './lib/toolCatalog';
import { isViewTool } from './lib/drawingCommands';
import { ToolRows, ToolSections } from './ToolRows';
import { useChartView, useChartViewStore } from './viewStore';
import './FavoritesBar.css';

/** Arrow-key step when moving the bar from the keyboard (Shift = 5x). */
const KEY_STEP = 16;

/**
 * A floating toolbar over the chart with the user's favourite tools and cursor styles, so they
 * are one click away. Drag it by its grip (or focus the grip and use the arrow keys) to move it;
 * the spot is remembered. The star at its end edits which tools it holds.
 */
export function FavoritesBar() {
  const open = useToolsStore((state) => state.favoritesBarOpen);
  const favorites = useToolsStore((state) => state.favorites);
  const saved = useToolsStore((state) => state.favoritesBarPosition);
  const cursorMode = useToolsStore((state) => state.cursorMode);
  const activeTool = useChartStore((state) => state.activeTool);
  const drawingsVisible = useChartStore((state) => state.drawingsVisible);
  // Default spot: bottom-left of the plot, over the oldest bars, clear of the legend (top left)
  // and the zoom controls (bottom centre).
  const timeAxisHeight = useChartView((state) => state.layout?.timeAxisHeight ?? 28);
  const view = useChartViewStore();
  const roving = useRovingToolbar('grip');
  const ref = useRef<HTMLDivElement | null>(null);
  const [editOpen, setEditOpen] = useState(false);
  const { position, dragging, gripProps, moveBy } = useDraggableBar({
    ref,
    saved,
    save: (next) => useToolsStore.getState().setFavoritesBarPosition(next),
    sizeKey: favorites.length,
  });

  if (!open) return null;

  const onGripKey = (event: KeyboardEvent<HTMLButtonElement>): void => {
    const step = event.shiftKey ? KEY_STEP * 5 : KEY_STEP;
    // Up/down move the bar; left/right stay with the toolbar's roving focus.
    if (event.key !== 'ArrowUp' && event.key !== 'ArrowDown') return;
    event.preventDefault();
    event.stopPropagation();
    moveBy(0, event.key === 'ArrowUp' ? -step : step);
  };

  const style: CSSProperties = position
    ? { insetInlineStart: position.x, insetBlockStart: position.y }
    : { insetInlineStart: BAR_EDGE, insetBlockEnd: timeAxisHeight + BAR_EDGE };

  return (
    <div
      ref={ref}
      className="k-favbar"
      role="toolbar"
      aria-label="Favourite tools"
      aria-orientation="horizontal"
      data-dragging={dragging ? '' : undefined}
      style={style}
      {...roving.toolbarProps}
    >
      <button
        type="button"
        {...roving.itemProps('grip')}
        className="k-favbar__grip"
        aria-label="Move favourites toolbar (drag, or Up and Down arrow keys). Double-click to reset its position"
        title="Drag to move"
        {...gripProps}
        onKeyDown={onGripKey}
      >
        <Icon name="grip" size={16} />
      </button>
      {favorites.length === 0 ? <span className="k-favbar__empty">Star tools to add them here</span> : null}
      {favorites.map((id) => {
        // Drawing tools need drawings to be visible; cursor styles, measure and zoom do not.
        const drawingTool = !id.startsWith('cursor.') && !isViewTool(id as DrawingType);
        const unavailable = drawingTool && !drawingsVisible;
        const label = favoriteLabel(id);
        return (
          <IconButton
            key={id}
            {...roving.itemProps(id)}
            icon={favoriteIcon(id)}
            label={unavailable ? `${label} (unavailable while drawings are hidden)` : label}
            pressed={isFavoriteActive(id, activeTool, cursorMode)}
            aria-disabled={unavailable || undefined}
            tooltipPlacement="bottom"
            onClick={(event) => {
              const armed = activateFavorite(id);
              // From the keyboard, go to the chart where Enter places the point.
              if (armed && event.detail === 0) view.getState().chart?.focus();
            }}
          />
        );
      })}
      <Divider className="k-favbar__divider" orientation="vertical" />
      <Popover
        open={editOpen}
        onOpenChange={setEditOpen}
        aria-label="Edit favourite tools"
        placement="bottom-end"
        className="k-tool-popover k-favbar__editor"
        trigger={<IconButton {...roving.itemProps('edit')} icon="star" label="Edit favourites" tooltipPlacement="bottom" />}
      >
        <p className="k-tool-popover__title">Cursor styles</p>
        <ToolRows ids={CURSOR_MODES.map(cursorFavoriteId)} />
        <p className="k-tool-popover__title">Measure and zoom</p>
        <ToolRows ids={VIEW_TOOL_TYPES} />
        {DRAWING_TOOL_GROUPS.map((group) => (
          <ToolSections key={group} group={group} />
        ))}
      </Popover>
      <IconButton
        {...roving.itemProps('close')}
        icon="close"
        label="Hide favourites toolbar"
        size="sm"
        tooltipPlacement="bottom"
        onClick={() => useToolsStore.getState().setFavoritesBarOpen(false)}
      />
    </div>
  );
}
