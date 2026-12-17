/**
 * Reusable symbol search: a combobox text input, asset-class filter chips, and a keyboard-navigable
 * result list (round monogram, ticker, name and kind, exchange and data source). Used by the global symbol
 * search dialog and by the watchlist "add symbol" flow. It renders inline (no dialog / popover of
 * its own) so callers decide the container.
 *
 * The list holds every symbol the app knows (over 12,000, with every US-listed stock and ETF) but
 * shows at most MAX_ROWS at a time: typing narrows it. A query of two characters or more also asks
 * Yahoo Finance for matching shares and funds on exchanges outside the US, listed under their own
 * heading; picking one (or using its row action) keeps it in this browser.
 */
import { memo, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import type { KeyboardEvent, PointerEvent as ReactPointerEvent, ReactNode } from 'react';
import {
  adoptSymbol,
  canSearchWorldwide,
  dataSourcesOfClass,
  getSymbol,
  getUniverseVersion,
  isListingAbroad,
  searchSymbols,
  searchWorldwide,
  subscribeUniverse,
} from '../../data';
import { summariseSources } from './sourceLabels';
import { useStreamStates } from './useDataSource';
import type { AssetClass, SymbolInfo } from '../../types';
import { ASSET_CLASSES, ASSET_CLASS_LABELS } from '../../types';
import { EmptyState, Icon, Kbd, cx, focusAndReveal, useEvent, useId } from '../../ui';
import { splitMatch } from './highlight';
import './SymbolPicker.css';
import { SourceLogo } from './SourceLogo';
import { SymbolAvatar } from './SymbolAvatar';

export interface SymbolPickerProps {
  /** Enter / click / tap on a result. */
  onSelect: (symbol: SymbolInfo) => void;
  /** Optional trailing control per row (e.g. an "Add" / "Added" toggle). Receives the row's symbol. */
  renderAction?: (symbol: SymbolInfo) => ReactNode;
  /** Tickers listed under a "Recent" heading while the query is empty. */
  recent?: readonly string[];
  /** Focus the input on mount. */
  autoFocus?: boolean;
  placeholder?: string;
  /** Accessible name for the input. */
  label?: string;
  /** Max height of the result list in CSS px (it scrolls). Omit to fill the parent. */
  maxListHeight?: number;
  /**
   * Text the input starts with (optional addition to the original contract, used by
   * type-to-search). Later changes are ignored; remount with a `key` to start over.
   */
  initialQuery?: string;
}

type ClassFilter = AssetClass | 'all';

interface Section {
  id: string;
  /** Visible group heading; null renders the options without a group. */
  label: string | null;
  items: SymbolInfo[];
}

/** What the worldwide search has found for a query. */
interface WorldResults {
  query: string;
  state: 'idle' | 'loading' | 'done' | 'error';
  items: readonly SymbolInfo[];
}

const WORLD_IDLE: WorldResults = { query: '', state: 'idle', items: [] };

const FILTERS: readonly ClassFilter[] = ['all', ...ASSET_CLASSES];

/** Singular class names for the small label after each row's name. */
const CLASS_BADGE: Record<AssetClass, string> = {
  stock: 'Stock',
  etf: 'ETF',
  forex: 'Forex',
  crypto: 'Crypto',
  perp: 'Perp',
  index: 'Index',
};

/** The kind label of a row: Binance's spot pairs are told apart from the coins quoted in dollars. */
function kindOf(info: SymbolInfo): string {
  if (info.assetClass === 'crypto' && info.exchange === 'BINANCE') return 'Spot crypto';
  return CLASS_BADGE[info.assetClass];
}

/** Rows a PageUp / PageDown press moves by. */
const PAGE_STEP = 8;
/** Most symbols listed at once: rendering all of them would be slow, and typing narrows the list. */
export const MAX_ROWS = 200;
/** Pause after the last keystroke before Yahoo Finance is asked about exchanges outside the US. */
const WORLD_DELAY_MS = 300;
/** Asset classes that exist on exchanges outside the US. */
const WORLD_FILTERS: ReadonlySet<ClassFilter> = new Set(['all', 'stock', 'etf']);

function filterLabel(filter: ClassFilter): string {
  return filter === 'all' ? 'All' : ASSET_CLASS_LABELS[filter];
}

interface Listing {
  sections: Section[];
  /** Symbols the query matches in the app's own list, before the MAX_ROWS cap. */
  total: number;
}

function buildSections(query: string, filter: ClassFilter, recent: readonly string[], world: WorldResults): Listing {
  const results = searchSymbols(query, { assetClass: filter });
  const total = results.length;
  const trimmed = query.trim();
  if (trimmed !== '') {
    // Listings found abroad join the universe, so the local search finds them too. They are always
    // listed under their own heading, never among the app's own symbols: Yahoo Finance's answer
    // for this query first, in its order, then any others already known that match. While the
    // next answer is on its way, those already known that still match stay where they are.
    const own: SymbolInfo[] = [];
    const known: SymbolInfo[] = [];
    for (const info of results) (isListingAbroad(info.symbol) ? known : own).push(info);
    const answered = world.query === trimmed ? world.items.filter((info) => filter === 'all' || info.assetClass === filter) : [];
    const listed = new Set<string>();
    const abroad: SymbolInfo[] = [];
    for (const info of [...answered, ...known]) {
      if (listed.has(info.symbol) || abroad.length >= MAX_ROWS) continue;
      listed.add(info.symbol);
      abroad.push(info);
    }
    const sections: Section[] = [{ id: 'results', label: null, items: own.slice(0, MAX_ROWS) }];
    if (abroad.length > 0) sections.push({ id: 'world', label: 'Other exchanges · delayed', items: abroad });
    return { sections, total: own.length };
  }

  const seen = new Set<string>();
  const recentItems: SymbolInfo[] = [];
  for (const ticker of recent) {
    const info = getSymbol(ticker);
    if (!info || seen.has(info.symbol)) continue;
    if (filter !== 'all' && info.assetClass !== filter) continue;
    seen.add(info.symbol);
    recentItems.push(info);
  }
  if (recentItems.length === 0) return { sections: [{ id: 'all', label: null, items: results.slice(0, MAX_ROWS) }], total };
  return {
    sections: [
      { id: 'recent', label: 'Recent', items: recentItems },
      {
        id: 'all',
        label: filter === 'all' ? 'All symbols' : ASSET_CLASS_LABELS[filter],
        items: results.filter((info) => !seen.has(info.symbol)).slice(0, MAX_ROWS),
      },
    ],
    total,
  };
}

/**
 * Hook: shares and funds on exchanges outside the US that match `query`, from Yahoo Finance,
 * asked for a moment after the last keystroke. Idle for short queries and for asset classes that
 * only exist in the app's own list (forex, crypto, perpetuals, indices).
 */
function useWorldSearch(query: string, filter: ClassFilter): WorldResults {
  const [results, setResults] = useState<WorldResults>(WORLD_IDLE);
  const enabled = WORLD_FILTERS.has(filter) && canSearchWorldwide(query);
  useEffect(() => {
    if (!enabled) {
      setResults(WORLD_IDLE);
      return;
    }
    setResults({ query, state: 'loading', items: [] });
    const controller = new AbortController();
    const timer = window.setTimeout(() => {
      searchWorldwide(query, controller.signal).then(
        (items) => setResults({ query, state: 'done', items }),
        (error: unknown) => {
          if (!controller.signal.aborted && !(error instanceof Error && error.name === 'AbortError')) setResults({ query, state: 'error', items: [] });
        },
      );
    }, WORLD_DELAY_MS);
    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [query, enabled]);
  return results;
}

function Highlighted({ text, query }: { text: string; query: string }) {
  const [before, match, after] = splitMatch(text, query);
  if (match === '') return <>{text}</>;
  return (
    <>
      {before}
      <mark className="k-symbol-picker__mark">{match}</mark>
      {after}
    </>
  );
}

interface ClassChipsProps {
  value: ClassFilter;
  onChange: (value: ClassFilter) => void;
}

/** Asset-class filter: a radio group with one Tab stop; arrow keys, Home and End move and select. */
function ClassChips({ value, onChange }: ClassChipsProps) {
  const groupRef = useRef<HTMLDivElement | null>(null);

  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>): void => {
    const current = FILTERS.indexOf(value);
    let next: number;
    if (event.key === 'ArrowRight' || event.key === 'ArrowDown') next = (current + 1) % FILTERS.length;
    else if (event.key === 'ArrowLeft' || event.key === 'ArrowUp') next = (current - 1 + FILTERS.length) % FILTERS.length;
    else if (event.key === 'Home') next = 0;
    else if (event.key === 'End') next = FILTERS.length - 1;
    else return;
    event.preventDefault();
    onChange(FILTERS[next]);
    focusAndReveal(groupRef.current?.querySelectorAll<HTMLElement>('[role="radio"]')[next]);
  };

  return (
    <div ref={groupRef} className="k-symbol-picker__chips" role="radiogroup" aria-label="Asset class" onKeyDown={onKeyDown}>
      {FILTERS.map((filter) => {
        const checked = filter === value;
        return (
          <button
            key={filter}
            type="button"
            role="radio"
            aria-checked={checked}
            tabIndex={checked ? 0 : -1}
            className="k-symbol-picker__chip"
            onClick={() => onChange(filter)}
          >
            {filterLabel(filter)}
          </button>
        );
      })}
    </div>
  );
}

interface RowProps {
  info: SymbolInfo;
  index: number;
  id: string;
  active: boolean;
  query: string;
  onChoose: (info: SymbolInfo) => void;
  onHover: (index: number) => void;
  renderAction?: (symbol: SymbolInfo) => ReactNode;
}

const Row = memo(function Row({ info, index, id, active, query, onChoose, onHover, renderAction }: RowProps) {
  const onPointerMove = (event: ReactPointerEvent<HTMLDivElement>): void => {
    // Ignore touch, and the synthetic moves browsers send when the list scrolls under a resting pointer.
    if (event.pointerType === 'touch' || (event.movementX === 0 && event.movementY === 0)) return;
    onHover(index);
  };
  const action = renderAction ? renderAction(info) : null;
  return (
    <div className="k-symbol-picker__row" role="presentation" data-active={active || undefined}>
      <div
        role="option"
        id={id}
        aria-selected={active}
        className="k-symbol-picker__option"
        onClick={() => onChoose(info)}
        onPointerMove={onPointerMove}
        // Keep keyboard focus in the search input while clicking a result.
        onMouseDown={(event) => event.preventDefault()}
      >
        <SymbolAvatar info={info} className="k-symbol-picker__avatar" />
        <span className="k-symbol-picker__main">
          <span className="k-symbol-picker__ticker">
            <Highlighted text={info.symbol} query={query} />
          </span>
          <span className="k-symbol-picker__meta">
            <span className="k-symbol-picker__name">
              <Highlighted text={info.name} query={query} />
            </span>
            <span className="k-symbol-picker__kind">{kindOf(info)}</span>
          </span>
        </span>
        <span className="k-symbol-picker__venue">
          <span className="k-symbol-picker__exchange">{info.exchange}</span>
          <SourceLogo symbol={info.symbol} size={22} className="k-symbol-picker__logo" />
        </span>
      </div>
      {action !== null && action !== undefined && action !== false ? (
        // Using the row's action (e.g. adding it to a watchlist) keeps a symbol found abroad, like choosing it does.
        <div className="k-symbol-picker__action" onClickCapture={() => void adoptSymbol(info.symbol)}>
          {action}
        </div>
      ) : null}
    </div>
  );
});

interface ResultListProps {
  sections: readonly Section[];
  flat: readonly SymbolInfo[];
  activeIndex: number;
  listId: string;
  optionId: (symbol: string) => string;
  query: string;
  maxListHeight?: number;
  /** Changes whenever the result set changes, so the list scrolls back to the top. */
  resetKey: string;
  onChoose: (info: SymbolInfo) => void;
  onHover: (index: number) => void;
  renderAction?: (symbol: SymbolInfo) => ReactNode;
}

/** The listbox, grouped by section. */
function ResultList({ sections, flat, activeIndex, listId, optionId, query, maxListHeight, resetKey, onChoose, onHover, renderAction }: ResultListProps) {
  const listRef = useRef<HTMLDivElement | null>(null);

  // A new query or filter starts at the top of the list.
  useLayoutEffect(() => {
    const list = listRef.current;
    if (list) list.scrollTop = 0;
  }, [resetKey]);

  let offset = 0;
  return (
    <div
      ref={listRef}
      id={listId}
      role="listbox"
      aria-label="Symbols"
      className="k-symbol-picker__list"
      style={maxListHeight !== undefined ? { maxBlockSize: maxListHeight } : undefined}
      hidden={flat.length === 0}
    >
      {sections.map((section) => {
        if (section.items.length === 0) return null;
        const start = offset;
        offset += section.items.length;
        const rows = section.items.map((info, position) => {
          const index = start + position;
          return (
            <Row
              key={info.symbol}
              info={info}
              index={index}
              id={optionId(info.symbol)}
              active={index === activeIndex}
              query={query}
              onChoose={onChoose}
              onHover={onHover}
              renderAction={renderAction}
            />
          );
        });
        if (section.label === null) return rows;
        const headingId = `${listId}-${section.id}`;
        return (
          <div key={section.id} role="group" aria-labelledby={headingId} className="k-symbol-picker__group">
            <div id={headingId} className="k-symbol-picker__group-label">
              {section.label}
            </div>
            {rows}
          </div>
        );
      })}
    </div>
  );
}

/**
 * Symbol search following the WAI-ARIA combobox pattern: focus stays in the text input while the
 * arrow keys, Home / End and PageUp / PageDown move the active result and Enter selects it.
 * Asset-class chips narrow the list, recent tickers are listed while the query is empty, and each
 * row names the symbol's exchange and the source of its prices.
 */
export function SymbolPicker({
  onSelect,
  renderAction,
  recent,
  autoFocus = false,
  placeholder = 'Search ticker or name',
  label = 'Search symbols',
  maxListHeight,
  initialQuery = '',
}: SymbolPickerProps) {
  const baseId = useId();
  const listId = `${baseId}-list`;
  const inputRef = useRef<HTMLInputElement | null>(null);
  const [query, setQuery] = useState(initialQuery);
  const [filter, setFilter] = useState<ClassFilter>('all');
  const [activeIndex, setActiveIndex] = useState(0);
  /** Set by keyboard moves so only those scroll the active row into view (hovering must not). */
  const revealRef = useRef(false);

  const trimmed = query.trim();
  const world = useWorldSearch(trimmed, filter);
  // Symbols found abroad join the universe: list them as soon as they do.
  const universeVersion = useSyncExternalStore(subscribeUniverse, getUniverseVersion, getUniverseVersion);
  // Compared by content: callers often pass a fresh array on every render.
  const recentKey = (recent ?? []).join('|');
  const { sections, total } = useMemo(
    () => buildSections(query, filter, recentKey === '' ? [] : recentKey.split('|'), world),
    // universeVersion: the search reads the universe, which grows as symbols are found abroad.
    [query, filter, recentKey, world, universeVersion],
  );
  const flat = useMemo(() => sections.flatMap((section) => section.items), [sections]);
  const count = flat.length;
  // The sources of the asset class being browsed, whatever the query currently matches.
  const streams = useStreamStates();
  // `streams` is a dependency because the sources' descriptions change with the stream states.
  const sourceLabel = useMemo(
    () => summariseSources(dataSourcesOfClass(filter)).label,
    // streams and universeVersion change the descriptions.
    [filter, streams, universeVersion],
  );
  const active = count === 0 ? -1 : Math.min(activeIndex, count - 1);
  const optionId = useCallback((symbol: string) => `${baseId}-opt-${symbol}`, [baseId]);
  const activeId = active === -1 ? undefined : optionId(flat[active].symbol);

  useEffect(() => {
    if (!autoFocus) return;
    const input = inputRef.current;
    if (!input) return;
    input.focus({ preventScroll: true });
    // Type-to-search seeds the first character: keep typing after it instead of replacing it.
    const end = input.value.length;
    input.setSelectionRange(end, end);
  }, [autoFocus]);

  useEffect(() => {
    if (!revealRef.current || !activeId) return;
    revealRef.current = false;
    const option = document.getElementById(activeId);
    if (option && typeof option.scrollIntoView === 'function') option.scrollIntoView({ block: 'nearest' });
  }, [activeId]);

  const choose = useEvent((info: SymbolInfo) => {
    // A symbol found abroad is kept in this browser once it is used.
    void adoptSymbol(info.symbol);
    onSelect(info);
  });
  const hover = useEvent((index: number) => setActiveIndex(index));

  const changeQuery = (next: string): void => {
    setQuery(next);
    setActiveIndex(0);
  };
  const changeFilter = (next: ClassFilter): void => {
    setFilter(next);
    setActiveIndex(0);
  };

  const moveTo = (index: number): void => {
    if (count === 0) return;
    revealRef.current = true;
    setActiveIndex(Math.max(0, Math.min(count - 1, index)));
  };

  const onKeyDown = (event: KeyboardEvent<HTMLInputElement>): void => {
    if (event.nativeEvent.isComposing || event.altKey || event.ctrlKey || event.metaKey) return;
    switch (event.key) {
      case 'ArrowDown':
        event.preventDefault();
        moveTo(active >= count - 1 ? 0 : active + 1);
        return;
      case 'ArrowUp':
        event.preventDefault();
        moveTo(active <= 0 ? count - 1 : active - 1);
        return;
      case 'PageDown':
        event.preventDefault();
        moveTo(active + PAGE_STEP);
        return;
      case 'PageUp':
        event.preventDefault();
        moveTo(active - PAGE_STEP);
        return;
      case 'Home':
      case 'End':
        // With Shift the keys keep their text-selection meaning.
        if (event.shiftKey || count === 0) return;
        event.preventDefault();
        moveTo(event.key === 'Home' ? 0 : count - 1);
        return;
      case 'Enter':
        if (active === -1) return;
        event.preventDefault();
        choose(flat[active]);
        return;
      default:
        return;
    }
  };

  const abroad = sections.find((section) => section.id === 'world')?.items.length ?? 0;
  const searchingAbroad = world.state === 'loading';
  const local = Math.min(total, MAX_ROWS);
  let status =
    count === 0
      ? 'No matching symbols'
      : total > MAX_ROWS
        ? `Showing ${MAX_ROWS} of ${total.toLocaleString('en-US')} symbols, type to narrow`
        : `${local + abroad} ${local + abroad === 1 ? 'symbol' : 'symbols'}`;
  if (searchingAbroad) status += ' · searching other exchanges…';
  else if (world.state === 'error' && world.query === trimmed) status += ' · other exchanges unavailable';

  return (
    <div className={cx('k-symbol-picker', maxListHeight === undefined && 'k-symbol-picker--fill')} role="search" aria-label={label}>
      <div className="k-symbol-picker__field">
        <Icon name="search" size={16} className="k-symbol-picker__field-icon" />
        <input
          ref={inputRef}
          type="text"
          role="combobox"
          className="k-symbol-picker__input"
          aria-label={label}
          aria-expanded={count > 0}
          aria-controls={listId}
          aria-activedescendant={activeId}
          aria-autocomplete="list"
          aria-haspopup="listbox"
          autoComplete="off"
          autoCapitalize="characters"
          autoCorrect="off"
          spellCheck={false}
          enterKeyHint="search"
          placeholder={placeholder}
          value={query}
          data-autofocus={autoFocus ? '' : undefined}
          onChange={(event) => changeQuery(event.target.value)}
          onKeyDown={onKeyDown}
        />
        {query !== '' ? (
          <button
            type="button"
            className="k-symbol-picker__clear"
            aria-label="Clear search text"
            onClick={() => {
              changeQuery('');
              inputRef.current?.focus();
            }}
          >
            <Icon name="close" size={14} />
          </button>
        ) : null}
      </div>

      <ClassChips value={filter} onChange={changeFilter} />

      <ResultList
        sections={sections}
        flat={flat}
        activeIndex={active}
        listId={listId}
        optionId={optionId}
        query={trimmed}
        maxListHeight={maxListHeight}
        resetKey={`${trimmed}\n${filter}`}
        onChoose={choose}
        onHover={hover}
        renderAction={renderAction}
      />

      {count === 0 ? (
        <div className="k-symbol-picker__empty" style={maxListHeight !== undefined ? { maxBlockSize: maxListHeight } : undefined}>
          <EmptyState
            size="sm"
            icon="search"
            title={trimmed === '' ? `No ${filterLabel(filter).toLowerCase()} to show` : `No symbols match “${trimmed}”`}
            description={
              searchingAbroad
                ? 'Searching exchanges outside the US…'
                : filter === 'all'
                  ? 'Try a ticker such as AAPL or ASML.AS, or part of a name such as “euro”.'
                  : `Only ${filterLabel(filter).toLowerCase()} are being searched. Clear the filter to search every asset class.`
            }
            action={filter === 'all' ? undefined : { label: 'Clear filter', onClick: () => changeFilter('all') }}
            secondaryAction={trimmed === '' ? undefined : { label: 'Clear search', onClick: () => changeQuery('') }}
          />
        </div>
      ) : null}

      <div className="k-symbol-picker__footer">
        <span className="k-symbol-picker__source">
          <Icon name="clock" size={12} />
          {sourceLabel}
        </span>
        <span className="k-symbol-picker__count" role="status" aria-live="polite">
          {status}
        </span>
        <span className="k-symbol-picker__hints" aria-hidden="true">
          <Kbd>↑</Kbd>
          <Kbd>↓</Kbd> move <Kbd>Enter</Kbd> select
        </span>
      </div>
    </div>
  );
}
