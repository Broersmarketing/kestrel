import { Fragment } from 'react';
import { toolSections } from '../../chart/drawings/types';
import type { DrawingToolGroup } from '../../chart/drawings/types';
import type { FavoriteId } from '../../store';
import { useChartStore, useToolsStore } from '../../store';
import { Icon, IconButton } from '../../ui';
import { activateFavorite, favoriteIcon, favoriteLabel, isFavoriteActive } from './lib/toolCatalog';

/** Props for {@link ToolRows}. */
export interface ToolRowsProps {
  ids: readonly FavoriteId[];
  /** Called after a row's tool is picked (e.g. to close the popover). Rows are not pickable without it. */
  onPick?: (armedDrawingTool: boolean) => void;
}

/**
 * A list of tools, one per row: the tool itself (when `onPick` is given) and a star that adds it
 * to or removes it from the favourites bar.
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
        return (
          <li key={id} className="k-tool-rows__row" data-active={onPick && active ? '' : undefined}>
            {onPick ? (
              <button type="button" className="k-tool-rows__pick" aria-pressed={active} onClick={() => onPick(activateFavorite(id))}>
                <Icon name={favoriteIcon(id)} size={18} />
                <span>{label}</span>
              </button>
            ) : (
              <span className="k-tool-rows__pick" data-static="">
                <Icon name={favoriteIcon(id)} size={18} />
                <span>{label}</span>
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
