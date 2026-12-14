import { useMemo, useRef, useState } from 'react';
import { dataSourcesOf, getSymbol } from '../../data';
import { MAX_WATCHLIST_SYMBOLS, selectActiveList, useWatchlistStore } from '../../store';
import type { SymbolInfo } from '../../types';
import { EmptyState, Icon, ScrollArea, useId } from '../../ui';
import { summariseSources } from '../common/sourceLabels';
import { useStreamLive } from '../common/useDataSource';
import { AddSymbol } from './AddSymbol';
import { useAnnouncer, useIsNarrow } from './hooks';
import { ListSwitcher } from './ListSwitcher';
import { SortMenu } from './SortMenu';
import { useWatchlistViewStore } from './viewStore';
import { WatchlistGrid } from './WatchlistGrid';
import './WatchlistPanel.css';

/** Below this panel width the "Add symbol" button drops its label. */
const COMPACT_WIDTH = 380;

/** Props for {@link WatchlistPanel}. */
export interface WatchlistPanelProps {
  /** Fires after the user picks a symbol to chart, so the shell can return a phone to the chart or close a drawer. */
  onSymbolChosen?: (symbol: string) => void;
}

function lookUp(symbol: string): SymbolInfo | undefined {
  try {
    return getSymbol(symbol);
  } catch {
    return undefined;
  }
}

/**
 * The watchlist side panel: a list switcher (create, rename, duplicate, delete), an add-symbol
 * search, an optional sort, and one row per symbol with a session sparkline, the last
 * price and the day change. Choosing a row charts that symbol. Rows are keyboard operable (see
 * WatchlistGrid). Self-contained: it reads the stores and the quote service, fills its parent and
 * scrolls internally. The footer names the data source(s) of the listed symbols.
 */
export function WatchlistPanel({ onSymbolChosen }: WatchlistPanelProps) {
  const list = useWatchlistStore(selectActiveList);
  const sortMode = useWatchlistViewStore((state) => state.sortMode);
  const setSortMode = useWatchlistViewStore((state) => state.setSortMode);
  const [addOpen, setAddOpen] = useState(false);
  const { message, announce } = useAnnouncer();
  const headingId = useId();
  const rootRef = useRef<HTMLElement | null>(null);
  const addButtonRef = useRef<HTMLButtonElement | null>(null);
  const compact = useIsNarrow(rootRef, COMPACT_WIDTH);

  // Symbols that left the instrument universe are skipped rather than rendered broken.
  const { symbols, infoBySymbol } = useMemo(() => {
    const known: string[] = [];
    const infos = new Map<string, SymbolInfo>();
    for (const symbol of list.symbols) {
      const info = lookUp(symbol);
      if (!info || infos.has(symbol)) continue;
      known.push(symbol);
      infos.set(symbol, info);
    }
    return { symbols: known, infoBySymbol: infos };
  }, [list.symbols]);
  const streamLive = useStreamLive();
  // `streamLive` is a dependency because the sources' descriptions change with the stream state.
  const source = useMemo(() => summariseSources(dataSourcesOf(symbols)), [symbols, streamLive]);

  return (
    <section ref={rootRef} className="k-wl" aria-labelledby={headingId}>
      <header className="k-wl__header">
        <h2 id={headingId} className="k-visually-hidden">
          Watchlist
        </h2>
        <ListSwitcher list={list} count={symbols.length} />
        <SortMenu value={sortMode} onChange={setSortMode} />
        <AddSymbol list={list} open={addOpen} onOpenChange={setAddOpen} compact={compact} buttonRef={addButtonRef} />
      </header>

      {symbols.length === 0 ? (
        <div className="k-wl__empty">
          <EmptyState
            size="sm"
            icon="list"
            title="This list is empty"
            description={`Add symbols to follow their prices here. A list holds up to ${MAX_WATCHLIST_SYMBOLS}.`}
            action={{ label: 'Add symbols', icon: 'plus', onClick: () => setAddOpen(true) }}
          />
        </div>
      ) : (
        <ScrollArea className="k-wl__scroll">
          <WatchlistGrid
            key={list.id}
            list={list}
            symbols={symbols}
            infoBySymbol={infoBySymbol}
            sortMode={sortMode}
            onSymbolChosen={onSymbolChosen}
            announce={announce}
            onEmptied={() => addButtonRef.current?.focus()}
          />
        </ScrollArea>
      )}

      <footer className="k-wl__footer">
        <span className="k-wl__source" title={source.description}>
          <Icon name="clock" size={12} />
          {source.label}
        </span>
        <span className="k-wl__count num">
          {symbols.length} of {MAX_WATCHLIST_SYMBOLS} symbols
        </span>
      </footer>

      <div className="k-visually-hidden" role="status" aria-live="polite">
        {message}
      </div>
    </section>
  );
}
