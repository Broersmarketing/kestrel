import { useEffect } from 'react';
import { useChartStore, useUiStore } from '../../store';
import type { SymbolInfo } from '../../types';
import { Dialog, toast } from '../../ui';
import { SymbolPicker } from '../common/SymbolPicker';
import { useShellStore } from '../common/shellStore';
import './SymbolSearchDialog.css';

/**
 * The global symbol search: a dialog around `SymbolPicker`, open while the interface store's
 * `symbolSearchOpen` flag is set. Choosing a result charts that symbol and closes the dialog.
 * Recently charted symbols are offered while the query is empty.
 */
export function SymbolSearchDialog() {
  const open = useUiStore((state) => state.symbolSearchOpen);
  const closeDialog = useUiStore((state) => state.closeDialog);
  const recent = useChartStore((state) => state.recentSymbols);
  const seed = useShellStore((state) => state.searchSeed);
  const setSearchSeed = useShellStore((state) => state.setSearchSeed);

  // A seed belongs to one opening only; whoever opens the search next starts empty.
  useEffect(() => {
    if (!open) setSearchSeed('');
  }, [open, setSearchSeed]);

  const close = (): void => closeDialog('symbolSearch');

  const onSelect = (info: SymbolInfo): void => {
    const result = useChartStore.getState().setSymbol(info.symbol);
    if (!result.ok) toast({ title: 'Symbol not changed', description: result.error, tone: 'danger' });
    close();
  };

  return (
    <Dialog open={open} onClose={close} title="Search symbols" className="k-search-dialog">
      <SymbolPicker autoFocus recent={recent} initialQuery={seed} onSelect={onSelect} label="Search symbols" placeholder="Ticker or name, for example AAPL or euro" />
    </Dialog>
  );
}
