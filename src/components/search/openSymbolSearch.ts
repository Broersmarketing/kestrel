import { useUiStore } from '../../store';
import { useShellStore } from '../common/shellStore';

/**
 * Opens the global symbol search. `seed` is the text the search field starts with (used when the
 * user simply starts typing a ticker).
 */
export function openSymbolSearch(seed = ''): void {
  useShellStore.getState().setSearchSeed(seed);
  useUiStore.getState().openDialog('symbolSearch');
}
