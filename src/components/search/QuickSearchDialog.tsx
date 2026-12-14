import { useEffect, useMemo, useRef, useState } from 'react';
import type { KeyboardEvent } from 'react';
import { useUiStore } from '../../store';
import { Dialog, EmptyState, Icon, Kbd, TextField, useBreakpoint, useId } from '../../ui';
import { buildCommands, filterCommands } from './commands';
import type { Command } from './commands';
import './QuickSearchDialog.css';

/** Rows a PageUp / PageDown press moves by. */
const PAGE_STEP = 8;

/**
 * Quick search: every action in the app behind one search field. Type to filter, move with the
 * arrow keys (Home / End / PageUp / PageDown too), Enter or a click runs the command and closes
 * the palette. Commands that open a dialog replace this one.
 */
export function QuickSearchDialog() {
  const open = useUiStore((state) => state.quickSearchOpen);
  const closeDialog = useUiStore((state) => state.closeDialog);
  const breakpoint = useBreakpoint();
  const [query, setQuery] = useState('');
  const [active, setActive] = useState(0);
  const listRef = useRef<HTMLUListElement | null>(null);
  const listId = useId();

  // Labels such as "Show volume" depend on the state at the moment the palette opens.
  const commands = useMemo(() => (open ? buildCommands(breakpoint) : []), [open, breakpoint]);
  const results = useMemo(() => filterCommands(commands, query), [commands, query]);

  useEffect(() => {
    if (!open) setQuery('');
  }, [open]);
  useEffect(() => setActive(0), [query, open]);
  useEffect(() => {
    // Focus stays in the field (aria-activedescendant); only the scroll position follows.
    const option = listRef.current?.querySelector<HTMLElement>(`[data-index="${active}"]`);
    if (option && typeof option.scrollIntoView === 'function') option.scrollIntoView({ block: 'nearest' });
  }, [active]);

  const close = (): void => closeDialog('quickSearch');

  const run = (command: Command | undefined): void => {
    if (!command) return;
    close();
    command.run();
  };

  const onKeyDown = (event: KeyboardEvent<HTMLInputElement>): void => {
    const last = results.length - 1;
    let next: number | null = null;
    if (event.key === 'ArrowDown') next = active >= last ? 0 : active + 1;
    else if (event.key === 'ArrowUp') next = active <= 0 ? last : active - 1;
    else if (event.key === 'PageDown') next = Math.min(last, active + PAGE_STEP);
    else if (event.key === 'PageUp') next = Math.max(0, active - PAGE_STEP);
    else if (event.key === 'Home' && event.ctrlKey) next = 0;
    else if (event.key === 'End' && event.ctrlKey) next = last;
    else if (event.key === 'Enter') {
      event.preventDefault();
      run(results[active]);
      return;
    }
    if (next !== null && last >= 0) {
      event.preventDefault();
      setActive(next);
    }
  };

  let lastGroup = '';
  return (
    <Dialog open={open} onClose={close} title="Quick search" className="k-quick-search">
      <TextField
        data-autofocus=""
        label="Search commands"
        hideLabel
        leadingIcon="bolt"
        placeholder="Type a command, for example “interval 4h” or “alert”"
        value={query}
        onValueChange={setQuery}
        onKeyDown={onKeyDown}
        role="combobox"
        aria-expanded={results.length > 0}
        aria-controls={listId}
        aria-autocomplete="list"
        aria-activedescendant={results[active] ? `${listId}-${results[active].id}` : undefined}
        fullWidth
        autoComplete="off"
        spellCheck={false}
      />
      {results.length === 0 ? (
        <EmptyState size="sm" icon="search" title="No matching commands" description="Try fewer or different words." />
      ) : (
        <ul ref={listRef} id={listId} className="k-quick-search__list" role="listbox" aria-label="Commands">
          {results.map((command, index) => {
            const heading = command.group !== lastGroup ? command.group : null;
            lastGroup = command.group;
            return (
              <li
                key={command.id}
                id={`${listId}-${command.id}`}
                role="option"
                aria-selected={index === active}
                data-index={index}
                data-group-start={heading ? '' : undefined}
                className="k-quick-search__option"
                onPointerMove={() => setActive(index)}
                onClick={() => run(command)}
              >
                <Icon name={command.icon ?? 'chevron-right'} size={16} className="k-quick-search__icon" />
                <span className="k-quick-search__label">{command.label}</span>
                {heading ? <span className="k-quick-search__group">{heading}</span> : null}
                {command.shortcut ? <Kbd combo={command.shortcut} className="k-quick-search__kbd" /> : null}
              </li>
            );
          })}
        </ul>
      )}
    </Dialog>
  );
}
