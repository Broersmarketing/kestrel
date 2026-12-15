import { useState } from 'react';
import type { Drawing, DrawingStyle, LineStyle, TextAlign } from '../../chart/drawings/types';
import { DRAWING_TOOL_META, MAX_DRAWING_TEXT, TEXT_ALIGNS } from '../../chart/drawings/types';
import { roundToTick } from '../../chart/drawings';
import { getSymbol } from '../../data';
import { useChartStore } from '../../store';
import { Button, Checkbox, ColorSwatchPicker, Dialog, NumberField, SegmentedControl, Switch, Tab, TabList, TabPanel, Tabs, TextField } from '../../ui';
import { INTERVAL_CHOICES, intervalsPatch, shownIntervals } from './lib/drawingActions';
import { STYLE_OPTIONS, WIDTH_OPTIONS } from './strokeOptions';
import './LevelInspector.css';

const ALIGN_OPTIONS = TEXT_ALIGNS.map((align) => ({ value: align, label: align === 'left' ? 'Left' : align === 'center' ? 'Centre' : 'Right' }));

/** Props for {@link LevelSettingsDialog}. */
export interface LevelSettingsDialogProps {
  open: boolean;
  onClose: () => void;
  drawing: Drawing;
  symbol: string;
}

/**
 * Settings of a horizontal level or ray, in three tabs: how it looks (colour, line, text, price
 * label), where it is (its price) and which intervals it is shown on. Every change applies at once
 * and can be undone like any other drawing edit.
 */
export function LevelSettingsDialog({ open, onClose, drawing, symbol }: LevelSettingsDialogProps) {
  const typeLabel = DRAWING_TOOL_META[drawing.type].label;
  const info = getSymbol(symbol);
  const minTick = info?.minTick ?? 0.01;
  const patch = (changes: Partial<Drawing>): void => {
    useChartStore.getState().updateDrawing(symbol, drawing.id, changes);
  };
  const restyle = (changes: Partial<DrawingStyle>): void => {
    useChartStore.getState().setDrawingStyle({ color: drawing.color, lineWidth: drawing.lineWidth, lineStyle: drawing.lineStyle, ...changes });
  };

  const [text, setText] = useState(drawing.text ?? '');
  const [price, setPrice] = useState<number | null>(drawing.points[0].price);
  const commitText = (): void => {
    if (text !== (drawing.text ?? '')) patch({ text: text.slice(0, MAX_DRAWING_TEXT) });
  };
  const commitPrice = (): void => {
    const [first, ...rest] = drawing.points;
    if (price === null || !Number.isFinite(price) || price <= 0) {
      setPrice(first.price);
      return;
    }
    const rounded = roundToTick(price, minTick);
    setPrice(rounded);
    if (rounded !== first.price) patch({ points: [{ ...first, price: rounded }, ...rest] });
  };

  const shown = shownIntervals(drawing);

  return (
    <Dialog
      open={open}
      onClose={onClose}
      title={`${typeLabel} settings`}
      description={symbol}
      size="sm"
      className="k-level-dialog"
      footer={
        <Button variant="primary" onClick={onClose}>
          Done
        </Button>
      }
    >
      <Tabs defaultValue="style">
        <TabList aria-label="Settings sections">
          <Tab value="style">Style</Tab>
          <Tab value="coordinates">Coordinates</Tab>
          <Tab value="visibility">Visibility</Tab>
        </TabList>
        <TabPanel value="style">
          <div className="k-level-dialog__section">
            <div className="k-level__field">
              <span className="k-level__label">Colour</span>
              <ColorSwatchPicker value={drawing.color} onChange={(color) => restyle({ color })} aria-label="Line colour" />
            </div>
            <div className="k-level__field">
              <span className="k-level__label">Width</span>
              <SegmentedControl size="sm" aria-label="Line width" options={WIDTH_OPTIONS} value={String(drawing.lineWidth)} onChange={(value) => restyle({ lineWidth: Number(value) })} />
            </div>
            <div className="k-level__field">
              <span className="k-level__label">Style</span>
              <SegmentedControl<LineStyle> size="sm" aria-label="Line style" options={STYLE_OPTIONS} value={drawing.lineStyle} onChange={(lineStyle) => restyle({ lineStyle })} />
            </div>
            <Switch label="Show the price on the line" checked={drawing.hidePrice !== true} onCheckedChange={(on) => patch({ hidePrice: on ? undefined : true })} />
          </div>
          <div className="k-level-dialog__section">
            <TextField
              label="Text on the line"
              placeholder="Support, target…"
              value={text}
              maxLength={MAX_DRAWING_TEXT}
              onValueChange={setText}
              onBlur={commitText}
              onKeyDown={(event) => {
                if (event.key === 'Enter') commitText();
              }}
            />
            <div className="k-level__field">
              <span className="k-level__label">Position</span>
              <SegmentedControl<TextAlign> size="sm" aria-label="Text position" options={ALIGN_OPTIONS} value={drawing.textAlign ?? 'left'} onChange={(textAlign) => patch({ textAlign: textAlign === 'left' ? undefined : textAlign })} />
            </div>
            <div className="k-level__field">
              <span className="k-level__label">Text colour</span>
              <ColorSwatchPicker value={drawing.textColor ?? ''} onChange={(textColor) => patch({ textColor })} aria-label="Text colour" />
              {drawing.textColor !== undefined ? (
                <Button size="sm" variant="ghost" onClick={() => patch({ textColor: undefined })}>
                  Reset
                </Button>
              ) : null}
            </div>
          </div>
        </TabPanel>
        <TabPanel value="coordinates">
          <div className="k-level-dialog__section">
            <NumberField
              label="Price"
              value={price}
              step={minTick}
              precision={info?.pricePrecision}
              min={minTick}
              disabled={drawing.locked === true}
              hint={drawing.locked === true ? 'Unlock the line to move it.' : `Prices snap to ${minTick}.`}
              onChange={setPrice}
              onBlur={commitPrice}
              onKeyDown={(event) => {
                if (event.key === 'Enter') commitPrice();
              }}
            />
          </div>
        </TabPanel>
        <TabPanel value="visibility">
          <fieldset className="k-level-dialog__section k-level-dialog__intervals">
            <legend className="k-level__label">Show on these intervals</legend>
            {INTERVAL_CHOICES.map(({ interval, label }) => {
              const checked = shown.includes(interval);
              const change = intervalsPatch(drawing, interval, !checked);
              return <Checkbox key={interval} label={label} checked={checked} disabled={change === null} onCheckedChange={() => change && patch(change)} />;
            })}
            <p className="k-level__note">It is always shown on at least one interval. To hide it everywhere, use Hide in the More menu.</p>
          </fieldset>
        </TabPanel>
      </Tabs>
    </Dialog>
  );
}
