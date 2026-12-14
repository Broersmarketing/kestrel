import { useCallback, useLayoutEffect, useReducer, useRef, useState } from 'react';
import type { FocusEvent, KeyboardEvent, MouseEvent } from 'react';
import { useChartStore, useWatchlistStore } from '../../store';
import type { Watchlist } from '../../store';
import type { SymbolInfo } from '../../types';
import type { PopoverAnchor } from '../../ui';
import { VisuallyHidden, focusAndReveal, useEvent } from '../../ui';
import { addSymbolToList, chartSymbol, removeSymbolWithUndo } from './actions';
import { RowMenu } from './RowMenu';
import type { MoveTarget } from './RowMenu';
import type { SortMode } from './sort';
import { useSortedSymbols } from './useSortedSymbols';
import { WatchlistRow } from './WatchlistRow';

/** Rows skipped by PageUp / PageDown. */
const PAGE_ROWS = 10;

type FocusPart = 'row' | 'menu';

interface FocusRequest {
  symbol: string;
  part: FocusPart;
}

interface MenuState {
  symbol: string;
  anchor: PopoverAnchor;
  /** The "more" button the menu was opened from (absent for a context menu at the pointer). */
  button: HTMLElement | null;
}

/** Props for {@link WatchlistGrid}. */
export interface WatchlistGridProps {
  list: Watchlist;
  /** The list's symbols that exist in the instrument universe, in saved order. */
  symbols: readonly string[];
  /** Instrument details for every entry of `symbols`. */
  infoBySymbol: ReadonlyMap<string, SymbolInfo>;
  sortMode: SortMode;
  /** Called after a symbol was charted from a row. */
  onSymbolChosen?: (symbol: string) => void;
  /** Speaks a message through the panel's polite live region. */
  announce: (message: string) => void;
  /** Called when the last row was removed, so the panel can move focus somewhere sensible. */
  onEmptied: () => void;
}

function rowOf(target: EventTarget | null): HTMLElement | null {
  return target instanceof Element ? target.closest<HTMLElement>('[data-symbol]') : null;
}

/**
 * The rows of a watchlist as an ARIA grid with one tab stop.
 *
 * Keyboard on a row: ArrowUp / ArrowDown, Home / End and PageUp / PageDown move focus; Enter or
 * Space charts the symbol; Delete or Backspace removes it (with Undo); Alt+ArrowUp / Alt+ArrowDown
 * reorder it in custom order; ArrowRight reaches the row's action menu and ArrowLeft returns.
 * A context-menu request (right click, Shift+F10) opens the same menu. Focus follows a row when
 * it moves, also when a change-based sort re-orders the list.
 */
export function WatchlistGrid({ list, symbols, infoBySymbol, sortMode, onSymbolChosen, announce, onEmptied }: WatchlistGridProps) {
  const chartedSymbol = useChartStore((state) => state.symbol);
  const gridRef = useRef<HTMLDivElement | null>(null);
  const focusRequest = useRef<FocusRequest | null>(null);
  const [, rerender] = useReducer((count: number) => count + 1, 0);
  const [roving, setRoving] = useState<string | null>(null);
  const [menu, setMenu] = useState<MenuState | null>(null);

  const findRow = (symbol: string): HTMLElement | null => {
    const rows = gridRef.current?.querySelectorAll<HTMLElement>('[data-symbol]') ?? [];
    for (const row of Array.from(rows)) {
      if (row.dataset.symbol === symbol) return row;
    }
    return null;
  };

  /** Asks for focus on a row (or its menu button) once the pending change is on screen. */
  const requestFocus = (symbol: string, part: FocusPart): void => {
    focusRequest.current = { symbol, part };
    rerender();
  };

  // Moving a DOM node can drop its focus, so a timed re-sort remembers where focus was.
  const beforeResort = useEvent((): boolean => {
    if (menu !== null) return false;
    const grid = gridRef.current;
    const active = document.activeElement;
    if (grid && active instanceof HTMLElement && grid.contains(active)) {
      const row = rowOf(active);
      if (row?.dataset.symbol) focusRequest.current = { symbol: row.dataset.symbol, part: active === row ? 'row' : 'menu' };
    }
    return true;
  });

  const visible = useSortedSymbols(symbols, sortMode, beforeResort);

  // Runs after every commit: a request is honoured exactly once, right after the change it was made for.
  useLayoutEffect(() => {
    const request = focusRequest.current;
    if (!request) return;
    focusRequest.current = null;
    const row = findRow(request.symbol);
    if (!row) return;
    const target = request.part === 'menu' ? (row.querySelector<HTMLElement>('[data-row-action]') ?? row) : row;
    if (document.activeElement !== target) focusAndReveal(target);
  });

  const tabStop =
    roving !== null && visible.includes(roving) ? roving : visible.includes(chartedSymbol) ? chartedSymbol : (visible[0] ?? null);

  const choose = (symbol: string): void => {
    if (chartSymbol(symbol)) onSymbolChosen?.(symbol);
  };

  const move = (symbol: string, target: MoveTarget, part: FocusPart): void => {
    if (sortMode !== 'custom') {
      announce('Rows can be reordered in custom order. Change the sort to Custom order first.');
      return;
    }
    const index = visible.indexOf(symbol);
    const from = list.symbols.indexOf(symbol);
    if (index === -1 || from === -1) return;
    const next = target === 'top' ? 0 : target === 'up' ? index - 1 : index + 1;
    if (next < 0 || next >= visible.length || next === index) {
      announce(`${symbol} is already at the ${target === 'down' ? 'bottom' : 'top'} of the list`);
      return;
    }
    const to = target === 'top' ? 0 : list.symbols.indexOf(visible[next]);
    requestFocus(symbol, part);
    useWatchlistStore.getState().moveSymbol(list.id, from, to);
    announce(`${symbol} moved to position ${next + 1} of ${visible.length}`);
  };

  const remove = (symbol: string): void => {
    const index = visible.indexOf(symbol);
    const neighbour = visible[index + 1] ?? visible[index - 1] ?? null;
    if (!removeSymbolWithUndo(list.id, symbol)) return;
    if (neighbour) requestFocus(neighbour, 'row');
    else onEmptied();
  };

  const openMenu = (symbol: string, button: HTMLElement): void => {
    setMenu({ symbol, anchor: { current: button }, button });
  };

  const handleMenuButton = useCallback((symbol: string, button: HTMLElement): void => {
    setMenu((current) => (current && current.symbol === symbol && current.button === button ? null : { symbol, anchor: { current: button }, button }));
  }, []);

  const handleKeyDown = (event: KeyboardEvent<HTMLDivElement>): void => {
    if (event.defaultPrevented) return;
    const row = rowOf(event.target);
    const symbol = row?.dataset.symbol;
    if (!row || !symbol) return;

    if (event.target !== row) {
      // Focus is on the row's "more" button.
      if (event.key === 'ArrowLeft') {
        event.preventDefault();
        focusAndReveal(row);
      } else if ((event.key === 'ArrowDown' || event.key === 'ArrowUp') && event.target instanceof HTMLElement) {
        event.preventDefault();
        openMenu(symbol, event.target);
      }
      return;
    }

    if (event.metaKey || event.ctrlKey || event.shiftKey) return;
    const index = visible.indexOf(symbol);
    const focusAt = (position: number): void => {
      const next = visible[Math.min(visible.length - 1, Math.max(0, position))];
      if (next !== undefined) focusAndReveal(findRow(next));
    };

    switch (event.key) {
      case 'ArrowDown':
        if (event.altKey) move(symbol, 'down', 'row');
        else focusAt(index + 1);
        break;
      case 'ArrowUp':
        if (event.altKey) move(symbol, 'up', 'row');
        else focusAt(index - 1);
        break;
      case 'Home':
        focusAt(0);
        break;
      case 'End':
        focusAt(visible.length - 1);
        break;
      case 'PageDown':
        focusAt(index + PAGE_ROWS);
        break;
      case 'PageUp':
        focusAt(index - PAGE_ROWS);
        break;
      case 'ArrowRight':
        focusAndReveal(row.querySelector<HTMLElement>('[data-row-action]'));
        break;
      case 'Enter':
      case ' ':
        choose(symbol);
        break;
      case 'Delete':
      case 'Backspace':
        remove(symbol);
        break;
      default:
        return;
    }
    event.preventDefault();
  };

  const handleClick = (event: MouseEvent<HTMLDivElement>): void => {
    if (event.target instanceof Element && event.target.closest('[data-row-action]')) return;
    const symbol = rowOf(event.target)?.dataset.symbol;
    if (symbol) choose(symbol);
  };

  const handleFocus = (event: FocusEvent<HTMLDivElement>): void => {
    const symbol = rowOf(event.target)?.dataset.symbol;
    if (symbol && symbol !== roving) setRoving(symbol);
  };

  const handleContextMenu = (event: MouseEvent<HTMLDivElement>): void => {
    const row = rowOf(event.target);
    const symbol = row?.dataset.symbol;
    if (!row || !symbol) return;
    event.preventDefault();
    const button = row.querySelector<HTMLElement>('[data-row-action]');
    // A keyboard request (Shift+F10, the Menu key) carries no pointer position.
    const fromKeyboard = event.clientX === 0 && event.clientY === 0;
    if (fromKeyboard && button) {
      openMenu(symbol, button);
      return;
    }
    // A menu at the pointer has no trigger to hand focus back to. If the popover remembered the
    // row instead, React's development-only effect replay (StrictMode) would bounce focus to the
    // row while the menu opens, which the popover reads as "focus left" and closes. So focus is
    // released here and returned to the row by `closeMenu`.
    const active = document.activeElement;
    if (active instanceof HTMLElement && gridRef.current?.contains(active)) active.blur();
    setMenu({ symbol, anchor: { x: event.clientX, y: event.clientY }, button: null });
  };

  // Stable and always current: the popover can report "closed" once more while it unmounts, and
  // that late call must see that the menu is already gone instead of stealing focus again.
  const closeMenu = useEvent((): void => {
    if (!menu) return;
    // A context menu returns focus to its row, unless the chosen action already asked for focus elsewhere.
    if (menu.button === null && focusRequest.current === null) requestFocus(menu.symbol, 'row');
    setMenu(null);
  });

  const menuIndex = menu ? visible.indexOf(menu.symbol) : -1;

  return (
    <>
      <div
        ref={gridRef}
        role="grid"
        className="k-wl__grid"
        aria-label={`${list.name} symbols`}
        aria-rowcount={visible.length + 1}
        onKeyDown={handleKeyDown}
        onClick={handleClick}
        onFocus={handleFocus}
        onContextMenu={handleContextMenu}
      >
        <div role="row" className="k-wl__head" aria-rowindex={1}>
          <div role="columnheader" className="k-wl__head-cell k-wl__head-cell--symbol" aria-sort={sortMode === 'symbol' ? 'ascending' : undefined}>
            Symbol
            {sortMode === 'symbol' ? <span aria-hidden="true"> ▲</span> : null}
          </div>
          <div role="columnheader" className="k-wl__head-cell k-wl__head-cell--last">
            Last
          </div>
          <span className="k-wl__head-sep" aria-hidden="true">
            /
          </span>
          <div
            role="columnheader"
            className="k-wl__head-cell k-wl__head-cell--chg"
            aria-sort={sortMode === 'changeDesc' ? 'descending' : sortMode === 'changeAsc' ? 'ascending' : undefined}
          >
            Chg%
            {sortMode === 'changeDesc' ? <span aria-hidden="true"> ▼</span> : sortMode === 'changeAsc' ? <span aria-hidden="true"> ▲</span> : null}
          </div>
          <div role="columnheader" className="k-wl__head-cell k-wl__head-cell--menu">
            <VisuallyHidden>Actions</VisuallyHidden>
          </div>
        </div>
        {visible.map((symbol, index) => {
          const info = infoBySymbol.get(symbol);
          if (!info) return null;
          return (
            <WatchlistRow
              key={symbol}
              info={info}
              position={index + 1}
              current={symbol === chartedSymbol}
              tabbable={symbol === tabStop}
              menuOpen={menu !== null && menu.symbol === symbol}
              onMenuButton={handleMenuButton}
            />
          );
        })}
      </div>
      {menu && menuIndex !== -1 ? (
        <RowMenu
          listId={list.id}
          symbol={menu.symbol}
          anchor={menu.anchor}
          index={menuIndex}
          count={visible.length}
          reorderable={sortMode === 'custom'}
          onClose={closeMenu}
          onOpenChart={choose}
          onMove={(symbol, target) => move(symbol, target, 'menu')}
          onRemove={remove}
          onAddToList={addSymbolToList}
        />
      ) : null}
    </>
  );
}
