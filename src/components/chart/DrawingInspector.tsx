import { useState } from 'react';
import type { CSSProperties } from 'react';
import { DRAWING_TOOL_META, MAX_DRAWING_TEXT } from '../../chart/drawings/types';
import type { Drawing, DrawingStyle, LineStyle } from '../../chart/drawings/types';
import { LINE_STYLES, MAX_LINE_WIDTH, MIN_LINE_WIDTH, selectSelectedDrawing, useChartStore } from '../../store';
import type { SegmentOption } from '../../ui';
import { ColorSwatchPicker, Icon, IconButton, Popover, SegmentedControl, Tooltip, colorName } from '../../ui';
import { IdeaEditor, ImageEditor, PostEditor, TableEditor } from './DrawingEditors';
import { TOOL_ICONS } from './lib/drawingCommands';
import { useChartView } from './viewStore';
import './DrawingInspector.css';

const LINE_STYLE_LABELS: Record<LineStyle, string> = { solid: 'Solid', dashed: 'Dashed', dotted: 'Dotted' };

const WIDTH_OPTIONS: SegmentOption[] = Array.from({ length: MAX_LINE_WIDTH - MIN_LINE_WIDTH + 1 }, (_, index) => {
  const width = MIN_LINE_WIDTH + index;
  return {
    value: String(width),
    ariaLabel: `${width} ${width === 1 ? 'pixel' : 'pixels'}`,
    label: <span className="k-inspector__stroke" style={{ '--k-stroke': `${width}px` } as CSSProperties} aria-hidden="true" />,
  };
});

const STYLE_OPTIONS: SegmentOption<LineStyle>[] = LINE_STYLES.map((style) => ({
  value: style,
  ariaLabel: LINE_STYLE_LABELS[style],
  label: <span className="k-inspector__stroke" data-style={style} aria-hidden="true" />,
}));

/** Emoji offered by the emoji tool. */
const EMOJI = ['🚀', '📈', '📉', '💰', '🔥', '⚠️', '✅', '❌', '⭐', '🎯', '🐂', '🐻', '💎', '🙂', '😱', '🤔', '👀', '🏁', '📌', '💡'];

/**
 * The text of a text tool. Edits are committed on Enter or when the field loses focus, so typing
 * a word is one undo step; Escape puts the stored text back.
 */
function TextEditor({ drawing, symbol }: { drawing: Drawing; symbol: string }) {
  const stored = drawing.text ?? '';
  const [value, setValue] = useState(stored);
  const commit = (): void => {
    if (value !== stored) useChartStore.getState().updateDrawing(symbol, drawing.id, { text: value.slice(0, MAX_DRAWING_TEXT) });
  };
  return (
    <input
      className="k-inspector__text"
      type="text"
      aria-label="Text"
      value={value}
      maxLength={MAX_DRAWING_TEXT}
      onChange={(event) => setValue(event.target.value)}
      onBlur={commit}
      onKeyDown={(event) => {
        event.stopPropagation();
        if (event.key === 'Enter') commit();
        if (event.key === 'Escape') setValue(stored);
      }}
    />
  );
}

/** Props for {@link DrawingInspector}. */
export interface DrawingInspectorProps {
  /**
   * 'float' sits inside the plot (top-right, or bottom-left of the price pane when `dock` is
   * 'bottom'); 'docked' is a normal-flow strip for phones, placed above the range bar.
   */
  variant: 'float' | 'docked';
  /** Which edge of the price pane a floating inspector keeps to. Default 'top'. */
  dock?: 'top' | 'bottom';
}

/**
 * Small toolbar for the selected drawing: its text or content (a table's cells, an idea, a
 * post's link, an image's picture), colour, line width (1-4 px), line style, lock and delete.
 * Rendered only while a drawing is selected and drawings are visible. Style changes also become
 * the style of the next new drawing, and every edit is undoable.
 */
export function DrawingInspector({ variant, dock = 'top' }: DrawingInspectorProps) {
  const drawing = useChartStore(selectSelectedDrawing);
  const visible = useChartStore((state) => state.drawingsVisible);
  const layout = useChartView((state) => state.layout);
  if (!drawing || !visible) return null;

  const symbol = useChartStore.getState().symbol;
  const typeLabel = DRAWING_TOOL_META[drawing.type].label;
  const locked = drawing.locked === true;

  /** The selected drawing's own style plus `patch`, so untouched properties are not reset to the defaults. */
  const restyle = (patch: Partial<DrawingStyle>): void => {
    useChartStore.getState().setDrawingStyle({ color: drawing.color, lineWidth: drawing.lineWidth, lineStyle: drawing.lineStyle, ...patch });
  };

  const pricePane = layout?.panes[0];
  // Physical offsets on purpose: they mirror the canvas geometry (price axis on the right).
  const position: CSSProperties | undefined =
    variant === 'docked' || !layout || !pricePane
      ? undefined
      : dock === 'top'
        ? { top: pricePane.top + 40, right: layout.priceAxisWidth + 8 }
        : { top: pricePane.top + pricePane.height - 8, left: 8, transform: 'translateY(-100%)' };

  return (
    <div
      className="k-inspector"
      role="toolbar"
      aria-label={`Selected drawing: ${typeLabel}`}
      data-variant={variant}
      style={position}
    >
      <span className="k-inspector__type">
        <Icon name={TOOL_ICONS[drawing.type]} size={14} />
        <span className="k-inspector__type-label">{typeLabel}</span>
      </span>
      {drawing.type === 'emoji' ? (
        <Popover
          aria-label="Choose an emoji"
          placement="bottom"
          trigger={
            <button type="button" className="k-inspector__emoji" aria-label={`Emoji: ${drawing.text ?? ''}`}>
              {drawing.text}
            </button>
          }
        >
          {(api) => (
            <div className="k-inspector__emoji-grid">
              {EMOJI.map((emoji) => (
                <button
                  key={emoji}
                  type="button"
                  className="k-inspector__emoji"
                  aria-pressed={drawing.text === emoji}
                  onClick={() => {
                    useChartStore.getState().updateDrawing(symbol, drawing.id, { text: emoji });
                    api.close();
                  }}
                >
                  {emoji}
                </button>
              ))}
            </div>
          )}
        </Popover>
      ) : drawing.type === 'table' ? (
        <TableEditor drawing={drawing} symbol={symbol} />
      ) : drawing.type === 'idea' ? (
        <IdeaEditor drawing={drawing} symbol={symbol} />
      ) : drawing.type === 'post' ? (
        <PostEditor key={`${drawing.id}:${drawing.link ?? ''}`} drawing={drawing} symbol={symbol} />
      ) : drawing.type === 'image' ? (
        <ImageEditor drawing={drawing} symbol={symbol} />
      ) : DRAWING_TOOL_META[drawing.type].text !== undefined ? (
        <TextEditor key={`${drawing.id}:${drawing.text ?? ''}`} drawing={drawing} symbol={symbol} />
      ) : null}
      {/* A picture has no colour or line of its own. */}
      {drawing.type === 'image' ? null : (
        <>
          <Popover
            aria-label="Drawing colour"
            placement="bottom"
            trigger={
              <Tooltip content={`Colour: ${colorName(drawing.color)}`} describeChild={false}>
                <button type="button" className="k-inspector__color" aria-label={`Colour: ${colorName(drawing.color)}`}>
                  <span className="k-inspector__swatch" style={{ '--k-swatch': drawing.color } as CSSProperties} aria-hidden="true" />
                </button>
              </Tooltip>
            }
          >
            <div className="k-inspector__palette">
              <ColorSwatchPicker value={drawing.color} onChange={(color) => restyle({ color })} aria-label="Drawing colour" />
            </div>
          </Popover>
          <SegmentedControl
            size="sm"
            aria-label="Line width"
            options={WIDTH_OPTIONS}
            value={String(drawing.lineWidth)}
            onChange={(value) => restyle({ lineWidth: Number(value) })}
          />
          <SegmentedControl
            size="sm"
            aria-label="Line style"
            options={STYLE_OPTIONS}
            value={drawing.lineStyle}
            onChange={(lineStyle) => restyle({ lineStyle })}
          />
        </>
      )}
      <IconButton
        icon={locked ? 'lock' : 'unlock'}
        label="Lock position"
        pressed={locked}
        onClick={() => useChartStore.getState().updateDrawing(symbol, drawing.id, { locked: !locked })}
      />
      <IconButton icon="trash" label={`Delete ${typeLabel.toLowerCase()}`} onClick={() => useChartStore.getState().removeDrawing(symbol, drawing.id)} />
    </div>
  );
}
