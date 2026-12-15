import { useState } from 'react';
import type { Drawing, DrawingStyle, LineStyle, TextAlign } from '../../chart/drawings/types';
import { DRAWING_TOOL_META, MAX_DRAWING_TEXT, TEXT_ALIGNS, isLevelType, takesLabel } from '../../chart/drawings/types';
import { isDegenerate } from '../../chart/drawings/edit';
import { roundToTick } from '../../chart/drawings';
import { getSymbol } from '../../data';
import { useChartStore } from '../../store';
import { Button, Checkbox, ColorSwatchPicker, Dialog, NumberField, SegmentedControl, Switch, Tab, TabList, TabPanel, Tabs, TextField } from '../../ui';
import { INTERVAL_CHOICES, intervalsPatch, shownIntervals } from './lib/drawingActions';
import { pointPrices } from './lib/drawingPrices';
import { STYLE_OPTIONS, WIDTH_OPTIONS } from './strokeOptions';
import './DrawingToolbar.css';

const ALIGN_OPTIONS = TEXT_ALIGNS.map((align) => ({ value: align, label: align === 'left' ? 'Left' : align === 'center' ? 'Centre' : 'Right' }));

/** Props for {@link DrawingSettingsDialog}. */
export interface DrawingSettingsDialogProps {
  open: boolean;
  onClose: () => void;
  drawing: Drawing;
  symbol: string;
}

interface PriceFieldProps {
  label: string;
  value: number;
  minTick: number;
  precision?: number;
  disabled: boolean;
  /** Moves the point to `price`; false when the drawing cannot take it (the field then shows the price it had). */
  onCommit: (price: number) => boolean;
}

/**
 * The price of one point. It is stored on Enter or when the field is left, rounded to the tick; an
 * empty or invalid entry, or one the drawing cannot take, puts the price it had back.
 */
function PriceField({ label, value, minTick, precision, disabled, onCommit }: PriceFieldProps) {
  const [price, setPrice] = useState<number | null>(value);
  const [error, setError] = useState<string | null>(null);
  const commit = (): void => {
    if (price === null || !Number.isFinite(price) || price <= 0) {
      setPrice(value);
      return;
    }
    const rounded = roundToTick(price, minTick);
    if (rounded === value) {
      setPrice(value);
      return;
    }
    if (onCommit(rounded)) {
      setPrice(rounded);
      setError(null);
    } else {
      setPrice(value);
      setError('At that price the drawing would have nothing to show.');
    }
  };
  return (
    <NumberField
      label={label}
      value={price}
      step={minTick}
      precision={precision}
      min={minTick}
      disabled={disabled}
      error={error ?? undefined}
      onChange={(next) => {
        setPrice(next);
        setError(null);
      }}
      onBlur={commit}
      onKeyDown={(event) => {
        if (event.key === 'Enter') commit();
      }}
    />
  );
}

/**
 * Settings of a drawing, in up to three tabs: how it looks (colour, line, its label, and a level's
 * price label), where it is (the price of each of its points) and which intervals it is shown on.
 * A tab with nothing to set for the drawing is left out. Every change applies at once and can be
 * undone like any other drawing edit.
 */
export function DrawingSettingsDialog({ open, onClose, drawing, symbol }: DrawingSettingsDialogProps) {
  const typeLabel = DRAWING_TOOL_META[drawing.type].label;
  const info = getSymbol(symbol);
  const minTick = info?.minTick ?? 0.01;
  const locked = drawing.locked === true;
  // A picture has no colour or line of its own.
  const styled = drawing.type !== 'image';
  const labelled = takesLabel(drawing.type);
  const level = isLevelType(drawing.type);
  const prices = pointPrices(drawing);
  const firstTab = styled || labelled ? 'style' : prices.length > 0 ? 'coordinates' : 'visibility';

  const patch = (changes: Partial<Drawing>): void => {
    useChartStore.getState().updateDrawing(symbol, drawing.id, changes);
  };
  const restyle = (changes: Partial<DrawingStyle>): void => {
    useChartStore.getState().setDrawingStyle({ color: drawing.color, lineWidth: drawing.lineWidth, lineStyle: drawing.lineStyle, ...changes });
  };
  /** Moves point `index` to `price`, unless that would leave the drawing with nothing to show. */
  const movePoint = (index: number, price: number): boolean => {
    const points = drawing.points.map((point, i) => (i === index ? { ...point, price } : point));
    if (isDegenerate(drawing.type, points)) return false;
    return useChartStore.getState().updateDrawing(symbol, drawing.id, { points }).ok;
  };

  const [text, setText] = useState(drawing.text ?? '');
  const commitText = (): void => {
    if (text !== (drawing.text ?? '')) patch({ text: text.slice(0, MAX_DRAWING_TEXT) });
  };

  const shown = shownIntervals(drawing);

  return (
    <Dialog
      open={open}
      onClose={onClose}
      title={`${typeLabel} settings`}
      description={symbol}
      size="sm"
      className="k-drawing-dialog"
      footer={
        <Button variant="primary" onClick={onClose}>
          Done
        </Button>
      }
    >
      <Tabs defaultValue={firstTab}>
        <TabList aria-label="Settings sections">
          {styled || labelled ? <Tab value="style">Style</Tab> : null}
          {prices.length > 0 ? <Tab value="coordinates">Coordinates</Tab> : null}
          <Tab value="visibility">Visibility</Tab>
        </TabList>
        {styled || labelled ? (
          <TabPanel value="style">
            {styled ? (
              <div className="k-drawing-dialog__section">
                <div className="k-drawbar__field">
                  <span className="k-drawbar__label">Colour</span>
                  <ColorSwatchPicker value={drawing.color} onChange={(color) => restyle({ color })} aria-label="Drawing colour" />
                </div>
                <div className="k-drawbar__field">
                  <span className="k-drawbar__label">Width</span>
                  <SegmentedControl size="sm" aria-label="Line width" options={WIDTH_OPTIONS} value={String(drawing.lineWidth)} onChange={(value) => restyle({ lineWidth: Number(value) })} />
                </div>
                <div className="k-drawbar__field">
                  <span className="k-drawbar__label">Style</span>
                  <SegmentedControl<LineStyle> size="sm" aria-label="Line style" options={STYLE_OPTIONS} value={drawing.lineStyle} onChange={(lineStyle) => restyle({ lineStyle })} />
                </div>
                {level ? <Switch label="Show the price on the line" checked={drawing.hidePrice !== true} onCheckedChange={(on) => patch({ hidePrice: on ? undefined : true })} /> : null}
              </div>
            ) : null}
            {labelled ? (
              <div className="k-drawing-dialog__section">
                <TextField
                  label="Text"
                  placeholder="Support, target, breakout…"
                  value={text}
                  maxLength={MAX_DRAWING_TEXT}
                  onValueChange={setText}
                  onBlur={commitText}
                  onKeyDown={(event) => {
                    if (event.key === 'Enter') commitText();
                  }}
                />
                <div className="k-drawbar__field">
                  <span className="k-drawbar__label">Position</span>
                  <SegmentedControl<TextAlign> size="sm" aria-label="Text position" options={ALIGN_OPTIONS} value={drawing.textAlign ?? 'left'} onChange={(textAlign) => patch({ textAlign: textAlign === 'left' ? undefined : textAlign })} />
                </div>
                <div className="k-drawbar__field">
                  <span className="k-drawbar__label">Text colour</span>
                  <ColorSwatchPicker value={drawing.textColor ?? ''} onChange={(textColor) => patch({ textColor })} aria-label="Text colour" />
                  {drawing.textColor !== undefined ? (
                    <Button size="sm" variant="ghost" onClick={() => patch({ textColor: undefined })}>
                      Reset
                    </Button>
                  ) : null}
                </div>
              </div>
            ) : null}
          </TabPanel>
        ) : null}
        {prices.length > 0 ? (
          <TabPanel value="coordinates">
            <div className="k-drawing-dialog__section">
              {prices.map((entry, index) => (
                <PriceField
                  key={index}
                  label={entry.label}
                  value={entry.price}
                  minTick={minTick}
                  precision={info?.pricePrecision}
                  disabled={locked}
                  onCommit={(price) => movePoint(index, price)}
                />
              ))}
              <p className="k-drawbar__note">{locked ? 'Unlock the drawing to move it.' : `Prices snap to ${minTick}.`}</p>
            </div>
          </TabPanel>
        ) : null}
        <TabPanel value="visibility">
          <fieldset className="k-drawing-dialog__section k-drawing-dialog__intervals">
            <legend className="k-drawbar__label">Show on these intervals</legend>
            {INTERVAL_CHOICES.map(({ interval, label }) => {
              const checked = shown.includes(interval);
              const change = intervalsPatch(drawing, interval, !checked);
              return <Checkbox key={interval} label={label} checked={checked} disabled={change === null} onCheckedChange={() => change && patch(change)} />;
            })}
            <p className="k-drawbar__note">It is always shown on at least one interval. To hide it everywhere, use Hide in the More menu.</p>
          </fieldset>
        </TabPanel>
      </Tabs>
    </Dialog>
  );
}
