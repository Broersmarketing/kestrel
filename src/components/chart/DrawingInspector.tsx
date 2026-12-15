import { useRef, useState } from 'react';
import type { CSSProperties, KeyboardEvent } from 'react';
import { DRAWING_TOOL_META, MAX_DRAWING_TEXT, isDrawingShown, isTextTool } from '../../chart/drawings/types';
import type { Drawing } from '../../chart/drawings/types';
import { selectSelectedDrawing, useChartStore, useToolsStore } from '../../store';
import { Icon, Popover } from '../../ui';
import { IdeaEditor, ImageEditor, PostEditor, TableEditor } from './DrawingEditors';
import { DrawingToolbarBody } from './DrawingToolbar';
import { useDraggableBar } from './hooks/useDraggableBar';
import { useChartView } from './viewStore';
import './DrawingInspector.css';

/** Arrow-key step when moving the toolbar from the keyboard (Shift = 5x). */
const KEY_STEP = 16;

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

/**
 * The editor of what a text tool or a picture shows: its text, emoji, cells, idea, post or picture.
 * Null for any other drawing.
 */
function ContentEditor({ drawing, symbol }: { drawing: Drawing; symbol: string }) {
  switch (drawing.type) {
    case 'emoji':
      return (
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
      );
    case 'table':
      return <TableEditor drawing={drawing} symbol={symbol} />;
    case 'idea':
      return <IdeaEditor drawing={drawing} symbol={symbol} />;
    case 'post':
      return <PostEditor key={`${drawing.id}:${drawing.link ?? ''}`} drawing={drawing} symbol={symbol} />;
    case 'image':
      return <ImageEditor drawing={drawing} symbol={symbol} />;
    default:
      return isTextTool(drawing.type) ? <TextEditor key={`${drawing.id}:${drawing.text ?? ''}`} drawing={drawing} symbol={symbol} /> : null;
  }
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
 * Small toolbar for the selected drawing, the same for every tool (see `DrawingToolbarBody`): a text
 * tool or a picture also edits what it shows there. Floating, it can be dragged by its grip.
 * Rendered only while a drawing is selected and drawings are visible. Style changes also become
 * the style of the next new drawing, and every edit is undoable.
 */
export function DrawingInspector({ variant, dock = 'top' }: DrawingInspectorProps) {
  const drawing = useChartStore(selectSelectedDrawing);
  const visible = useChartStore((state) => state.drawingsVisible);
  const interval = useChartStore((state) => state.interval);
  const layout = useChartView((state) => state.layout);
  const saved = useToolsStore((state) => state.drawingToolbarPosition);
  const ref = useRef<HTMLDivElement | null>(null);
  const floating = variant === 'float';
  const { position: placed, dragging, gripProps, moveBy } = useDraggableBar({
    ref,
    saved: floating ? saved : null,
    save: (next) => useToolsStore.getState().setDrawingToolbarPosition(next),
    // Each kind of drawing has a toolbar of its own width.
    sizeKey: drawing?.type,
  });
  // A drawing that is not on the chart (hidden, or not shown on this interval) has nothing to select.
  if (!drawing || !visible || !isDrawingShown(drawing, interval)) return null;

  const symbol = useChartStore.getState().symbol;
  const typeLabel = DRAWING_TOOL_META[drawing.type].label;

  const pricePane = layout?.panes[0];
  // Physical offsets on purpose: they mirror the canvas geometry (price axis on the right).
  // Once the user has moved the toolbar it stays where they put it.
  const position: CSSProperties | undefined =
    variant === 'docked'
      ? undefined
      : placed
        ? { top: placed.y, left: placed.x }
        : !layout || !pricePane
          ? undefined
          : dock === 'top'
            ? { top: pricePane.top + 40, right: layout.priceAxisWidth + 8 }
            : { top: pricePane.top + pricePane.height - 8, left: 8, transform: 'translateY(-100%)' };

  const onGripKey = (event: KeyboardEvent<HTMLButtonElement>): void => {
    const step = event.shiftKey ? KEY_STEP * 5 : KEY_STEP;
    const moves: Record<string, [number, number]> = { ArrowUp: [0, -step], ArrowDown: [0, step], ArrowLeft: [-step, 0], ArrowRight: [step, 0] };
    const move = moves[event.key];
    if (!move) return;
    event.preventDefault();
    event.stopPropagation();
    moveBy(move[0], move[1]);
  };

  return (
    <div
      ref={ref}
      className="k-inspector"
      role="toolbar"
      aria-label={`Selected drawing: ${typeLabel}`}
      data-variant={variant}
      data-dragging={dragging ? '' : undefined}
      style={position}
    >
      {floating ? (
        <button
          type="button"
          className="k-inspector__grip"
          aria-label="Move drawing toolbar (drag, or the arrow keys). Double-click to put it back"
          title="Drag to move"
          {...gripProps}
          onKeyDown={onGripKey}
        >
          <Icon name="grip" size={16} />
        </button>
      ) : null}
      <DrawingToolbarBody key={drawing.id} drawing={drawing} symbol={symbol} content={<ContentEditor drawing={drawing} symbol={symbol} />} />
    </div>
  );
}
