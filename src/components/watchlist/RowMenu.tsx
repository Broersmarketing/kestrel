import type { PopoverAnchor } from '../../ui';
import { Menu, MenuGroup, MenuItem, MenuSeparator } from '../../ui';
import { useWatchlistStore } from '../../store';

/** Where a reorder request moves a row. */
export type MoveTarget = 'up' | 'down' | 'top';

/** Props for {@link RowMenu}. */
export interface RowMenuProps {
  /** The list the row belongs to. */
  listId: string;
  symbol: string;
  /** The row's "more" button, or the pointer position for a context menu. */
  anchor: PopoverAnchor;
  /** 0-based position of the row in the displayed order. */
  index: number;
  /** Number of displayed rows. */
  count: number;
  /** False while a sort is active: the saved order can only be edited in custom order. */
  reorderable: boolean;
  onClose: () => void;
  onOpenChart: (symbol: string) => void;
  onMove: (symbol: string, target: MoveTarget) => void;
  onRemove: (symbol: string) => void;
  onAddToList: (listId: string, symbol: string) => void;
}

/**
 * The action menu of one watchlist row: open chart, reorder, copy to another list, remove. One
 * instance is shared by all rows and rendered only while open.
 */
export function RowMenu({ listId, symbol, anchor, index, count, reorderable, onClose, onOpenChart, onMove, onRemove, onAddToList }: RowMenuProps) {
  const lists = useWatchlistStore((state) => state.lists);
  const others = lists.filter((entry) => entry.id !== listId);

  return (
    <Menu
      label={`Actions for ${symbol}`}
      anchor={anchor}
      open
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
      placement="bottom-end"
    >
      <MenuItem icon="chart" onSelect={() => onOpenChart(symbol)}>
        Open chart
      </MenuItem>
      <MenuSeparator />
      <MenuGroup label={reorderable ? 'Reorder' : 'Reorder (custom order only)'}>
        <MenuItem icon="arrow-up" disabled={!reorderable || index <= 0} onSelect={() => onMove(symbol, 'up')}>
          Move up
        </MenuItem>
        <MenuItem icon="arrow-down" disabled={!reorderable || index >= count - 1} onSelect={() => onMove(symbol, 'down')}>
          Move down
        </MenuItem>
        <MenuItem inset disabled={!reorderable || index <= 0} onSelect={() => onMove(symbol, 'top')}>
          Move to top
        </MenuItem>
      </MenuGroup>
      <MenuSeparator />
      <MenuGroup label="Add to another list">
        {others.length === 0 ? (
          <MenuItem inset disabled>
            No other lists yet
          </MenuItem>
        ) : (
          others.map((entry) => {
            const included = entry.symbols.includes(symbol);
            return (
              <MenuItem key={entry.id} icon={included ? 'check' : 'plus'} disabled={included} onSelect={() => onAddToList(entry.id, symbol)}>
                {included ? `${entry.name} (already added)` : entry.name}
              </MenuItem>
            );
          })
        )}
      </MenuGroup>
      <MenuSeparator />
      <MenuItem icon="trash" destructive onSelect={() => onRemove(symbol)}>
        Remove from list
      </MenuItem>
    </Menu>
  );
}
