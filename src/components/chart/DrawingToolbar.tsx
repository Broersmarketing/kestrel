import { useState } from 'react';
import type { ButtonHTMLAttributes, CSSProperties, ReactNode, Ref } from 'react';
import { canMoveInStack } from '../../chart/drawings/edit';
import type { StackMove } from '../../chart/drawings/edit';
import type { Drawing, DrawingStyle, LineStyle, TextAlign } from '../../chart/drawings/types';
import { DRAWING_TOOL_META, MAX_DRAWING_TEXT, TEXT_ALIGNS, takesLabel } from '../../chart/drawings/types';
import { getSymbol } from '../../data';
import { formatPrice } from '../../lib/format';
import {
  ALERT_CONDITIONS,
  ALERT_CONDITION_LABELS,
  describeAlert,
  getLatestQuote,
  lookOf,
  lookPatch,
  selectDrawings,
  templatesOf,
  useAlertsStore,
  useChartStore,
  useDrawingTemplatesStore,
} from '../../store';
import type { AlertCondition } from '../../store';
import type { IconName } from '../../ui';
import {
  Button,
  ColorSwatchPicker,
  Icon,
  IconButton,
  Menu,
  MenuCheckboxItem,
  MenuItem,
  MenuRadioItem,
  MenuSeparator,
  MenuSubmenu,
  Popover,
  SegmentedControl,
  Select,
  TextField,
  Tooltip,
  colorName,
  toast,
} from '../../ui';
import { DrawingSettingsDialog } from './DrawingSettingsDialog';
import { INTERVAL_CHOICES, cloneDrawing, copyDrawingToClipboard, intervalsPatch, setDrawingHidden, shownIntervals } from './lib/drawingActions';
import type { DrawingPrice } from './lib/drawingPrices';
import { alertPrices } from './lib/drawingPrices';
import { LINE_STYLE_LABELS, LINE_WIDTHS } from './strokeOptions';
import './DrawingToolbar.css';

interface ToolButtonProps extends Omit<ButtonHTMLAttributes<HTMLButtonElement>, 'children' | 'aria-label'> {
  label: string;
  icon?: IconName;
  /** A colour shown as a bar under the icon. */
  bar?: string;
  children?: ReactNode;
  ref?: Ref<HTMLButtonElement>;
}

/** A button of the drawing toolbar. Forwards its ref and props, so a Popover, Menu or Tooltip can wrap it. */
function ToolButton({ label, icon, bar, children, className, ref, ...rest }: ToolButtonProps) {
  return (
    <button type="button" ref={ref} className={className ? `k-drawbar__btn ${className}` : 'k-drawbar__btn'} aria-label={label} {...rest}>
      {icon ? <Icon name={icon} /> : null}
      {children}
      {bar ? <span className="k-drawbar__bar" style={{ '--k-bar': bar } as CSSProperties} aria-hidden="true" /> : null}
    </button>
  );
}

/** A sample stroke, as the width and style menus show it. */
function Stroke({ width, style }: { width?: number; style?: LineStyle }) {
  return <span className="k-inspector__stroke" data-style={style} style={width ? ({ '--k-stroke': `${width}px` } as CSSProperties) : undefined} aria-hidden="true" />;
}

/* ---------- Templates ---------- */

function TemplatesPanel({ drawing, symbol, close }: { drawing: Drawing; symbol: string; close: () => void }) {
  const all = useDrawingTemplatesStore((state) => state.templates);
  const templates = templatesOf(all, drawing.type);
  const typeLabel = DRAWING_TOOL_META[drawing.type].label.toLowerCase();
  const [name, setName] = useState('');
  const [error, setError] = useState<string | null>(null);

  const save = (): void => {
    const result = useDrawingTemplatesStore.getState().saveTemplate(drawing.type, name, lookOf(drawing));
    if (!result.ok) {
      setError(result.error);
      return;
    }
    toast({ id: 'drawing-template', title: `Template “${name.trim()}” saved`, duration: 2500 });
    close();
  };

  return (
    <div className="k-drawbar__panel k-drawbar__templates">
      <h3 className="k-drawbar__heading">Templates</h3>
      {templates.length === 0 ? (
        <p className="k-drawbar__note">No templates for the {typeLabel} yet. Save how this one looks to use it again.</p>
      ) : (
        <ul className="k-drawbar__list" aria-label={`Templates of the ${typeLabel}`}>
          {templates.map((template) => (
            <li key={template.id} className="k-drawbar__row">
              <button
                type="button"
                className="k-drawbar__apply"
                onClick={() => {
                  useChartStore.getState().updateDrawing(symbol, drawing.id, lookPatch(template.look));
                  close();
                }}
              >
                <span className="k-drawbar__sample" style={{ '--k-swatch': template.look.color } as CSSProperties} aria-hidden="true" />
                <span className="k-drawbar__name">{template.name}</span>
                <Stroke width={template.look.lineWidth} style={template.look.lineStyle} />
              </button>
              <IconButton size="sm" icon="trash" label={`Delete template ${template.name}`} onClick={() => useDrawingTemplatesStore.getState().removeTemplate(template.id)} />
            </li>
          ))}
        </ul>
      )}
      <form
        className="k-drawbar__form"
        onSubmit={(event) => {
          event.preventDefault();
          save();
        }}
      >
        <TextField
          size="sm"
          label="Save this look as"
          placeholder="Template name"
          value={name}
          maxLength={40}
          error={error ?? undefined}
          onValueChange={(value) => {
            setName(value);
            setError(null);
          }}
          onKeyDown={(event) => event.stopPropagation()}
        />
        <Button size="sm" type="submit" variant="secondary" disabled={name.trim() === ''}>
          Save template
        </Button>
      </form>
    </div>
  );
}

/* ---------- Text on the drawing ---------- */

const ALIGN_OPTIONS = TEXT_ALIGNS.map((align) => ({ value: align, label: align === 'left' ? 'Left' : align === 'center' ? 'Centre' : 'Right' }));

/**
 * The label of the drawing, and where it sits and how it is coloured. Typing is committed on Enter
 * or blur, as one undo step.
 */
function TextPanel({ drawing, symbol }: { drawing: Drawing; symbol: string }) {
  const stored = drawing.text ?? '';
  const [value, setValue] = useState(stored);
  const commit = (): void => {
    if (value !== stored) useChartStore.getState().updateDrawing(symbol, drawing.id, { text: value.slice(0, MAX_DRAWING_TEXT) });
  };
  const patch = (changes: Partial<Drawing>): void => {
    useChartStore.getState().updateDrawing(symbol, drawing.id, changes);
  };
  return (
    <div className="k-drawbar__panel">
      <TextField
        size="sm"
        label="Text"
        placeholder="Support, target, breakout…"
        value={value}
        maxLength={MAX_DRAWING_TEXT}
        onValueChange={setValue}
        onBlur={commit}
        onKeyDown={(event) => {
          event.stopPropagation();
          if (event.key === 'Enter') commit();
          if (event.key === 'Escape') setValue(stored);
        }}
      />
      <div className="k-drawbar__field">
        <span className="k-drawbar__label">Position</span>
        <SegmentedControl<TextAlign> size="sm" aria-label="Text position" options={ALIGN_OPTIONS} value={drawing.textAlign ?? 'left'} onChange={(textAlign) => patch({ textAlign: textAlign === 'left' ? undefined : textAlign })} />
      </div>
      <div className="k-drawbar__field">
        <span className="k-drawbar__label">Colour</span>
        <ColorSwatchPicker value={drawing.textColor ?? ''} onChange={(textColor) => patch({ textColor })} aria-label="Text colour" />
        {drawing.textColor !== undefined ? (
          <Button size="sm" variant="ghost" onClick={() => patch({ textColor: undefined })}>
            Reset colour
          </Button>
        ) : null}
      </div>
    </div>
  );
}

/* ---------- Alert ---------- */

const CONDITION_OPTIONS = ALERT_CONDITIONS.map((condition) => ({ value: condition, label: ALERT_CONDITION_LABELS[condition] }));

/**
 * An alert at one of the prices of the drawing (see `alertPrices`), picked from a list when there
 * is more than one. It does not follow the drawing if the drawing is moved later.
 */
function AlertPanel({ prices, symbol, close }: { prices: readonly DrawingPrice[]; symbol: string; close: () => void }) {
  const precision = getSymbol(symbol)?.pricePrecision ?? 2;
  const [choice, setChoice] = useState(0);
  const [condition, setCondition] = useState<AlertCondition>('crossing');
  const [message, setMessage] = useState('');
  const [error, setError] = useState<string | null>(null);
  const price = prices[Math.min(choice, prices.length - 1)].price;
  const create = (): void => {
    const result = useAlertsStore.getState().addAlert({ symbol, condition, price, message, basePrice: getLatestQuote(symbol)?.price ?? null });
    if (!result.ok) {
      setError(result.error);
      return;
    }
    toast({ id: 'drawing-alert', tone: 'success', title: 'Alert set', description: describeAlert({ symbol, condition }, formatPrice(price, precision)) });
    close();
  };
  return (
    <form
      className="k-drawbar__panel"
      aria-label={`New alert on ${symbol}`}
      onSubmit={(event) => {
        event.preventDefault();
        create();
      }}
    >
      <h3 className="k-drawbar__heading">
        Alert at <span className="num">{formatPrice(price, precision)}</span>
      </h3>
      {prices.length > 1 ? (
        <Select
          size="sm"
          label="Price"
          options={prices.map((entry, index) => ({ value: String(index), label: `${entry.label} · ${formatPrice(entry.price, precision)}` }))}
          value={String(choice)}
          onValueChange={(value) => setChoice(Number(value))}
        />
      ) : null}
      <Select size="sm" label="When the price is" options={CONDITION_OPTIONS} value={condition} onValueChange={(value) => setCondition(value as AlertCondition)} />
      <TextField size="sm" label="Message" placeholder="Optional" value={message} maxLength={140} onValueChange={setMessage} onKeyDown={(event) => event.stopPropagation()} />
      {error ? <p className="k-drawbar__error" role="alert">{error}</p> : null}
      <Button size="sm" type="submit" variant="primary">
        Create alert
      </Button>
      <p className="k-drawbar__note">The alert stays at this price if you move the drawing. Alerts are listed under Price alerts.</p>
    </form>
  );
}

/* ---------- More ---------- */

const STACK_ITEMS: readonly { move: StackMove; label: string }[] = [
  { move: 'front', label: 'Bring to front' },
  { move: 'back', label: 'Send to back' },
  { move: 'forward', label: 'Bring forward' },
  { move: 'backward', label: 'Send backward' },
];

function MoreMenu({ drawing, symbol }: { drawing: Drawing; symbol: string }) {
  const drawings = useChartStore(selectDrawings);
  const interval = useChartStore((state) => state.interval);
  const shown = shownIntervals(drawing);
  return (
    <Menu
      label="More"
      placement="bottom-end"
      trigger={
        <Tooltip content="More" describeChild={false}>
          <ToolButton label="More" icon="more" />
        </Tooltip>
      }
    >
      <MenuSubmenu label="Visual order" icon="layers">
        {STACK_ITEMS.map(({ move, label }) => (
          <MenuItem key={move} disabled={!canMoveInStack(drawings, drawing.id, move, interval)} onSelect={() => useChartStore.getState().moveDrawing(symbol, drawing.id, move)}>
            {label}
          </MenuItem>
        ))}
      </MenuSubmenu>
      <MenuSubmenu label="Visibility on intervals">
        {INTERVAL_CHOICES.map(({ interval: choice, label }) => {
          const checked = shown.includes(choice);
          const patch = intervalsPatch(drawing, choice, !checked);
          return (
            <MenuCheckboxItem key={choice} checked={checked} disabled={patch === null} onCheckedChange={() => patch && useChartStore.getState().updateDrawing(symbol, drawing.id, patch)}>
              {label}
            </MenuCheckboxItem>
          );
        })}
      </MenuSubmenu>
      <MenuSeparator />
      <MenuItem icon="clone" onSelect={() => cloneDrawing(drawing)}>
        Clone
      </MenuItem>
      <MenuItem inset shortcut="mod+c" onSelect={() => copyDrawingToClipboard(drawing)}>
        Copy
      </MenuItem>
      <MenuSeparator />
      <MenuItem icon="eye-off" onSelect={() => setDrawingHidden(drawing, true)}>
        Hide
      </MenuItem>
    </Menu>
  );
}

/* ---------- The toolbar ---------- */

/** Props for {@link DrawingToolbarBody}. */
export interface DrawingToolbarBodyProps {
  drawing: Drawing;
  symbol: string;
  /**
   * The editor of what a text tool or a picture shows (its text, emoji, cells, idea, post or
   * picture). It takes the place of the text button, which is for a label.
   */
  content?: ReactNode;
}

/**
 * The toolbar of a selected drawing: templates, colour, text, width, style, settings, alert, lock,
 * delete and a menu with the rest (stacking order, visibility on intervals, clone, copy, hide).
 *
 * The text button gives the drawing a label; a text tool has its own editor there instead. A
 * picture has no colour, line or label of its own, and a drawing that marks no price (a vertical
 * line, a picture) has no alert.
 */
export function DrawingToolbarBody({ drawing, symbol, content }: DrawingToolbarBodyProps) {
  const [settingsOpen, setSettingsOpen] = useState(false);
  const typeLabel = DRAWING_TOOL_META[drawing.type].label;
  const locked = drawing.locked === true;
  // A picture has no colour or line of its own.
  const styled = drawing.type !== 'image';
  const prices = alertPrices(drawing);

  /** The drawing's own style plus `patch`, so untouched properties are not reset to the defaults. */
  const restyle = (patch: Partial<DrawingStyle>): void => {
    useChartStore.getState().setDrawingStyle({ color: drawing.color, lineWidth: drawing.lineWidth, lineStyle: drawing.lineStyle, ...patch });
  };

  return (
    <>
      {styled ? (
        <Popover
          aria-label="Templates"
          placement="bottom-start"
          trigger={
            <Tooltip content="Templates" describeChild={false}>
              <ToolButton label="Templates" icon="templates" />
            </Tooltip>
          }
        >
          {(api) => <TemplatesPanel drawing={drawing} symbol={symbol} close={api.close} />}
        </Popover>
      ) : null}
      {styled ? (
        <Popover
          aria-label="Drawing colour"
          placement="bottom"
          trigger={
            <Tooltip content={`Colour: ${colorName(drawing.color)}`} describeChild={false}>
              <ToolButton label={`Colour: ${colorName(drawing.color)}`} icon="pencil" bar={drawing.color} />
            </Tooltip>
          }
        >
          <div className="k-inspector__palette">
            <ColorSwatchPicker value={drawing.color} onChange={(color) => restyle({ color })} aria-label="Drawing colour" />
          </div>
        </Popover>
      ) : null}
      {takesLabel(drawing.type) ? (
        <Popover
          aria-label="Text"
          placement="bottom"
          trigger={
            <Tooltip content="Text" describeChild={false}>
              <ToolButton label="Text" icon="text-t" bar={drawing.textColor ?? 'var(--text-muted)'} data-active={drawing.text ? '' : undefined} />
            </Tooltip>
          }
        >
          <TextPanel key={`${drawing.id}:${drawing.text ?? ''}`} drawing={drawing} symbol={symbol} />
        </Popover>
      ) : (
        content
      )}
      {styled ? (
        <>
          <Menu
            label="Line width"
            trigger={
              <Tooltip content="Line width" describeChild={false}>
                <ToolButton label={`Line width: ${drawing.lineWidth} px`} className="k-drawbar__btn--wide">
                  <Stroke width={drawing.lineWidth} />
                  <span className="num">{drawing.lineWidth}px</span>
                </ToolButton>
              </Tooltip>
            }
          >
            {LINE_WIDTHS.map((width) => (
              <MenuRadioItem key={width} checked={drawing.lineWidth === width} onSelect={() => restyle({ lineWidth: width })}>
                <span className="k-drawbar__choice">
                  <Stroke width={width} />
                  <span className="num">{width}px</span>
                </span>
              </MenuRadioItem>
            ))}
          </Menu>
          <Menu
            label="Line style"
            trigger={
              <Tooltip content={`Line style: ${LINE_STYLE_LABELS[drawing.lineStyle]}`} describeChild={false}>
                <ToolButton label={`Line style: ${LINE_STYLE_LABELS[drawing.lineStyle]}`} className="k-drawbar__btn--wide">
                  <Stroke style={drawing.lineStyle} />
                </ToolButton>
              </Tooltip>
            }
          >
            {(['solid', 'dashed', 'dotted'] as const).map((style) => (
              <MenuRadioItem key={style} checked={drawing.lineStyle === style} onSelect={() => restyle({ lineStyle: style })}>
                <span className="k-drawbar__choice">
                  <Stroke style={style} />
                  <span>{LINE_STYLE_LABELS[style]}</span>
                </span>
              </MenuRadioItem>
            ))}
          </Menu>
        </>
      ) : null}
      <Tooltip content={`${typeLabel} settings`} describeChild={false}>
        <ToolButton label={`${typeLabel} settings`} icon="hex-settings" onClick={() => setSettingsOpen(true)} />
      </Tooltip>
      {prices.length > 0 ? (
        <Popover
          aria-label="Add alert"
          placement="bottom"
          trigger={
            <Tooltip content="Add alert" describeChild={false}>
              <ToolButton label="Add alert" icon="alarm-plus" />
            </Tooltip>
          }
        >
          {(api) => <AlertPanel prices={prices} symbol={symbol} close={api.close} />}
        </Popover>
      ) : null}
      <IconButton icon={locked ? 'lock' : 'unlock'} label="Lock position" pressed={locked} onClick={() => useChartStore.getState().updateDrawing(symbol, drawing.id, { locked: !locked })} />
      <IconButton icon="trash" label={`Delete ${typeLabel.toLowerCase()}`} onClick={() => useChartStore.getState().removeDrawing(symbol, drawing.id)} />
      <MoreMenu drawing={drawing} symbol={symbol} />
      {/* Mounted only while open, so its fields always start from the drawing as it is now. */}
      {settingsOpen ? <DrawingSettingsDialog open onClose={() => setSettingsOpen(false)} drawing={drawing} symbol={symbol} /> : null}
    </>
  );
}
