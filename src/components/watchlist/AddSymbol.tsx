import { useState } from 'react';
import type { KeyboardEvent, MouseEvent, Ref } from 'react';
import { MAX_WATCHLIST_SYMBOLS, selectIsInList, useChartStore, useWatchlistStore } from '../../store';
import type { Watchlist } from '../../store';
import type { SymbolInfo } from '../../types';
import { Button, IconButton, Popover, cx, useId } from '../../ui';
import { SymbolPicker } from '../common/SymbolPicker';

interface AddToggleProps {
  listId: string;
  listName: string;
  symbol: string;
  onToggle: (symbol: string) => void;
}

/** The per-result "Add" / "Added" toggle. It subscribes to membership, so it flips the moment the list changes. */
function AddToggle({ listId, listName, symbol, onToggle }: AddToggleProps) {
  const added = useWatchlistStore(selectIsInList(listId, symbol));
  // The picker also selects a row on click or Enter; the toggle must not trigger that as well.
  const handleClick = (event: MouseEvent<HTMLButtonElement>): void => {
    event.stopPropagation();
    onToggle(symbol);
  };
  const handleKeyDown = (event: KeyboardEvent<HTMLButtonElement>): void => {
    if (event.key === 'Enter' || event.key === ' ') event.stopPropagation();
  };
  return (
    <Button
      size="sm"
      variant={added ? 'ghost' : 'secondary'}
      leadingIcon={added ? 'check' : 'plus'}
      className="k-wl-add__toggle"
      aria-pressed={added}
      aria-label={`Add ${symbol} to ${listName}`}
      onClick={handleClick}
      onKeyDown={handleKeyDown}
    >
      {added ? 'Added' : 'Add'}
    </Button>
  );
}

interface AddStatus {
  text: string;
  tone: 'neutral' | 'danger';
}

/** Props for {@link AddSymbol}. */
export interface AddSymbolProps {
  /** The list symbols are added to. */
  list: Watchlist;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Show an icon-only button (narrow panels). The accessible name and tooltip stay. */
  compact?: boolean;
  /** Ref to the button, so the panel can send focus to it. */
  buttonRef?: Ref<HTMLButtonElement>;
}

/**
 * The "Add symbol" button and its search popover (a bottom sheet on phones). Every result has an
 * Add / Added toggle, and choosing a result adds it too. The popover stays open so several symbols
 * can be added in a row; each change is confirmed in a line of text that is also announced politely.
 */
export function AddSymbol({ list, open, onOpenChange, compact = false, buttonRef }: AddSymbolProps) {
  const titleId = useId();
  const recent = useChartStore((state) => state.recentSymbols);
  const [status, setStatus] = useState<AddStatus | null>(null);
  const full = list.symbols.length >= MAX_WATCHLIST_SYMBOLS;

  const handleOpenChange = (next: boolean): void => {
    if (next) setStatus(null);
    onOpenChange(next);
  };

  const add = (info: SymbolInfo): void => {
    const store = useWatchlistStore.getState();
    if (store.lists.find((entry) => entry.id === list.id)?.symbols.includes(info.symbol)) {
      setStatus({ text: `${info.symbol} is already in ${list.name}`, tone: 'neutral' });
      return;
    }
    const result = store.addSymbol(list.id, info.symbol);
    setStatus(result.ok ? { text: `${info.symbol} added to ${list.name}`, tone: 'neutral' } : { text: result.error, tone: 'danger' });
  };

  const toggle = (symbol: string): void => {
    const result = useWatchlistStore.getState().toggleSymbol(list.id, symbol);
    if (!result.ok) setStatus({ text: result.error, tone: 'danger' });
    else setStatus({ text: result.added ? `${symbol} added to ${list.name}` : `${symbol} removed from ${list.name}`, tone: 'neutral' });
  };

  const trigger = compact ? (
    <IconButton ref={buttonRef} icon="plus" label="Add symbol" variant="secondary" />
  ) : (
    <Button ref={buttonRef} leadingIcon="plus">
      Add symbol
    </Button>
  );

  return (
    <Popover trigger={trigger} open={open} onOpenChange={handleOpenChange} placement="bottom-end" aria-labelledby={titleId} className="k-wl-add" initialFocus="first">
      {({ close }) => (
        <>
          <div className="k-wl-add__header">
            <h3 id={titleId} className="k-wl-add__title">
              Add to {list.name}
            </h3>
            <span className="k-wl-add__count num">
              {list.symbols.length} of {MAX_WATCHLIST_SYMBOLS}
            </span>
            <Button size="sm" variant="ghost" onClick={close}>
              Done
            </Button>
          </div>
          {full ? (
            <p className="k-wl-add__full">
              This list is full ({MAX_WATCHLIST_SYMBOLS} symbols). Remove one to add another.
            </p>
          ) : null}
          <div className="k-wl-add__picker">
            <SymbolPicker
              autoFocus
              recent={recent}
              label={`Search symbols to add to ${list.name}`}
              placeholder="Search symbols"
              maxListHeight={320}
              onSelect={add}
              renderAction={(info) => <AddToggle listId={list.id} listName={list.name} symbol={info.symbol} onToggle={toggle} />}
            />
          </div>
          <p className={cx('k-wl-add__status', status?.tone === 'danger' && 'k-wl-add__status--danger')} role="status" aria-live="polite">
            {status?.text ?? ''}
          </p>
        </>
      )}
    </Popover>
  );
}
