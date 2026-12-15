import { Fragment } from 'react';
import { toolSections } from '../../chart/drawings/types';
import type { DrawingToolGroup } from '../../chart/drawings/types';
import type { FavoriteId } from '../../store';
import { useChartStore, useToolsStore } from '../../store';
import { Icon, IconButton, ariaKeyShortcut, formatHotkey, isApplePlatform } from '../../ui';
import { TOOL_SHORTCUTS } from './lib/drawingCommands';
import { activateFavorite, favoriteIcon, favoriteLabel, isFavoriteActive } from './lib/toolCatalog';

/** Props for {@link ToolRows}. */
export interface ToolRowsProps {
  ids: readonly FavoriteId[];
  /** Called after a row's tool is picked (e.g. to close the popover). Rows are not pickable without it. */
  onPick?: (armedDrawingTool: boolean) => void;
}

/** The keyboard shortcut of a tool ('alt+f'), or undefined when it has none. */
function comboOf(id: FavoriteId): string | undefined {
  return (TOOL_SHORTCUTS as Partial<Record<string, string>>)[id];
}

/**
 * A list of tools, one per row: the tool itself (when `onPick` is given) with its keyboard
 * shortcut, if it has one, and a star that adds it to or removes it from the favourites bar.
 */
export function ToolRows({ ids, onPick }: ToolRowsProps) {
  const activeTool = useChartStore((state) => state.activeTool);
  const cursorMode = useToolsStore((state) => state.cursorMode);
  const favorites = useToolsStore((state) => state.favorites);
  return (
    <ul className="k-tool-rows">
      {ids.map((id) => {
        const label = favoriteLabel(id);
        const active = isFavoriteActive(id, activeTool, cursorMode);
        const favorite = favorites.includes(id);
        const combo = comboOf(id);
        // As a menu shows it: ⌥F on a Mac, Alt+F elsewhere.
        const shortcut = combo ? formatHotkey(combo).join(isApplePlatform() ? '' : '+') : null;
        return (
          <li key={id} className="k-tool-rows__row" data-active={onPick && active ? '' : undefined}>
            {onPick ? (
              <button
                type="button"
                className="k-tool-rows__pick"
                aria-pressed={active}
                aria-keyshortcuts={combo ? ariaKeyShortcut(combo) : undefined}
                onClick={() => onPick(activateFavorite(id))}
              >
                <Icon name={favoriteIcon(id)} size={18} />
                <span className="k-tool-rows__label">{label}</span>
                {shortcut ? (
                  <span className="k-tool-rows__shortcut" aria-hidden="true">
                    {shortcut}
                  </span>
                ) : null}
              </button>
            ) : (
              <span className="k-tool-rows__pick" data-static="">
                <Icon name={favoriteIcon(id)} size={18} />
                <span className="k-tool-rows__label">{label}</span>
                {shortcut ? (
                  <span className="k-tool-rows__shortcut" aria-hidden="true">
                    {shortcut}
                  </span>
                ) : null}
              </span>
            )}
            <IconButton
              icon={favorite ? 'star-filled' : 'star'}
              label={favorite ? `Remove ${label} from favourites` : `Add ${label} to favourites`}
              pressed={favorite}
              size="sm"
              className="k-tool-rows__star"
              tooltipPlacement="right"
              onClick={() => useToolsStore.getState().toggleFavorite(id)}
            />
          </li>
        );
      })}
    </ul>
  );
}

/** Props for {@link ToolSections}. */
export interface ToolSectionsProps {
  group: DrawingToolGroup;
  /** As for {@link ToolRows}. */
  onPick?: (armedDrawingTool: boolean) => void;
}

/** Every tool of a rail group, under the headings of its menu (Lines, Channels, Pitchforks…). */
export function ToolSections({ group, onPick }: ToolSectionsProps) {
  return (
    <>
      {toolSections(group).map((section) => (
        <Fragment key={section.title}>
          <p className="k-tool-popover__title">{section.title}</p>
          <ToolRows ids={section.tools} onPick={onPick} />
        </Fragment>
      ))}
    </>
  );
}
