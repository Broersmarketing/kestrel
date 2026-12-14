import { useEffect, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { Badge } from './Badge';
import type { BadgeTone } from './Badge';
import { Button } from './Button';
import type { ButtonSize, ButtonVariant } from './Button';
import { Checkbox } from './Checkbox';
import { ColorSwatchPicker, colorName } from './ColorSwatchPicker';
import { ConfirmDialog } from './ConfirmDialog';
import { Dialog } from './Dialog';
import { Divider } from './Divider';
import { Drawer } from './Drawer';
import { EmptyState } from './EmptyState';
import { ErrorBoundary } from './ErrorBoundary';
import { FlashValue } from './FlashValue';
import { useBreakpoint } from './hooks/useBreakpoint';
import { useHotkeys } from './hooks/useHotkeys';
import { Icon } from './Icon';
import { IconButton } from './IconButton';
import { ICON_NAMES } from './icons';
import { Kbd } from './Kbd';
import { Menu, MenuCheckboxItem, MenuGroup, MenuItem, MenuRadioItem, MenuSeparator } from './Menu';
import { NumberField } from './NumberField';
import { Popover } from './Popover';
import { PriceChange } from './PriceChange';
import { ScrollArea } from './ScrollArea';
import { SegmentedControl } from './SegmentedControl';
import { Select } from './Select';
import { Skeleton } from './Skeleton';
import { Spinner } from './Spinner';
import { Switch } from './Switch';
import { Tab, TabList, TabPanel, Tabs } from './Tabs';
import { TextField } from './TextField';
import { Toaster } from './Toaster';
import { dismissToast, toast } from './toastStore';
import { Tooltip } from './Tooltip';
import { VisuallyHidden } from './VisuallyHidden';
import { formatPrice } from '../lib/format';
import { SERIES_COLORS } from '../palette';
import './Gallery.css';

type Theme = 'dark' | 'light';
type Palette = 'classic' | 'cb';

const BUTTON_VARIANTS: readonly ButtonVariant[] = ['primary', 'secondary', 'ghost', 'danger', 'buy', 'sell'];
const BUTTON_SIZES: readonly ButtonSize[] = ['sm', 'md', 'lg'];
const BADGE_TONES: readonly BadgeTone[] = ['neutral', 'accent', 'up', 'down', 'warn', 'info'];
const INTERVALS = ['1m', '5m', '15m', '1h', '4h', '1D', '1W'] as const;
const CHART_STYLES = [
  { value: 'candles', label: 'Candles', icon: 'chart-candles' },
  { value: 'hollow', label: 'Hollow candles', icon: 'chart-hollow' },
  { value: 'bars', label: 'OHLC bars', icon: 'chart-bars' },
  { value: 'line', label: 'Line', icon: 'chart-line' },
  { value: 'area', label: 'Area', icon: 'chart-area' },
] as const;

/** Enough entries to make a menu taller than a small viewport, so its scrolling can be checked. */
const LONG_MENU = [
  'Average directional index',
  'Average true range',
  'Bollinger bands',
  'Commodity channel index',
  'Donchian channel',
  'Envelope',
  'Exponential moving average',
  'Ichimoku cloud',
  'Keltner channel',
  'Linear regression',
  'MACD',
  'Momentum',
  'Money flow index',
  'On-balance volume',
  'Parabolic SAR',
  'Pivot points',
  'Rate of change',
  'Relative strength index',
  'Simple moving average',
  'Standard deviation',
  'Stochastic',
  'Volume',
  'VWAP',
  'Williams %R',
] as const;

function Section({ title, note, children }: { title: string; note?: string; children: ReactNode }) {
  return (
    <section className="k-gallery__section">
      <header className="k-gallery__section-head">
        <h2 className="k-gallery__h2">{title}</h2>
        {note ? <p className="k-gallery__note">{note}</p> : null}
      </header>
      <div className="k-gallery__body">{children}</div>
    </section>
  );
}

function Row({ label, children }: { label?: string; children: ReactNode }) {
  return (
    <div className="k-gallery__row">
      {label ? <span className="k-gallery__row-label">{label}</span> : null}
      <div className="k-gallery__row-items">{children}</div>
    </div>
  );
}

function Bomb({ armed }: { armed: boolean }): ReactNode {
  if (armed) throw new Error('Gallery test error');
  return <p className="k-gallery__note">This panel is healthy.</p>;
}

/** Applies the theme and palette to <html> while the gallery is mounted and restores them afterwards. */
function useDocumentTheme(theme: Theme, palette: Palette): void {
  const initial = useRef<{ theme: string | undefined; palette: string | undefined } | null>(null);
  useEffect(() => {
    const root = document.documentElement;
    if (!initial.current) initial.current = { theme: root.dataset.theme, palette: root.dataset.palette };
    root.dataset.theme = theme;
    root.dataset.palette = palette;
  }, [theme, palette]);
  useEffect(() => {
    return () => {
      const root = document.documentElement;
      const saved = initial.current;
      if (!saved) return;
      if (saved.theme === undefined) delete root.dataset.theme;
      else root.dataset.theme = saved.theme;
      if (saved.palette === undefined) delete root.dataset.palette;
      else root.dataset.palette = saved.palette;
    };
  }, []);
}

function initialTheme(): Theme {
  if (typeof document === 'undefined') return 'dark';
  return document.documentElement.dataset.theme === 'light' ? 'light' : 'dark';
}

function initialPalette(): Palette {
  if (typeof document === 'undefined') return 'classic';
  return document.documentElement.dataset.palette === 'cb' ? 'cb' : 'classic';
}

/**
 * Dev-only visual QA page that renders every UI-kit component and state. Mount it at "?gallery".
 * The header switches the whole document between the dark and light themes and between the
 * classic and colour-blind-safe direction palettes; the previous values are restored on unmount.
 * It renders its own Toaster, so do not mount it next to the app's.
 */
export function UiGallery() {
  const [theme, setTheme] = useState<Theme>(initialTheme);
  const [palette, setPalette] = useState<Palette>(initialPalette);
  useDocumentTheme(theme, palette);
  const breakpoint = useBreakpoint();

  const [interval, setInterval_] = useState<string>('15m');
  const [side, setSide] = useState<'buy' | 'sell'>('buy');
  const [orderType, setOrderType] = useState<'market' | 'limit' | 'stop'>('limit');
  const [chartStyle, setChartStyle] = useState<string>('candles');
  const [showVolume, setShowVolume] = useState(true);
  const [showGrid, setShowGrid] = useState(false);
  const [magnet, setMagnet] = useState(true);
  const [locked, setLocked] = useState(false);
  const [dialogOpen, setDialogOpen] = useState(false);
  const [lockedDialogOpen, setLockedDialogOpen] = useState(false);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [drawer, setDrawer] = useState<'right' | 'bottom' | null>(null);
  const [search, setSearch] = useState('Kestrel');
  const [quantity, setQuantity] = useState<number | null>(10);
  const [limitPrice, setLimitPrice] = useState<number | null>(231.4);
  const [exchange, setExchange] = useState('all');
  const [color, setColor] = useState<string>(SERIES_COLORS[0]);
  const [notify, setNotify] = useState(true);
  const [agree, setAgree] = useState(false);
  const [armed, setArmed] = useState(false);
  const [price, setPrice] = useState(231.4);
  const [hotkeyCount, setHotkeyCount] = useState(0);
  const [contextMenu, setContextMenu] = useState<{ x: number; y: number } | null>(null);

  useHotkeys([
    { combo: 'g', handler: () => setHotkeyCount((count) => count + 1), description: 'Gallery counter' },
    { combo: 'shift+/', handler: () => toast({ title: 'Shortcut pressed', description: 'Shift + / opens the shortcut list in the app.' }) },
  ]);

  const nudgePrice = (direction: 1 | -1): void => {
    setPrice((current) => Math.max(0.01, Math.round((current + direction * (0.05 + Math.random() * 0.4)) * 100) / 100));
  };

  return (
    <div className="k-gallery">
      <header className="k-gallery__top">
        <div className="k-gallery__brand">
          <h1 className="k-gallery__h1">Kestrel UI kit</h1>
          <Badge tone="info" icon="clock">
            Delayed data
          </Badge>
          <Badge>{breakpoint}</Badge>
        </div>
        <div className="k-gallery__controls">
          <SegmentedControl
            aria-label="Theme"
            size="sm"
            value={theme}
            onChange={setTheme}
            options={[
              { value: 'dark', label: 'Dark', icon: 'moon' },
              { value: 'light', label: 'Light', icon: 'sun' },
            ]}
          />
          <SegmentedControl
            aria-label="Direction palette"
            size="sm"
            value={palette}
            onChange={setPalette}
            options={[
              { value: 'classic', label: 'Green / red' },
              { value: 'cb', label: 'Blue / orange', icon: 'contrast' },
            ]}
          />
        </div>
      </header>

      <main className="k-gallery__main">
        <Section title="Icons" note={`${ICON_NAMES.length} original glyphs on a 24px grid, 1.6 stroke.`}>
          <ul className="k-gallery__icons">
            {ICON_NAMES.map((name) => (
              <li key={name} className="k-gallery__icon">
                <Icon name={name} size={20} />
                <span>{name}</span>
              </li>
            ))}
          </ul>
        </Section>

        <Section title="Button">
          {BUTTON_SIZES.map((size) => (
            <Row key={size} label={size}>
              {BUTTON_VARIANTS.map((variant) => (
                <Button key={variant} variant={variant} size={size}>
                  {variant.charAt(0).toUpperCase() + variant.slice(1)}
                </Button>
              ))}
            </Row>
          ))}
          <Row label="icons">
            <Button leadingIcon="plus">Add symbol</Button>
            <Button variant="primary" leadingIcon="save">
              Save layout
            </Button>
            <Button variant="ghost" trailingIcon="chevron-down">
              Indicators
            </Button>
            <Button variant="secondary" trailingIcon="external">
              Details
            </Button>
          </Row>
          <Row label="loading">
            <Button variant="primary" loading>
              Placing order
            </Button>
            <Button loading leadingIcon="refresh">
              Refreshing
            </Button>
            <Button variant="buy" loading size="lg">
              Buy
            </Button>
          </Row>
          <Row label="disabled">
            {BUTTON_VARIANTS.map((variant) => (
              <Button key={variant} variant={variant} disabled>
                {variant.charAt(0).toUpperCase() + variant.slice(1)}
              </Button>
            ))}
          </Row>
          <Row label="full width">
            <div className="k-gallery__narrow">
              <Button variant="buy" size="lg" fullWidth>
                Buy 10 KSTL
              </Button>
            </div>
          </Row>
        </Section>

        <Section title="IconButton" note="Hover or focus to see the tooltip and shortcut hint.">
          <Row label="sizes">
            <IconButton icon="search" label="Search symbols" shortcut="mod+k" size="sm" />
            <IconButton icon="search" label="Search symbols" shortcut="mod+k" />
            <IconButton icon="search" label="Search symbols" shortcut="mod+k" size="lg" />
          </Row>
          <Row label="variants">
            <IconButton icon="undo" label="Undo" shortcut="mod+z" />
            <IconButton icon="redo" label="Redo" shortcut="mod+shift+z" variant="secondary" />
            <IconButton icon="plus" label="New layout" variant="primary" />
            <IconButton icon="trash" label="Delete drawing" variant="danger" shortcut="delete" />
          </Row>
          <Row label="toggle">
            <IconButton icon="magnet" label="Snap to prices" pressed={magnet} onClick={() => setMagnet(!magnet)} />
            <IconButton icon={locked ? 'lock' : 'unlock'} label="Lock drawings" pressed={locked} onClick={() => setLocked(!locked)} />
            <IconButton icon="eye" label="Show drawings" pressed={false} />
          </Row>
          <Row label="states">
            <IconButton icon="refresh" label="Reload data" loading />
            <IconButton icon="trash" label="Delete" disabled />
          </Row>
        </Section>

        <Section title="Tooltip">
          <Row>
            <Tooltip content="Plain hint on top">
              <Button>Top</Button>
            </Tooltip>
            <Tooltip content="With a shortcut" shortcut="shift+/" placement="bottom">
              <Button>Bottom + shortcut</Button>
            </Tooltip>
            <Tooltip content="Flips when there is no room" placement="left">
              <Button>Left</Button>
            </Tooltip>
            <Tooltip content="Placed to the right" placement="right">
              <Button>Right</Button>
            </Tooltip>
            <Menu
              label="Time zone"
              trigger={
                <Tooltip content="A tooltip on a menu trigger hides while the menu is open">
                  <Button trailingIcon="chevron-down">Tooltip + menu</Button>
                </Tooltip>
              }
            >
              <MenuItem>Exchange time</MenuItem>
              <MenuItem>Local time</MenuItem>
            </Menu>
          </Row>
        </Section>

        <Section title="Popover" note="Bottom sheet below 768px.">
          <Row>
            <Popover trigger={<Button trailingIcon="chevron-down">Layout options</Button>} aria-label="Layout options" className="k-gallery__popover">
              {({ close }) => (
                <>
                  <TextField label="Layout name" defaultValue="Swing setup" />
                  <Switch label="Show volume" checked={showVolume} onCheckedChange={setShowVolume} labelFirst />
                  <Menu trigger={<Button trailingIcon="chevron-down">Nested menu</Button>} label="Nested menu">
                    <MenuItem icon="copy">Duplicate</MenuItem>
                    <MenuItem icon="edit">Rename</MenuItem>
                  </Menu>
                  <div className="k-gallery__popover-actions">
                    <Button variant="ghost" onClick={close}>
                      Cancel
                    </Button>
                    <Button variant="primary" onClick={close}>
                      Save
                    </Button>
                  </div>
                </>
              )}
            </Popover>
            <Popover trigger={<IconButton icon="info" label="About the prices" />} placement="right" aria-label="About the prices" className="k-gallery__popover">
              <p className="k-gallery__note">
                Prices in Kestrel are real market data from Yahoo Finance and Binance, each labelled with how fresh it is: real-time while a stream delivers it,
                refreshed every few seconds otherwise, and delayed for exchanges outside the US.
              </p>
            </Popover>
          </Row>
        </Section>

        <Section title="Menu" note="Arrow keys, Home/End, type-ahead, Enter/Space, Escape. The long menu scrolls and keeps the focused item in view. Right-click the dashed area for a context menu.">
          <Row>
            <Menu trigger={<Button leadingIcon="chart-candles" trailingIcon="chevron-down">Chart type</Button>} label="Chart type">
              <MenuGroup label="Chart type">
                {CHART_STYLES.map((style) => (
                  <MenuRadioItem key={style.value} checked={chartStyle === style.value} icon={style.icon} onSelect={() => setChartStyle(style.value)}>
                    {style.label}
                  </MenuRadioItem>
                ))}
              </MenuGroup>
              <MenuSeparator />
              <MenuGroup label="Display">
                <MenuCheckboxItem checked={showVolume} onCheckedChange={setShowVolume}>
                  Volume
                </MenuCheckboxItem>
                <MenuCheckboxItem checked={showGrid} onCheckedChange={setShowGrid}>
                  Grid lines
                </MenuCheckboxItem>
              </MenuGroup>
            </Menu>
            <Menu trigger={<IconButton icon="more" label="Layout actions" />} label="Layout actions" placement="bottom-end">
              <MenuItem icon="save" shortcut="mod+s" onSelect={() => toast({ title: 'Layout saved', tone: 'success' })}>
                Save layout
              </MenuItem>
              <MenuItem icon="copy" onSelect={() => toast({ title: 'Layout duplicated' })}>
                Duplicate
              </MenuItem>
              <MenuItem icon="edit" disabled>
                Rename (disabled)
              </MenuItem>
              <MenuSeparator />
              <MenuItem icon="trash" destructive shortcut="delete" onSelect={() => setConfirmOpen(true)}>
                Delete layout
              </MenuItem>
            </Menu>
            <Menu trigger={<Button trailingIcon="chevron-down">Long menu</Button>} label="Add indicator">
              {LONG_MENU.map((name) => (
                <MenuItem key={name} onSelect={() => toast({ title: `${name} added` })}>
                  {name}
                </MenuItem>
              ))}
            </Menu>
            <div
              className="k-gallery__context"
              onContextMenu={(event) => {
                event.preventDefault();
                setContextMenu({ x: event.clientX, y: event.clientY });
              }}
            >
              Right-click here
            </div>
            <Menu label="Chart context menu" anchor={contextMenu ?? { x: 0, y: 0 }} open={contextMenu !== null} onOpenChange={(open) => !open && setContextMenu(null)}>
              <MenuItem icon="hline">Add horizontal line here</MenuItem>
              <MenuItem icon="bell">Create alert</MenuItem>
              <MenuSeparator />
              <MenuItem icon="fit" shortcut="alt+r">
                Reset view
              </MenuItem>
            </Menu>
          </Row>
        </Section>

        <Section title="Dialog, ConfirmDialog, Drawer">
          <Row>
            <Button onClick={() => setDialogOpen(true)}>Open dialog</Button>
            <Button onClick={() => setLockedDialogOpen(true)}>Non-dismissable dialog</Button>
            <Button variant="danger" onClick={() => setConfirmOpen(true)}>
              Confirm delete
            </Button>
            <Button onClick={() => setDrawer('right')} leadingIcon="panel-right">
              Right drawer
            </Button>
            <Button onClick={() => setDrawer('bottom')} leadingIcon="panel-bottom">
              Bottom drawer
            </Button>
          </Row>
          <Dialog
            open={dialogOpen}
            onClose={() => setDialogOpen(false)}
            title="Indicator settings"
            description="Changes apply to the chart when you save."
            footer={
              <>
                <Button variant="ghost" onClick={() => setDialogOpen(false)}>
                  Cancel
                </Button>
                <Button
                  variant="primary"
                  onClick={() => {
                    setDialogOpen(false);
                    toast({ title: 'Indicator updated', tone: 'success' });
                  }}
                >
                  Save
                </Button>
              </>
            }
          >
            <div className="k-gallery__form">
              <NumberField label="Length" defaultValue={20} min={1} max={500} precision={0} />
              <Select
                label="Source"
                defaultValue="close"
                options={[
                  { value: 'close', label: 'Close' },
                  { value: 'open', label: 'Open' },
                  { value: 'hl2', label: '(High + Low) / 2' },
                ]}
              />
              <div>
                <span className="k-gallery__label" id="gallery-dialog-colour">
                  Line colour
                </span>
                <ColorSwatchPicker aria-labelledby="gallery-dialog-colour" value={color} onChange={setColor} />
              </div>
              <Menu trigger={<Button trailingIcon="chevron-down">Menu inside a dialog</Button>} label="Line style">
                <MenuItem>Solid</MenuItem>
                <MenuItem>Dashed</MenuItem>
                <MenuItem>Dotted</MenuItem>
              </Menu>
              <Button onClick={() => toast({ title: 'Toast above the dialog', description: 'Toasts move into the open modal.' })}>Raise a toast</Button>
            </div>
          </Dialog>
          <Dialog
            open={lockedDialogOpen}
            onClose={() => setLockedDialogOpen(false)}
            dismissable={false}
            size="sm"
            title="Reset paper account?"
            footer={
              <Button variant="primary" onClick={() => setLockedDialogOpen(false)}>
                Got it
              </Button>
            }
          >
            <p className="k-gallery__note">Escape and backdrop clicks are ignored here; the dialog closes only with its button.</p>
          </Dialog>
          <ConfirmDialog
            open={confirmOpen}
            danger
            title="Delete layout?"
            message="“Swing setup” and its drawings will be removed. This cannot be undone."
            confirmLabel="Delete layout"
            cancelLabel="Keep layout"
            onCancel={() => setConfirmOpen(false)}
            onConfirm={() => {
              setConfirmOpen(false);
              toast({ title: 'Layout deleted', tone: 'danger', description: 'The layout was removed from this browser.' });
            }}
          />
          <Drawer
            open={drawer !== null}
            side={drawer ?? 'right'}
            onClose={() => setDrawer(null)}
            title="Watchlist"
            footer={
              <Button variant="primary" fullWidth leadingIcon="plus">
                Add symbol
              </Button>
            }
          >
            <EmptyState size="sm" icon="star" title="No symbols yet" description="Search for a symbol and star it to add it to this list." />
          </Drawer>
        </Section>

        <Section title="Tabs">
          <Tabs defaultValue="positions" className="k-gallery__tabs">
            <TabList aria-label="Trading panel">
              <Tab value="positions" icon="wallet" count={2}>
                Positions
              </Tab>
              <Tab value="orders" icon="list" count={0}>
                Orders
              </Tab>
              <Tab value="history" icon="clock">
                History
              </Tab>
              <Tab value="alerts" icon="bell" disabled>
                Alerts
              </Tab>
            </TabList>
            <TabPanel value="positions" className="k-gallery__panel">
              Two open paper positions.
            </TabPanel>
            <TabPanel value="orders" className="k-gallery__panel">
              <EmptyState size="sm" icon="list" title="No working orders" description="Limit and stop orders you place will wait here until they fill." />
            </TabPanel>
            <TabPanel value="history" className="k-gallery__panel">
              Fills appear here.
            </TabPanel>
          </Tabs>
          <Tabs defaultValue="b">
            <TabList aria-label="Full-width tabs" fullWidth>
              <Tab value="a">Details</Tab>
              <Tab value="b">Trade</Tab>
              <Tab value="c">Notes</Tab>
            </TabList>
          </Tabs>
        </Section>

        <Section title="SegmentedControl">
          <Row label="intervals">
            <SegmentedControl aria-label="Interval" size="sm" value={interval} onChange={setInterval_} options={INTERVALS.map((value) => ({ value, label: value }))} />
          </Row>
          <Row label="buy / sell">
            <div className="k-gallery__narrow">
              <SegmentedControl
                aria-label="Side"
                fullWidth
                value={side}
                onChange={setSide}
                options={[
                  { value: 'buy', label: 'Buy', tone: 'up', icon: 'arrow-up' },
                  { value: 'sell', label: 'Sell', tone: 'down', icon: 'arrow-down' },
                ]}
              />
            </div>
          </Row>
          <Row label="order type">
            <SegmentedControl
              aria-label="Order type"
              value={orderType}
              onChange={setOrderType}
              options={[
                { value: 'market', label: 'Market' },
                { value: 'limit', label: 'Limit' },
                { value: 'stop', label: 'Stop', disabled: true },
              ]}
            />
            <SegmentedControl aria-label="Disabled control" disabled value="a" onChange={() => {}} options={[{ value: 'a', label: 'One' }, { value: 'b', label: 'Two' }]} />
          </Row>
        </Section>

        <Section title="Form fields">
          <div className="k-gallery__grid">
            <TextField label="Search" leadingIcon="search" clearable placeholder="Symbol or name" value={search} onValueChange={setSearch} />
            <TextField label="Layout name" hint="Shown in the layout switcher." placeholder="Untitled layout" />
            <TextField label="Alert name" error="Enter a name for this alert." defaultValue="" required />
            <TextField label="Disabled" defaultValue="Read only for now" disabled />
            <TextField aria-label="Compact search" size="sm" leadingIcon="search" placeholder="Compact, no visible label" />
            <NumberField label="Quantity" value={quantity} onChange={setQuantity} min={1} max={10000} precision={0} unit="shares" hint="Arrow keys step by 1, Shift by 10." />
            <NumberField label="Limit price" value={limitPrice} onChange={setLimitPrice} min={0.01} step={0.05} precision={2} grouping unit="USD" />
            <NumberField label="Stop price" defaultValue={null} placeholder="0.00" precision={2} error="Stop must be below the limit price." />
            <NumberField label="Disabled" defaultValue={5} disabled />
            <NumberField aria-label="Compact length" size="sm" defaultValue={14} min={1} hideSteppers />
            <Select
              label="Asset class"
              value={exchange}
              onValueChange={setExchange}
              options={[
                { value: 'all', label: 'All asset classes' },
                { value: 'stock', label: 'Stocks' },
                { value: 'forex', label: 'Forex' },
                { value: 'crypto', label: 'Crypto' },
              ]}
            />
            <Select label="Time in force" placeholder="Choose…" defaultValue="" error="Pick how long the order stays active." options={[{ value: 'day', label: 'Day' }, { value: 'gtc', label: 'Until cancelled' }]} />
            <Select label="Disabled" disabled defaultValue="a" options={[{ value: 'a', label: 'Unavailable' }]} />
          </div>
        </Section>

        <Section title="Switch, Checkbox, ColorSwatchPicker">
          <Row label="switch">
            <Switch label="Price alerts" checked={notify} onCheckedChange={setNotify} />
            <Switch label="Off by default" />
            <Switch label="Disabled on" defaultChecked disabled />
            <Switch label="Disabled off" disabled />
          </Row>
          <Row label="checkbox">
            <Checkbox label="Confirm before placing orders" checked={agree} onCheckedChange={setAgree} />
            <Checkbox label="Checked" defaultChecked />
            <Checkbox label="Mixed" indeterminate />
            <Checkbox label="Disabled" disabled />
            <Checkbox label="Disabled checked" disabled defaultChecked />
          </Row>
          <Row label="colour">
            <ColorSwatchPicker value={color} onChange={setColor} />
            <span className="k-gallery__note">Selected: {colorName(color)}</span>
            <ColorSwatchPicker size="sm" value={color} onChange={setColor} aria-label="Small colour picker" />
            <ColorSwatchPicker value={color} onChange={setColor} disabled aria-label="Disabled colour picker" />
          </Row>
        </Section>

        <Section title="Badge, Kbd, Spinner, Skeleton">
          <Row label="badge">
            {BADGE_TONES.map((tone) => (
              <Badge key={tone} tone={tone}>
                {tone}
              </Badge>
            ))}
          </Row>
          <Row label="with dot / icon">
            <Badge tone="up" dot>
              Market open
            </Badge>
            <Badge tone="neutral" dot>
              Market closed
            </Badge>
            <Badge tone="up" icon="arrow-up">
              Long
            </Badge>
            <Badge tone="down" icon="arrow-down">
              Short
            </Badge>
            <Badge tone="warn" icon="clock">
              Working
            </Badge>
            <Badge tone="info" icon="clock">
              Delayed
            </Badge>
            <Badge tone="accent" icon="check">
              Filled
            </Badge>
          </Row>
          <Row label="kbd">
            <Kbd combo="mod+k" />
            <Kbd combo="shift+/" />
            <Kbd combo="alt+arrowup" />
            <Kbd>Esc</Kbd>
          </Row>
          <Row label="spinner">
            <Spinner size="sm" />
            <Spinner />
            <Spinner size="lg" label="Loading chart data" />
          </Row>
          <Row label="skeleton">
            <div className="k-gallery__skeletons" aria-busy="true">
              <Skeleton variant="circle" width={32} />
              <div className="k-gallery__skeleton-lines">
                <Skeleton variant="text" width="60%" />
                <Skeleton variant="text" width="40%" />
              </div>
              <Skeleton width={72} height={24} />
            </div>
          </Row>
        </Section>

        <Section title="PriceChange and FlashValue" note="Demo values for this gallery, not market data.">
          <Row label="directions">
            <PriceChange change={1.25} percent={0.52} />
            <PriceChange change={-3.4} percent={-1.18} />
            <PriceChange change={0} percent={0} />
            <PriceChange change={null} percent={null} />
          </Row>
          <Row label="variants">
            <PriceChange percent={2.31} size="sm" />
            <PriceChange change={-0.00042} precision={5} size="sm" />
            <PriceChange change={12.5} percent={4.02} size="lg" />
            <PriceChange change={-12.5} percent={-4.02} showArrow={false} />
          </Row>
          <Row label="flash">
            <span className="k-gallery__quote">
              <FlashValue value={formatPrice(price, 2)} />
            </span>
            <Button size="sm" leadingIcon="arrow-up" onClick={() => nudgePrice(1)}>
              Demo uptick
            </Button>
            <Button size="sm" leadingIcon="arrow-down" onClick={() => nudgePrice(-1)}>
              Demo downtick
            </Button>
          </Row>
        </Section>

        <Section title="Toasts" note="Max four visible; hover or focus pauses the timers; swipe sideways or use the button to dismiss.">
          <Row>
            <Button onClick={() => toast({ title: 'Layout saved' })}>Neutral</Button>
            <Button onClick={() => toast({ title: 'Order filled', description: 'Bought 10 KSTL at 231.40 (demo message).', tone: 'success' })}>Success</Button>
            <Button onClick={() => toast({ title: 'Market is closed', description: 'Your order will wait for the next session.', tone: 'warn' })}>Warning</Button>
            <Button onClick={() => toast({ title: 'Order rejected', description: 'Not enough buying power for this order.', tone: 'danger' })}>Danger</Button>
            <Button onClick={() => toast({ title: 'Drawing deleted', action: { label: 'Undo', onClick: () => toast({ title: 'Drawing restored', tone: 'success' }) } })}>With action</Button>
            <Button onClick={() => toast({ title: 'Stays until dismissed', duration: 0 })}>Sticky</Button>
            <Button variant="ghost" onClick={() => dismissToast()}>
              Dismiss all
            </Button>
          </Row>
        </Section>

        <Section title="EmptyState and ErrorBoundary">
          <div className="k-gallery__grid k-gallery__grid--wide">
            <div className="k-gallery__card">
              <EmptyState icon="star" title="Your watchlist is empty" description="Add symbols to follow their prices here." action={{ label: 'Add symbol', icon: 'plus', onClick: () => toast({ title: 'Symbol search opened' }) }} />
            </div>
            <div className="k-gallery__card">
              <EmptyState size="sm" icon="search" title="No results for “kstrl”" description="Check the spelling or search by company name." secondaryAction={{ label: 'Clear search', onClick: () => setSearch('') }} />
            </div>
            <div className="k-gallery__card">
              <EmptyState tone="danger" icon="warning" title="Could not load history" description="The data source did not respond." action={{ label: 'Try again', icon: 'refresh', onClick: () => toast({ title: 'Retrying…' }) }} />
            </div>
            <div className="k-gallery__card">
              <ErrorBoundary size="sm" onReset={() => setArmed(false)}>
                <div className="k-gallery__bomb">
                  <Bomb armed={armed} />
                  <Button size="sm" variant="danger" onClick={() => setArmed(true)}>
                    Break this panel
                  </Button>
                </div>
              </ErrorBoundary>
            </div>
          </div>
        </Section>

        <Section title="Divider, ScrollArea, VisuallyHidden, hooks">
          <Row label="divider">
            <div className="k-gallery__toolbar">
              <IconButton icon="cursor" label="Select" pressed />
              <IconButton icon="trendline" label="Trend line" pressed={false} />
              <Divider orientation="vertical" />
              <IconButton icon="zoom-in" label="Zoom in" />
              <IconButton icon="zoom-out" label="Zoom out" />
            </div>
          </Row>
          <Row label="scroll area">
            <ScrollArea className="k-gallery__scroll" tabIndex={0} role="region" aria-label="Scrollable list">
              {Array.from({ length: 16 }, (_, index) => (
                <div key={index} className="k-gallery__scroll-row">
                  Row {index + 1}
                </div>
              ))}
            </ScrollArea>
            <Divider />
          </Row>
          <Row label="hooks">
            <span className="k-gallery__note">
              useBreakpoint: <strong>{breakpoint}</strong>. Press <Kbd>G</Kbd> outside a text field: counted <strong>{hotkeyCount}</strong> times
              <VisuallyHidden> (this sentence has extra text only screen readers get)</VisuallyHidden>.
            </span>
          </Row>
        </Section>
      </main>
      <Toaster />
    </div>
  );
}
