/**
 * Names, icons and actions for everything that can sit in the cursor flyout or the favourites
 * bar: the cursor modes and the drawing tools.
 */
import { DRAWING_TOOL_META } from '../../../chart/drawings/types';
import type { DrawingType } from '../../../chart/drawings/types';
import type { CursorMode } from '../../../chart';
import type { FavoriteId } from '../../../store';
import { useChartStore, useToolsStore } from '../../../store';
import type { IconName } from '../../../ui';
import { TOOL_ICONS, armTool } from './drawingCommands';

/** Menu label of each cursor mode. */
export const CURSOR_MODE_LABELS: Record<CursorMode, string> = {
  cross: 'Cross',
  horizontal: 'Horizontal cursor',
  vertical: 'Vertical cursor',
  dot: 'Dot',
  arrow: 'Arrow',
  eraser: 'Eraser',
};

/** Icon of each cursor mode. */
export const CURSOR_MODE_ICONS: Record<CursorMode, IconName> = {
  cross: 'cursor-cross',
  horizontal: 'cursor-horizontal',
  vertical: 'cursor-vertical',
  dot: 'cursor-dot',
  arrow: 'cursor',
  eraser: 'eraser',
};

/** The cursor mode a favourite id stands for, or null for a drawing tool. */
export function cursorModeOf(id: FavoriteId): CursorMode | null {
  return id.startsWith('cursor.') ? (id.slice('cursor.'.length) as CursorMode) : null;
}

/** Favourite id of a cursor mode. */
export function cursorFavoriteId(mode: CursorMode): FavoriteId {
  return `cursor.${mode}`;
}

export function favoriteLabel(id: FavoriteId): string {
  const mode = cursorModeOf(id);
  return mode ? CURSOR_MODE_LABELS[mode] : DRAWING_TOOL_META[id as DrawingType].label;
}

export function favoriteIcon(id: FavoriteId): IconName {
  const mode = cursorModeOf(id);
  return mode ? CURSOR_MODE_ICONS[mode] : TOOL_ICONS[id as DrawingType];
}

/**
 * Picks a cursor mode or arms a drawing tool. A cursor mode also disarms any drawing tool.
 * Clicking the drawing tool that is already armed returns to the cursor. Returns true when a
 * drawing tool is now armed.
 */
export function activateFavorite(id: FavoriteId): boolean {
  const mode = cursorModeOf(id);
  if (mode) {
    useToolsStore.getState().setCursorMode(mode);
    armTool('cursor');
    return false;
  }
  const active = useChartStore.getState().activeTool;
  if (active === id) {
    armTool('cursor');
    return false;
  }
  return armTool(id as DrawingType);
}

/** Whether a favourite is the one in use: the armed drawing tool, or the cursor mode while no tool is armed. */
export function isFavoriteActive(id: FavoriteId, activeTool: string, cursorMode: CursorMode): boolean {
  const mode = cursorModeOf(id);
  return mode ? activeTool === 'cursor' && cursorMode === mode : activeTool === id;
}
