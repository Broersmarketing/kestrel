import { selectActiveList, selectIsInList, useWatchlistStore } from '../../store';
import type { AssetClass, SymbolInfo } from '../../types';
import { Badge, IconButton, toast } from '../../ui';
import { SourceLogo } from '../common/SourceLogo';
import { SymbolAvatar } from '../common/SymbolAvatar';

/** Singular label per asset class for the header badge. */
export const ASSET_CLASS_NAMES: Record<AssetClass, string> = {
  stock: 'Stock',
  etf: 'ETF',
  forex: 'Forex',
  crypto: 'Crypto',
  perp: 'Perpetual',
  index: 'Index',
};

/** Props for {@link DetailsHeader}. */
export interface DetailsHeaderProps {
  info: SymbolInfo;
  /** Id for the heading, so the panel can be labelled by it. */
  headingId: string;
}

/**
 * Identity of the charted instrument: its round icon (logo or letter), ticker, full name, asset-class and venue badges, and a star
 * that adds it to (or removes it from) the active watchlist.
 */
export function DetailsHeader({ info, headingId }: DetailsHeaderProps) {
  const activeList = useWatchlistStore(selectActiveList);
  const inList = useWatchlistStore(selectIsInList(activeList.id, info.symbol));

  const toggle = (): void => {
    const result = useWatchlistStore.getState().toggleSymbol(activeList.id, info.symbol);
    if (!result.ok) toast({ title: `Could not add ${info.symbol}`, description: result.error, tone: 'danger' });
  };

  return (
    <header className="k-details__header">
      <SymbolAvatar info={info} size={40} className="k-details__avatar" />
      <div className="k-details__identity">
        <div className="k-details__ticker-row">
          <h2 id={headingId} className="k-details__ticker">
            {info.symbol}
          </h2>
          <SourceLogo symbol={info.symbol} size={16} />
        </div>
        <p className="k-details__name">{info.name}</p>
        <div className="k-details__badges">
          <Badge>{ASSET_CLASS_NAMES[info.assetClass]}</Badge>
          <Badge>{info.exchange}</Badge>
        </div>
      </div>
      <IconButton
        icon={inList ? 'star-filled' : 'star'}
        label={inList ? `Remove from ${activeList.name}` : `Add to ${activeList.name}`}
        pressed={inList}
        tooltipPlacement="left"
        className="k-details__star"
        onClick={toggle}
      />
    </header>
  );
}
