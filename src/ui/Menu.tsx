import { cloneElement, createContext, useContext, useMemo, useRef, useState } from 'react';
import type { HTMLAttributes, KeyboardEvent, MouseEvent, PointerEvent as ReactPointerEvent, ReactElement, ReactNode, Ref } from 'react';
import { cx } from './cx';
import { composeHandlers, focusAndReveal, focusElement, mergeRefs } from './dom';
import { ariaKeyShortcut, formatHotkey, isApplePlatform } from './hooks/hotkeys';
import { useControllableState } from './hooks/useControllableState';
import { useId } from './hooks/useId';
import { Icon } from './Icon';
import type { IconName } from './icons';
import { Popover } from './Popover';
import type { PopoverAnchor, PopoverTriggerProps } from './Popover';
import type { Placement } from './position';
import './Menu.css';

const ITEM_SELECTOR = '[role^="menuitem"]:not([aria-disabled="true"])';
const TYPEAHEAD_RESET_MS = 600;

interface MenuContextValue {
  /** Closes the menu and returns focus to its trigger. */
  close: () => void;
}

const MenuContext = createContext<MenuContextValue | null>(null);

/** Props for {@link Menu}. */
export interface MenuProps {
  /** The button that opens the menu. Cloned like a Popover trigger; ArrowDown/ArrowUp on it also open the menu. */
  trigger?: ReactElement<PopoverTriggerProps>;
  /** Position against an element or a viewport point instead of the trigger (context menus). */
  anchor?: PopoverAnchor;
  /** Accessible name of the menu, e.g. "Chart type". */
  label: string;
  /** Controlled open state. */
  open?: boolean;
  /** Initial open state when uncontrolled. Default false. */
  defaultOpen?: boolean;
  /** Called when the menu wants to open or close. */
  onOpenChange?: (open: boolean) => void;
  /** Default 'bottom-start'. */
  placement?: Placement;
  /** Make the menu at least as wide as its trigger. */
  matchAnchorWidth?: boolean;
  className?: string;
  /** MenuItem, MenuRadioItem, MenuCheckboxItem, MenuGroup and MenuSeparator elements. */
  children: ReactNode;
}

function enabledItems(menu: HTMLElement): HTMLElement[] {
  return Array.from(menu.querySelectorAll<HTMLElement>(ITEM_SELECTOR));
}

function itemText(item: HTMLElement): string {
  const label = item.querySelector('.k-menu__label');
  return (label?.textContent ?? item.textContent ?? '').trim().toLowerCase();
}

/**
 * A dropdown menu following the WAI-ARIA menu-button pattern.
 *
 * Keyboard: ArrowDown/ArrowUp move (wrapping), Home/End jump, typing letters jumps to the matching
 * item (repeat a letter to cycle), Enter/Space activate, Escape or Tab close and return focus to
 * the trigger. Disabled items are skipped. On phones the menu is a bottom sheet.
 */
export function Menu({ trigger, anchor, label, open: openProp, defaultOpen = false, onOpenChange, placement = 'bottom-start', matchAnchorWidth, className, children }: MenuProps) {
  const [open, setOpen] = useControllableState({ value: openProp, defaultValue: defaultOpen, onChange: onOpenChange });
  const menuRef = useRef<HTMLDivElement | null>(null);
  const triggerRef = useRef<HTMLElement | null>(null);
  const focusEdgeRef = useRef<'first' | 'last'>('first');
  const typeaheadRef = useRef({ buffer: '', at: 0 });

  const close = (): void => {
    const target = triggerRef.current;
    if (target) focusElement(target);
    setOpen(false);
  };

  const handleKeyDown = (event: KeyboardEvent<HTMLDivElement>): void => {
    const menu = menuRef.current;
    // Keys pressed in a submenu bubble here through the portal; they are the submenu's own.
    if (!menu || !(event.target instanceof Node) || !menu.contains(event.target)) return;
    const items = enabledItems(menu);
    const current = items.indexOf(document.activeElement as HTMLElement);
    const move = (index: number): void => {
      event.preventDefault();
      if (items.length === 0) return;
      focusAndReveal(items[(index + items.length) % items.length]);
    };

    const activateFocused = (): void => {
      event.preventDefault();
      if (current !== -1) items[current].click();
    };

    switch (event.key) {
      case 'ArrowDown':
        move(current === -1 ? 0 : current + 1);
        return;
      case 'ArrowUp':
        move(current === -1 ? items.length - 1 : current - 1);
        return;
      case 'Home':
      case 'PageUp':
        move(0);
        return;
      case 'End':
      case 'PageDown':
        move(items.length - 1);
        return;
      case 'Enter':
        activateFocused();
        return;
      case 'Tab':
        event.preventDefault();
        close();
        return;
      default:
        break;
    }

    const printable = event.key.length === 1 && !event.ctrlKey && !event.metaKey && !event.altKey;
    if (!printable) return;
    const state = typeaheadRef.current;
    const now = Date.now();
    // Space activates the focused item unless the user is in the middle of typing a label.
    if (event.key === ' ' && (state.buffer === '' || now - state.at > TYPEAHEAD_RESET_MS)) {
      activateFocused();
      return;
    }
    event.preventDefault();
    event.stopPropagation();
    const char = event.key.toLowerCase();
    state.buffer = now - state.at > TYPEAHEAD_RESET_MS ? char : state.buffer + char;
    state.at = now;
    const repeated = state.buffer.split('').every((c) => c === char);
    const query = repeated ? char : state.buffer;
    const start = repeated ? current + 1 : Math.max(current, 0);
    for (let step = 0; step < items.length; step += 1) {
      const candidate = items[(start + step) % items.length];
      if (itemText(candidate).startsWith(query)) {
        focusAndReveal(candidate);
        return;
      }
    }
  };

  const triggerOwnRef = trigger?.props.ref;
  const mergedTriggerRef = useMemo(() => mergeRefs<HTMLElement>(triggerRef, triggerOwnRef), [triggerOwnRef]);

  const triggerNode = trigger
    ? cloneElement(trigger, {
        ref: mergedTriggerRef,
        onClick: composeHandlers(trigger.props.onClick, () => {
          focusEdgeRef.current = 'first';
        }),
        onKeyDown: composeHandlers(trigger.props.onKeyDown, (event: KeyboardEvent<HTMLElement>) => {
          if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return;
          event.preventDefault();
          focusEdgeRef.current = event.key === 'ArrowUp' ? 'last' : 'first';
          setOpen(true);
        }),
      })
    : undefined;

  return (
    <Popover
      trigger={triggerNode}
      anchor={anchor}
      open={open}
      onOpenChange={setOpen}
      placement={placement}
      matchAnchorWidth={matchAnchorWidth}
      role="menu"
      aria-label={label}
      className={cx('k-menu', className)}
      contentRef={menuRef}
      onKeyDown={handleKeyDown}
      initialFocus={(content) => {
        const items = enabledItems(content);
        const edge = focusEdgeRef.current;
        focusEdgeRef.current = 'first';
        typeaheadRef.current = { buffer: '', at: 0 };
        return (edge === 'last' ? items[items.length - 1] : items[0]) ?? null;
      }}
    >
      <MenuContext.Provider value={{ close }}>{children}</MenuContext.Provider>
    </Popover>
  );
}

interface MenuItemBaseProps extends Omit<HTMLAttributes<HTMLDivElement>, 'onSelect' | 'role'> {
  role: 'menuitem' | 'menuitemradio' | 'menuitemcheckbox';
  checked?: boolean;
  icon?: IconName;
  shortcut?: string;
  destructive?: boolean;
  disabled?: boolean;
  inset?: boolean;
  closeOnSelect: boolean;
  onSelect?: () => void;
  ref?: Ref<HTMLDivElement>;
}

function MenuItemBase({ ref, role, checked, icon, shortcut, destructive, disabled, inset, closeOnSelect, onSelect, className, children, onClick, onPointerMove, ...rest }: MenuItemBaseProps) {
  const menu = useContext(MenuContext);
  const checkable = role !== 'menuitem';

  const activate = (): void => {
    if (disabled) return;
    onSelect?.();
    if (closeOnSelect) menu?.close();
  };

  const handleClick = (event: MouseEvent<HTMLDivElement>): void => {
    onClick?.(event);
    if (!event.defaultPrevented) activate();
  };

  const handlePointerMove = (event: ReactPointerEvent<HTMLDivElement>): void => {
    onPointerMove?.(event);
    if (disabled || event.pointerType === 'touch') return;
    if (document.activeElement !== event.currentTarget) focusElement(event.currentTarget);
  };

  const shortcutText = shortcut ? formatHotkey(shortcut).join(isApplePlatform() ? '' : '+') : null;

  return (
    <div
      ref={ref}
      role={role}
      tabIndex={-1}
      aria-checked={checkable ? Boolean(checked) : undefined}
      aria-disabled={disabled || undefined}
      aria-keyshortcuts={shortcut ? ariaKeyShortcut(shortcut) : undefined}
      className={cx('k-menu__item', destructive && 'k-menu__item--destructive', className)}
      onClick={handleClick}
      onPointerMove={handlePointerMove}
      {...rest}
    >
      {checkable ? (
        <span className="k-menu__lead" aria-hidden="true">
          {checked ? <Icon name="check" size={14} /> : null}
        </span>
      ) : icon ? (
        <span className="k-menu__lead" aria-hidden="true">
          <Icon name={icon} size={16} />
        </span>
      ) : inset ? (
        <span className="k-menu__lead" aria-hidden="true" />
      ) : null}
      <span className="k-menu__label">{children}</span>
      {checkable && icon ? <Icon name={icon} size={16} className="k-menu__trail-icon" /> : null}
      {shortcutText ? (
        <span className="k-menu__shortcut" aria-hidden="true">
          {shortcutText}
        </span>
      ) : null}
    </div>
  );
}

/** Props for {@link MenuItem}. */
export interface MenuItemProps extends Omit<HTMLAttributes<HTMLDivElement>, 'onSelect' | 'role'> {
  /** Leading icon. */
  icon?: IconName;
  /** Hotkey combo shown as trailing text (`'mod+s'` -> "⌘S" / "Ctrl+S"). Display only. */
  shortcut?: string;
  /** Style as a destructive action (danger colour). Pair with a clear label such as "Delete". */
  destructive?: boolean;
  /** Disabled items are announced as disabled, cannot be activated and are skipped by arrow keys. */
  disabled?: boolean;
  /** Reserve the leading icon column so the label aligns with items that have an icon or check. */
  inset?: boolean;
  /** Called on click, Enter or Space. */
  onSelect?: () => void;
  /** Close the menu after selecting. Default true. */
  closeOnSelect?: boolean;
}

/** An action in a {@link Menu} (`role="menuitem"`). */
export function MenuItem({ closeOnSelect = true, ...rest }: MenuItemProps) {
  return <MenuItemBase role="menuitem" closeOnSelect={closeOnSelect} {...rest} />;
}

/** Props for {@link MenuRadioItem}. */
export interface MenuRadioItemProps extends MenuItemProps {
  /** Whether this is the selected option of its group. Shown with a check mark. */
  checked: boolean;
}

/** One of several mutually exclusive options (`role="menuitemradio"`). Wrap related items in a MenuGroup. */
export function MenuRadioItem({ closeOnSelect = true, ...rest }: MenuRadioItemProps) {
  return <MenuItemBase role="menuitemradio" closeOnSelect={closeOnSelect} {...rest} />;
}

/** Props for {@link MenuCheckboxItem}. */
export interface MenuCheckboxItemProps extends Omit<MenuItemProps, 'onSelect'> {
  /** Current state. Shown with a check mark. */
  checked: boolean;
  /** Called with the toggled state on click, Enter or Space. */
  onCheckedChange?: (checked: boolean) => void;
}

/** A toggle inside a menu (`role="menuitemcheckbox"`). Keeps the menu open by default. */
export function MenuCheckboxItem({ checked, onCheckedChange, closeOnSelect = false, ...rest }: MenuCheckboxItemProps) {
  return <MenuItemBase role="menuitemcheckbox" checked={checked} closeOnSelect={closeOnSelect} onSelect={() => onCheckedChange?.(!checked)} {...rest} />;
}

/** Props for {@link MenuGroup}. */
export interface MenuGroupProps extends HTMLAttributes<HTMLDivElement> {
  /** Visible group heading, also the group's accessible name. */
  label?: string;
}

/** Groups related menu items under an optional heading (`role="group"`). */
export function MenuGroup({ label, className, children, ...rest }: MenuGroupProps) {
  const id = useId();
  return (
    <div role="group" aria-labelledby={label ? id : undefined} className={cx('k-menu__group', className)} {...rest}>
      {label ? (
        <div id={id} className="k-menu__group-label">
          {label}
        </div>
      ) : null}
      {children}
    </div>
  );
}

/** A hairline between sections of a menu (`role="separator"`). */
export function MenuSeparator({ className, ...rest }: HTMLAttributes<HTMLDivElement>) {
  return <div role="separator" className={cx('k-menu__separator', className)} {...rest} />;
}

/** Props for {@link MenuSubmenu}. */
export interface MenuSubmenuProps {
  /** Text of the item, and the accessible name of the submenu it opens. */
  label: string;
  /** Leading icon. */
  icon?: IconName;
  disabled?: boolean;
  /** MenuItem, MenuRadioItem, MenuCheckboxItem, MenuGroup and MenuSeparator elements. */
  children: ReactNode;
}

/**
 * An item that opens another menu beside it (`aria-haspopup="menu"`): on click, Enter, Space or
 * ArrowRight. ArrowLeft or Escape closes the submenu and returns to the item. Choosing an item of
 * the submenu closes the whole menu, unless that item keeps menus open (a checkbox item does).
 */
export function MenuSubmenu({ label, icon, disabled, children }: MenuSubmenuProps) {
  const parent = useContext(MenuContext);
  const [open, setOpen] = useState(false);
  const itemRef = useRef<HTMLDivElement | null>(null);

  return (
    <>
      <MenuItemBase
        ref={itemRef}
        role="menuitem"
        aria-haspopup="menu"
        aria-expanded={open}
        icon={icon}
        inset={!icon}
        disabled={disabled}
        closeOnSelect={false}
        onSelect={() => setOpen(true)}
        onKeyDown={(event) => {
          if (event.key !== 'ArrowRight' || disabled) return;
          event.preventDefault();
          setOpen(true);
        }}
      >
        {label}
        <Icon name="chevron-right" size={14} className="k-menu__submenu-icon" />
      </MenuItemBase>
      {open ? (
        <Menu
          anchor={itemRef}
          open
          onOpenChange={setOpen}
          label={label}
          placement="right-start"
          className="k-menu--submenu"
        >
          {/* Items close the menu they are in, which is this one unless they are told otherwise. */}
          <MenuContext.Provider value={parent}>
            <div role="presentation" onKeyDown={(event) => {
              if (event.key !== 'ArrowLeft') return;
              event.preventDefault();
              event.stopPropagation();
              setOpen(false);
            }}>{children}</div>
          </MenuContext.Provider>
        </Menu>
      ) : null}
    </>
  );
}
