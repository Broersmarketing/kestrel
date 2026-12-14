import { useState } from 'react';
import { MAX_WATCHLIST_SYMBOLS, useWatchlistStore } from '../../store';
import type { Watchlist } from '../../store';
import { Button, ConfirmDialog, Menu, MenuGroup, MenuItem, MenuRadioItem, MenuSeparator, VisuallyHidden, toast, useId } from '../../ui';
import { NameDialog } from './NameDialog';

type OpenDialog = 'create' | 'rename' | 'delete' | null;

/** Props for {@link ListSwitcher}. */
export interface ListSwitcherProps {
  /** The active watchlist. */
  list: Watchlist;
  /** Number of rows the panel shows for it. */
  count: number;
}

function symbolCount(count: number): string {
  return `${count} ${count === 1 ? 'symbol' : 'symbols'}`;
}

/**
 * The watchlist switcher: a menu button showing the active list and its size. The menu switches
 * between lists and manages them (new, rename, duplicate, delete). The last remaining list cannot
 * be deleted; the menu says why.
 */
export function ListSwitcher({ list, count }: ListSwitcherProps) {
  const lists = useWatchlistStore((state) => state.lists);
  const [dialog, setDialog] = useState<OpenDialog>(null);
  const noteId = useId();
  const isLastList = lists.length <= 1;

  const duplicate = (): void => {
    const result = useWatchlistStore.getState().duplicateList(list.id);
    if (!result.ok) {
      toast({ title: 'Could not duplicate the list', description: result.error, tone: 'danger' });
      return;
    }
    const copy = useWatchlistStore.getState().lists.find((entry) => entry.id === result.id);
    toast({ title: `Duplicated as “${copy?.name ?? list.name}”`, tone: 'success' });
  };

  const confirmDelete = (): void => {
    const result = useWatchlistStore.getState().deleteList(list.id);
    setDialog(null);
    if (result.ok) toast({ title: `“${list.name}” deleted` });
    else toast({ title: 'Could not delete the list', description: result.error, tone: 'danger' });
  };

  return (
    <>
      <Menu
        label="Watchlists"
        matchAnchorWidth
        trigger={
          <Button variant="ghost" trailingIcon="chevron-down" className="k-wl__switcher">
            <VisuallyHidden>Watchlist:</VisuallyHidden>{' '}
            <span className="k-wl__switcher-name">{list.name}</span>
            <span className="k-wl__switcher-count num" aria-hidden="true">
              {count}
            </span>
            <VisuallyHidden>, {symbolCount(count)}</VisuallyHidden>
          </Button>
        }
      >
        <MenuGroup label="Watchlists">
          {lists.map((entry) => (
            <MenuRadioItem key={entry.id} checked={entry.id === list.id} onSelect={() => useWatchlistStore.getState().setActiveList(entry.id)}>
              {entry.name}
            </MenuRadioItem>
          ))}
        </MenuGroup>
        <MenuSeparator />
        <MenuItem icon="plus" onSelect={() => setDialog('create')}>
          New list…
        </MenuItem>
        <MenuItem icon="edit" onSelect={() => setDialog('rename')}>
          Rename…
        </MenuItem>
        <MenuItem icon="copy" onSelect={duplicate}>
          Duplicate
        </MenuItem>
        <MenuItem icon="trash" destructive disabled={isLastList} aria-describedby={isLastList ? noteId : undefined} onSelect={() => setDialog('delete')}>
          Delete list…
        </MenuItem>
        {isLastList ? (
          <div id={noteId} role="none" className="k-wl__menu-note">
            This is your only watchlist, so it cannot be deleted.
          </div>
        ) : null}
      </Menu>

      {dialog === 'create' ? (
        <NameDialog
          title="New watchlist"
          description={`An empty list that holds up to ${MAX_WATCHLIST_SYMBOLS} symbols.`}
          submitLabel="Create list"
          onSubmit={(name) => useWatchlistStore.getState().createList(name)}
          onClose={() => setDialog(null)}
        />
      ) : null}
      {dialog === 'rename' ? (
        <NameDialog
          title="Rename watchlist"
          initialName={list.name}
          submitLabel="Rename"
          onSubmit={(name) => useWatchlistStore.getState().renameList(list.id, name)}
          onClose={() => setDialog(null)}
        />
      ) : null}
      <ConfirmDialog
        open={dialog === 'delete'}
        title={`Delete “${list.name}”?`}
        message={`The list and its ${symbolCount(list.symbols.length)} are removed from this browser. This cannot be undone.`}
        confirmLabel="Delete list"
        danger
        onConfirm={confirmDelete}
        onCancel={() => setDialog(null)}
      />
    </>
  );
}
