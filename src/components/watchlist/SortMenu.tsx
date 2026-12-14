import { IconButton, Menu, MenuGroup, MenuRadioItem } from '../../ui';
import type { SortMode } from './sort';
import { SORT_OPTIONS, sortLabel } from './sort';

/** Props for {@link SortMenu}. */
export interface SortMenuProps {
  value: SortMode;
  onChange: (mode: SortMode) => void;
}

/**
 * Chooses how the rows are ordered on screen. A sort is only a view: the saved custom order is
 * kept and comes back with "Custom order".
 */
export function SortMenu({ value, onChange }: SortMenuProps) {
  return (
    <Menu
      label="Sort watchlist"
      placement="bottom-end"
      trigger={<IconButton icon="sliders" label={`Sort: ${sortLabel(value)}`} className="k-wl__sort" data-sorted={value === 'custom' ? undefined : ''} />}
    >
      <MenuGroup label="Sort by">
        {SORT_OPTIONS.map((option) => (
          <MenuRadioItem key={option.value} checked={option.value === value} onSelect={() => onChange(option.value)}>
            {option.label}
          </MenuRadioItem>
        ))}
      </MenuGroup>
    </Menu>
  );
}
