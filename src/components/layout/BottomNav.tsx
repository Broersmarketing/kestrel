import { useUiStore } from '../../store';
import type { MobileView } from '../../store';
import { Icon } from '../../ui';
import type { IconName } from '../../ui';
import './BottomNav.css';

/** The phone destinations, in display order. */
export const MOBILE_DESTINATIONS: readonly { view: MobileView; label: string; icon: IconName }[] = [
  { view: 'chart', label: 'Chart', icon: 'chart' },
  { view: 'watchlist', label: 'Watchlist', icon: 'list' },
  { view: 'details', label: 'Details', icon: 'info' },
  { view: 'trade', label: 'Trade', icon: 'trade' },
];

/**
 * The phone's bottom navigation: four destinations (icon and label) that switch the view shown
 * above it. The current one is marked with `aria-current`.
 */
export function BottomNav() {
  const view = useUiStore((state) => state.mobileView);
  const setView = useUiStore((state) => state.setMobileView);
  return (
    <nav className="k-bottomnav" aria-label="Views">
      <ul className="k-bottomnav__list">
        {MOBILE_DESTINATIONS.map((destination) => {
          const current = destination.view === view;
          return (
            <li key={destination.view} className="k-bottomnav__item">
              <button type="button" className="k-bottomnav__button" aria-current={current ? 'page' : undefined} onClick={() => setView(destination.view)}>
                <Icon name={destination.icon} size={20} />
                <span className="k-bottomnav__label">{destination.label}</span>
              </button>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
