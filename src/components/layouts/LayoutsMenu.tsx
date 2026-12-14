import { selectActiveLayout, useLayoutDirty, useLayoutStore } from '../../store';
import { Button, Menu, MenuGroup, MenuItem, MenuRadioItem, MenuSeparator, Tooltip, VisuallyHidden, cx } from '../../ui';
import { openManageLayouts, openSaveLayoutAs, requestLoadLayout, saveLayout, startNewLayout } from './layoutActions';
import './layouts.css';

/** Props for {@link LayoutsMenu}. */
export interface LayoutsMenuProps {
  /** Show only the icon and the edited mark; the layout name stays in the accessible name. */
  compact?: boolean;
  className?: string;
}

/**
 * Saved chart layouts. The trigger names the active layout (or "Unsaved layout") and marks it as
 * edited when the chart differs from what was saved. The menu saves, saves as, starts a new
 * layout, loads a saved one and opens the manage dialog. The dialogs it opens are rendered by
 * `LayoutDialogs`, which must be mounted once in the app.
 */
export function LayoutsMenu({ compact = false, className }: LayoutsMenuProps) {
  const layouts = useLayoutStore((state) => state.layouts);
  const activeId = useLayoutStore((state) => state.activeLayoutId);
  const activeName = useLayoutStore((state) => selectActiveLayout(state)?.name ?? null);
  const dirty = useLayoutDirty();
  const name = activeName ?? 'Unsaved layout';

  const trigger = (
    <Tooltip content="Chart layouts" placement="bottom">
      <Button variant="ghost" leadingIcon="layout" trailingIcon="chevron-down" className={cx('k-layouts-trigger', compact && 'k-layouts-trigger--compact', className)}>
        <VisuallyHidden>Layout: </VisuallyHidden>
        {compact ? <VisuallyHidden>{name}</VisuallyHidden> : <span className="k-layouts-trigger__name">{name}</span>}
        {dirty ? (
          <span className="k-layouts-trigger__dirty">
            <span className="k-layouts-trigger__dot" aria-hidden="true" />
            {compact ? <VisuallyHidden>, edited</VisuallyHidden> : <span className="k-layouts-trigger__edited">edited</span>}
          </span>
        ) : null}
      </Button>
    </Tooltip>
  );

  return (
    <Menu label="Chart layouts" trigger={trigger} placement="bottom-end">
      <MenuItem icon="save" shortcut="mod+s" onSelect={saveLayout}>
        {activeName ? `Save “${activeName}”` : 'Save layout'}
      </MenuItem>
      <MenuItem icon="copy" onSelect={openSaveLayoutAs}>
        Save as…
      </MenuItem>
      <MenuItem icon="plus" disabled={activeId === null} onSelect={startNewLayout}>
        New layout
      </MenuItem>
      <MenuSeparator />
      <MenuGroup label="Saved layouts">
        {layouts.length === 0 ? (
          <MenuItem inset disabled>
            Nothing saved yet
          </MenuItem>
        ) : (
          layouts.map((layout) => (
            <MenuRadioItem key={layout.id} checked={layout.id === activeId} onSelect={() => requestLoadLayout(layout.id)}>
              {layout.name}
            </MenuRadioItem>
          ))
        )}
      </MenuGroup>
      <MenuSeparator />
      <MenuItem icon="sliders" onSelect={openManageLayouts}>
        Manage layouts…
      </MenuItem>
    </Menu>
  );
}
