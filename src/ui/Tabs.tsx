import { createContext, useContext, useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { ButtonHTMLAttributes, HTMLAttributes, KeyboardEvent, Ref } from 'react';
import { cx } from './cx';
import { focusAndReveal, idSafe, mergeRefs } from './dom';
import { useControllableState } from './hooks/useControllableState';
import { useId } from './hooks/useId';
import { Icon } from './Icon';
import type { IconName } from './icons';
import './Tabs.css';

interface TabsContextValue {
  value: string;
  select: (value: string) => void;
  baseId: string;
  /** Value of the tab that is the Tab stop while no enabled tab is selected; null otherwise. */
  fallbackStop: string | null;
  setFallbackStop: (value: string | null) => void;
}

const TabsContext = createContext<TabsContextValue | null>(null);

function useTabs(component: string): TabsContextValue {
  const context = useContext(TabsContext);
  if (!context) throw new Error(`<${component}> must be rendered inside <Tabs>.`);
  return context;
}

function tabId(baseId: string, value: string): string {
  return `${baseId}-tab-${idSafe(value)}`;
}

function panelId(baseId: string, value: string): string {
  return `${baseId}-panel-${idSafe(value)}`;
}

/** Props for {@link Tabs}. */
export interface TabsProps extends Omit<HTMLAttributes<HTMLDivElement>, 'onChange' | 'defaultValue'> {
  /** Controlled selected tab value. */
  value?: string;
  /**
   * Initially selected tab when uncontrolled. Provide this or `value`. If the value matches no
   * enabled tab, no panel is shown and the first enabled tab stays reachable with the Tab key.
   */
  defaultValue?: string;
  /** Called with the newly selected tab value. */
  onValueChange?: (value: string) => void;
  ref?: Ref<HTMLDivElement>;
}

/**
 * Root of a tab set. Holds the selected value and wires TabList, Tab and TabPanel together.
 * Tab values must be unique within one Tabs.
 */
export function Tabs({ value: valueProp, defaultValue = '', onValueChange, className, children, ref, ...rest }: TabsProps) {
  const [value, setValue] = useControllableState({ value: valueProp, defaultValue, onChange: onValueChange });
  const baseId = useId();
  const [fallbackStop, setFallbackStop] = useState<string | null>(null);
  const context = useMemo<TabsContextValue>(() => ({ value, select: setValue, baseId, fallbackStop, setFallbackStop }), [value, setValue, baseId, fallbackStop]);
  return (
    <TabsContext.Provider value={context}>
      <div ref={ref} className={cx('k-tabs', className)} {...rest}>
        {children}
      </div>
    </TabsContext.Provider>
  );
}

/** Props for {@link TabList}. */
export interface TabListProps extends HTMLAttributes<HTMLDivElement> {
  /** Accessible name of the tab list, e.g. "Bottom panel". */
  'aria-label'?: string;
  /** Stretch tabs to share the full inline size equally. */
  fullWidth?: boolean;
  ref?: Ref<HTMLDivElement>;
}

/**
 * The row of tabs (`role="tablist"`). Arrow keys move between enabled tabs and select them
 * immediately (automatic activation), wrapping at the ends; Home and End jump to the first and
 * last tab. Only the selected tab is in the Tab order (the first enabled tab when none is selected).
 * The row scrolls horizontally if it overflows, and keyboard focus scrolls the tab into view.
 */
export function TabList({ fullWidth = false, className, onKeyDown, children, ref, ...rest }: TabListProps) {
  const { fallbackStop, setFallbackStop } = useTabs('TabList');
  const listRef = useRef<HTMLDivElement | null>(null);
  const mergedRef = useMemo(() => mergeRefs(listRef, ref), [ref]);

  // Keep the tab list keyboard-reachable when the selected value matches no enabled tab.
  useLayoutEffect(() => {
    const list = listRef.current;
    if (!list) return;
    const tabs = Array.from(list.querySelectorAll<HTMLButtonElement>('[role="tab"]'));
    const hasStop = tabs.some((tab) => tab.getAttribute('aria-selected') === 'true' && !tab.disabled);
    const next = hasStop ? null : (tabs.find((tab) => !tab.disabled)?.dataset.value ?? null);
    if (next !== fallbackStop) setFallbackStop(next);
  });

  const handleKeyDown = (event: KeyboardEvent<HTMLDivElement>): void => {
    onKeyDown?.(event);
    if (event.defaultPrevented) return;
    const rtl = getComputedStyle(event.currentTarget).direction === 'rtl';
    const next = rtl ? 'ArrowLeft' : 'ArrowRight';
    const previous = rtl ? 'ArrowRight' : 'ArrowLeft';
    if (![next, previous, 'Home', 'End'].includes(event.key)) return;
    const tabs = Array.from(event.currentTarget.querySelectorAll<HTMLButtonElement>('[role="tab"]:not(:disabled)'));
    if (tabs.length === 0) return;
    const current = tabs.indexOf(document.activeElement as HTMLButtonElement);
    let index: number;
    if (event.key === 'Home') index = 0;
    else if (event.key === 'End') index = tabs.length - 1;
    else if (event.key === next) index = current === -1 ? 0 : (current + 1) % tabs.length;
    else index = current === -1 ? tabs.length - 1 : (current - 1 + tabs.length) % tabs.length;
    event.preventDefault();
    const target = tabs[index];
    focusAndReveal(target);
    target.click();
  };
  return (
    <div ref={mergedRef} role="tablist" aria-orientation="horizontal" className={cx('k-tabs__list', fullWidth && 'k-tabs__list--full', className)} onKeyDown={handleKeyDown} {...rest}>
      {children}
    </div>
  );
}

/** Props for {@link Tab}. */
export interface TabProps extends Omit<ButtonHTMLAttributes<HTMLButtonElement>, 'value'> {
  /** Unique value identifying this tab and its panel. */
  value: string;
  /** Leading icon. */
  icon?: IconName;
  /** Optional count badge after the label (e.g. open orders). Announced as part of the tab's name. */
  count?: number;
  ref?: Ref<HTMLButtonElement>;
}

/** One tab (`role="tab"`). Selects its panel on click and when it receives arrow-key focus. */
export function Tab({ value, icon, count, className, children, onClick, ref, ...rest }: TabProps) {
  const tabs = useTabs('Tab');
  const selected = tabs.value === value;
  return (
    <button
      ref={ref}
      type="button"
      role="tab"
      id={tabId(tabs.baseId, value)}
      aria-selected={selected}
      aria-controls={panelId(tabs.baseId, value)}
      data-value={value}
      tabIndex={selected || tabs.fallbackStop === value ? 0 : -1}
      className={cx('k-tabs__tab', className)}
      onClick={(event) => {
        onClick?.(event);
        if (!event.defaultPrevented) tabs.select(value);
      }}
      {...rest}
    >
      {icon ? <Icon name={icon} size={16} /> : null}
      <span className="k-tabs__label">{children}</span>
      {count !== undefined ? (
        <>
          {/* The space keeps label and count apart in the accessible name ("Orders 3"). */}{' '}
          <span className="k-tabs__count num">{count}</span>
        </>
      ) : null}
    </button>
  );
}

/** Props for {@link TabPanel}. */
export interface TabPanelProps extends HTMLAttributes<HTMLDivElement> {
  /** The value of the Tab this panel belongs to. */
  value: string;
  /** Keep the panel's children mounted (but hidden) while another tab is selected. Default false. */
  keepMounted?: boolean;
  ref?: Ref<HTMLDivElement>;
}

/**
 * Content for one tab (`role="tabpanel"`, labelled by its tab). Renders nothing while its tab is
 * not selected unless `keepMounted` is set. The panel itself is focusable so keyboard users can
 * reach content that has no focusable elements.
 */
export function TabPanel({ value, keepMounted = false, className, children, ref, ...rest }: TabPanelProps) {
  const tabs = useTabs('TabPanel');
  const selected = tabs.value === value;
  if (!selected && !keepMounted) return null;
  return (
    <div
      ref={ref}
      role="tabpanel"
      id={panelId(tabs.baseId, value)}
      aria-labelledby={tabId(tabs.baseId, value)}
      hidden={!selected}
      tabIndex={0}
      className={cx('k-tabs__panel', className)}
      {...rest}
    >
      {children}
    </div>
  );
}
