import { useState } from 'react';
import type { ButtonHTMLAttributes, CSSProperties, ReactNode, Ref } from 'react';
import { canMoveInStack } from '../../chart/drawings/edit';
import type { StackMove } from '../../chart/drawings/edit';
import type { Drawing, DrawingStyle, LineStyle, TextAlign } from '../../chart/drawings/types';
import { DRAWING_TOOL_META, MAX_DRAWING_TEXT, TEXT_ALIGNS } from '../../chart/drawings/types';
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
import { LevelSettingsDialog } from './LevelSettingsDialog';
import { INTERVAL_CHOICES, cloneDrawing, copyDrawingToClipboard, intervalsPatch, setDrawingHidden, shownIntervals } from './lib/drawingActions';
import { LINE_STYLE_LABELS, LINE_WIDTHS } from './strokeOptions';
import './LevelInspector.css';

interface ToolButtonProps extends Omit<ButtonHTMLAttributes<HTMLButtonElement>, 'children' | 'aria-label'> {
  label: string;
  icon?: IconName;
  /** A colour shown as a bar under the icon. */
  bar?: string;
  children?: ReactNode;
  ref?: Ref<HTMLButtonElement>;
}

/** A button of the level toolbar. Forwards its ref and props, so a Popover, Menu or Tooltip can wrap it. */
function ToolButton({ label, icon, bar, children, className, ref, ...rest }: ToolButtonProps) {
  return (
    <button type="button" ref={ref} className={className ? `k-level__btn ${className}` : 'k-level__btn'} aria-label={label} {...rest}>
      {icon ? <Icon name={icon} /> : null}
      {children}
      {bar ? <span className="k-level__bar" style={{ '--k-bar': bar } as CSSProperties} aria-hidden="true" /> : null}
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
    <div className="k-level__panel k-level__templates">
      <h3 className="k-level__heading">Templates</h3>
      {templates.length === 0 ? (
        <p className="k-level__note">No templates for the {typeLabel} yet. Save how this one looks to use it again.</p>
      ) : (
        <ul className="k-level__list" aria-label={`Templates of the ${typeLabel}`}>
          {templates.map((template) => (
            <li key={template.id} className="k-level__row">
              <button
                type="button"
                className="k-level__apply"
                onClick={() => {
                  useChartStore.getState().updateDrawing(symbol, drawing.id, lookPatch(template.look));
                  close();
                }}
              >
                <span className="k-level__sample" style={{ '--k-swatch': template.look.color } as CSSProperties} aria-hidden="true" />
                <span className="k-level__name">{template.name}</span>
                <Stroke width={template.look.lineWidth} style={template.look.lineStyle} />
              </button>
              <IconButton size="sm" icon="trash" label={`Delete template ${template.name}`} onClick={() => useDrawingTemplatesStore.getState().removeTemplate(template.id)} />
            </li>
          ))}
        </ul>
      )}
      <form
        className="k-level__form"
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

/* ---------- Text on the line ---------- */

const ALIGN_OPTIONS = TEXT_ALIGNS.map((align) => ({ value: align, label: align === 'left' ? 'Left' : align === 'center' ? 'Centre' : 'Right' }));

/** Text of the line, and where it sits and how it is coloured. Typing is committed on Enter or blur, as one undo step. */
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
    <div className="k-level__panel">
      <TextField
        size="sm"
        label="Text on the line"
        placeholder="Support, target…"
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
      <div className="k-level__field">
        <span className="k-level__label">Position</span>
        <SegmentedControl<TextAlign> size="sm" aria-label="Text position" options={ALIGN_OPTIONS} value={drawing.textAlign ?? 'left'} onChange={(textAlign) => patch({ textAlign: textAlign === 'left' ? undefined : textAlign })} />
      </div>
      <div className="k-level__field">
        <span className="k-level__label">Colour</span>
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

/** An alert at the price of the line. It does not follow the line if the line is moved later. */
function AlertPanel({ drawing, symbol, close }: { drawing: Drawing; symbol: string; close: () => void }) {
  const price = drawing.points[0].price;
  const precision = getSymbol(symbol)?.pricePrecision ?? 2;
  const [condition, setCondition] = useState<AlertCondition>('crossing');
  const [message, setMessage] = useState('');
  const [error, setError] = useState<string | null>(null);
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
      className="k-level__panel"
      aria-label={`New alert on ${symbol}`}
      onSubmit={(event) => {
        event.preventDefault();
        create();
      }}
    >
      <h3 className="k-level__heading">
        Alert at <span className="num">{formatPrice(price, precision)}</span>
      </h3>
      <Select size="sm" label="When the price is" options={CONDITION_OPTIONS} value={condition} onValueChange={(value) => setCondition(value as AlertCondition)} />
      <TextField size="sm" label="Message" placeholder="Optional" value={message} maxLength={140} onValueChange={setMessage} onKeyDown={(event) => event.stopPropagation()} />
      {error ? <p className="k-level__error" role="alert">{error}</p> : null}
      <Button size="sm" type="submit" variant="primary">
        Create alert
      </Button>
      <p className="k-level__note">The alert stays at this price if you move the line. Alerts are listed under Price alerts.</p>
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

/**
 * The toolbar of a horizontal level or ray: templates, colour, text on the line, width, style, settings,
 * alert, lock, delete and a menu with the rest (stacking order, visibility on intervals, clone, copy, hide).
 */
export function LevelInspectorBody({ drawing, symbol }: { drawing: Drawing; symbol: string }) {
  const [settingsOpen, setSettingsOpen] = useState(false);
  const typeLabel = DRAWING_TOOL_META[drawing.type].label;
  const locked = drawing.locked === true;

  /** The drawing's own style plus `patch`, so untouched properties are not reset to the defaults. */
  const restyle = (patch: Partial<DrawingStyle>): void => {
    useChartStore.getState().setDrawingStyle({ color: drawing.color, lineWidth: drawing.lineWidth, lineStyle: drawing.lineStyle, ...patch });
  };

  return (
    <>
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
      <Popover
        aria-label="Line colour"
        placement="bottom"
        trigger={
          <Tooltip content={`Colour: ${colorName(drawing.color)}`} describeChild={false}>
            <ToolButton label={`Colour: ${colorName(drawing.color)}`} icon="pencil" bar={drawing.color} />
          </Tooltip>
        }
      >
        <div className="k-inspector__palette">
          <ColorSwatchPicker value={drawing.color} onChange={(color) => restyle({ color })} aria-label="Line colour" />
        </div>
      </Popover>
      <Popover
        aria-label="Text on the line"
        placement="bottom"
        trigger={
          <Tooltip content="Text" describeChild={false}>
            <ToolButton label="Text" icon="text-t" bar={drawing.textColor ?? 'var(--text-muted)'} data-active={drawing.text ? '' : undefined} />
          </Tooltip>
        }
      >
        <TextPanel key={`${drawing.id}:${drawing.text ?? ''}`} drawing={drawing} symbol={symbol} />
      </Popover>
      <Menu
        label="Line width"
        trigger={
          <Tooltip content="Line width" describeChild={false}>
            <ToolButton label={`Line width: ${drawing.lineWidth} px`} className="k-level__btn--wide">
              <Stroke width={drawing.lineWidth} />
              <span className="num">{drawing.lineWidth}px</span>
            </ToolButton>
          </Tooltip>
        }
      >
        {LINE_WIDTHS.map((width) => (
          <MenuRadioItem key={width} checked={drawing.lineWidth === width} onSelect={() => restyle({ lineWidth: width })}>
            <span className="k-level__choice">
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
            <ToolButton label={`Line style: ${LINE_STYLE_LABELS[drawing.lineStyle]}`} className="k-level__btn--wide">
              <Stroke style={drawing.lineStyle} />
            </ToolButton>
          </Tooltip>
        }
      >
        {(['solid', 'dashed', 'dotted'] as const).map((style) => (
          <MenuRadioItem key={style} checked={drawing.lineStyle === style} onSelect={() => restyle({ lineStyle: style })}>
            <span className="k-level__choice">
              <Stroke style={style} />
              <span>{LINE_STYLE_LABELS[style]}</span>
            </span>
          </MenuRadioItem>
        ))}
      </Menu>
      <Tooltip content={`${typeLabel} settings`} describeChild={false}>
        <ToolButton label={`${typeLabel} settings`} icon="hex-settings" onClick={() => setSettingsOpen(true)} />
      </Tooltip>
      <Popover
        aria-label="Add alert"
        placement="bottom"
        trigger={
          <Tooltip content="Add alert" describeChild={false}>
            <ToolButton label="Add alert" icon="alarm-plus" />
          </Tooltip>
        }
      >
        {(api) => <AlertPanel drawing={drawing} symbol={symbol} close={api.close} />}
      </Popover>
      <IconButton icon={locked ? 'lock' : 'unlock'} label="Lock position" pressed={locked} onClick={() => useChartStore.getState().updateDrawing(symbol, drawing.id, { locked: !locked })} />
      <IconButton icon="trash" label={`Delete ${typeLabel.toLowerCase()}`} onClick={() => useChartStore.getState().removeDrawing(symbol, drawing.id)} />
      <MoreMenu drawing={drawing} symbol={symbol} />
      {/* Mounted only while open, so its fields always start from the drawing as it is now. */}
      {settingsOpen ? <LevelSettingsDialog open onClose={() => setSettingsOpen(false)} drawing={drawing} symbol={symbol} /> : null}
    </>
  );
}
