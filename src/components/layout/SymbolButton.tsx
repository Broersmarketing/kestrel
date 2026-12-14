import { getSymbol } from '../../data';
import { useChartStore, useUiStore } from '../../store';
import { Icon, Tooltip, VisuallyHidden, ariaKeyShortcut, cx } from '../../ui';
import { openSymbolSearch } from '../search/openSymbolSearch';
import { HOTKEYS } from '../settings/shortcuts';
import { SourceLogo } from '../common/SourceLogo';
import { SymbolAvatar } from '../common/SymbolAvatar';

/** Props for {@link SymbolButton}. */
export interface SymbolButtonProps {
  /** Stretch to the available inline space (phone top bar). */
  fill?: boolean;
  className?: string;
}

/**
 * Shows the charted ticker (and its name where there is room) and opens the symbol search.
 */
export function SymbolButton({ fill = false, className }: SymbolButtonProps) {
  const symbol = useChartStore((state) => state.symbol);
  const searchOpen = useUiStore((state) => state.symbolSearchOpen);
  const info = getSymbol(symbol);
  const name = info?.name;
  return (
    <Tooltip content="Search symbols" shortcut={HOTKEYS.search[0]} placement="bottom">
      <button
        type="button"
        className={cx('k-symbol-btn', fill && 'k-symbol-btn--fill', className)}
        aria-haspopup="dialog"
        aria-expanded={searchOpen}
        aria-keyshortcuts={HOTKEYS.search.map((combo) => ariaKeyShortcut(combo)).join(' ')}
        onClick={() => openSymbolSearch()}
      >
        <Icon name="search" size={14} className="k-symbol-btn__icon" />
        <VisuallyHidden>Symbol: </VisuallyHidden>
        {info ? <SymbolAvatar info={info} size={20} className="k-symbol-btn__avatar" /> : null}
        <span className="k-symbol-btn__ticker">
          {symbol}
          <SourceLogo symbol={symbol} />
        </span>
        {name ? <span className="k-symbol-btn__name">{name}</span> : null}
        <VisuallyHidden>. Search symbols</VisuallyHidden>
      </button>
    </Tooltip>
  );
}
