/**
 * The inspector's editors for the tools that hold more than a line of text: a table's cells, an
 * idea's title and body, a post's link and an image's picture and size. Each commits through the
 * chart store, so every edit is one undo step.
 */
import { useEffect, useRef, useState } from 'react';
import type { KeyboardEvent } from 'react';
import { parsePostLink } from '../../chart/drawings/post';
import { tableCells, tableFits, tableText } from '../../chart/drawings/table';
import { contentOf } from '../../chart/drawings/tools';
import { DEFAULT_IMAGE_SIZE, MAX_DRAWING_TEXT, MAX_TABLE_COLUMNS, MAX_TABLE_ROWS } from '../../chart/drawings/types';
import type { Drawing } from '../../chart/drawings/types';
import { keepPicture, pictureData, useChartStore } from '../../store';
import type { SegmentOption } from '../../ui';
import { Button, IconButton, Popover, SegmentedControl, toast } from '../../ui';
import { IMAGE_ACCEPT, ImageImportError, importImage } from './lib/imageImport';
import { fetchPost, postText } from './lib/postEmbed';

/** Props shared by the editors: the selected drawing and the symbol it is on. */
export interface DrawingEditorProps {
  drawing: Drawing;
  symbol: string;
}

/**
 * Keeps the keys typed in a popover's field away from the chart around it (where Delete removes
 * the selected drawing and arrows move it), but lets the popover have Escape and Tab: it closes
 * on the first and when the second leaves it.
 */
function keepTyping(event: KeyboardEvent<HTMLElement>): void {
  if (event.key !== 'Escape' && event.key !== 'Tab') event.stopPropagation();
}

/**
 * Runs the latest `save` when the component goes away. A popover closes on a press outside it,
 * and its fields are then removed before they can lose focus; not every browser reports a blur
 * for a removed field, so what was being typed would be lost without this.
 */
function useSaveOnClose(save: () => void): void {
  const latest = useRef(save);
  useEffect(() => {
    latest.current = save;
  });
  useEffect(() => () => latest.current(), []);
}

/* -------------------------------------------------------------------- table */

function TableGrid({ drawing, symbol }: DrawingEditorProps) {
  const source = contentOf(drawing);
  const [loaded, setLoaded] = useState(source);
  const [cells, setCells] = useState(() => tableCells(source));
  /** Whether a cell was typed in since the cells were last stored. */
  const typed = useRef(false);
  // The stored table changed (an edit of this grid was stored, or undo put an older one back):
  // show it, without remounting the cells, so that the cell being typed in keeps the focus.
  if (source !== loaded) {
    setLoaded(source);
    setCells(tableCells(source));
  }
  const rows = cells.length;
  const columns = cells[0].length;

  /** Stores the cells if they changed and still fit; otherwise says why not. */
  const commit = (next: string[][]): boolean => {
    if (!tableFits(next)) {
      toast({ id: 'chart-table-full', tone: 'warn', title: 'The table is full', description: `A table holds up to ${MAX_DRAWING_TEXT} characters.` });
      return false;
    }
    typed.current = false;
    const text = tableText(next);
    if (text !== (drawing.text ?? '')) useChartStore.getState().updateDrawing(symbol, drawing.id, { text });
    return true;
  };
  useSaveOnClose(() => {
    if (typed.current) commit(cells);
  });
  /** A change to the table's shape is stored at once. */
  const reshape = (next: string[][]): void => {
    if (commit(next)) setCells(next);
  };

  return (
    <div className="k-table-editor">
      <div className="k-table-editor__grid" role="grid" aria-label="Table cells" style={{ gridTemplateColumns: `repeat(${columns}, minmax(72px, 1fr))` }}>
        {cells.map((row, r) =>
          row.map((cell, c) => (
            <input
              // Cells are identified by position: the grid has no other identity.
              key={`${r}:${c}`}
              className="k-table-editor__cell"
              data-header={r === 0 ? '' : undefined}
              type="text"
              aria-label={r === 0 ? `Heading of column ${c + 1}` : `Row ${r + 1}, column ${c + 1}`}
              value={cell}
              maxLength={60}
              onChange={(event) => {
                typed.current = true;
                setCells(cells.map((line, y) => line.map((value, x) => (y === r && x === c ? event.target.value : value))));
              }}
              onBlur={() => commit(cells)}
              onKeyDown={(event) => {
                keepTyping(event);
                if (event.key === 'Enter') commit(cells);
              }}
            />
          )),
        )}
      </div>
      <div className="k-table-editor__actions">
        <Button size="sm" variant="ghost" leadingIcon="plus" disabled={rows >= MAX_TABLE_ROWS} onClick={() => reshape([...cells, Array.from({ length: columns }, () => '')])}>
          Row
        </Button>
        <Button size="sm" variant="ghost" leadingIcon="minus" disabled={rows <= 1} onClick={() => reshape(cells.slice(0, -1))}>
          Row
        </Button>
        <Button size="sm" variant="ghost" leadingIcon="plus" disabled={columns >= MAX_TABLE_COLUMNS} onClick={() => reshape(cells.map((row) => [...row, '']))}>
          Column
        </Button>
        <Button size="sm" variant="ghost" leadingIcon="minus" disabled={columns <= 1} onClick={() => reshape(cells.map((row) => row.slice(0, -1)))}>
          Column
        </Button>
      </div>
    </div>
  );
}

/** A table's cells in a popover: type into the grid, add or remove rows and columns. */
export function TableEditor({ drawing, symbol }: DrawingEditorProps) {
  return (
    <Popover
      aria-label="Edit table"
      placement="bottom"
      trigger={
        <Button size="sm" variant="secondary" leadingIcon="edit">
          Edit table
        </Button>
      }
    >
      <TableGrid key={drawing.id} drawing={drawing} symbol={symbol} />
    </Popover>
  );
}

/* --------------------------------------------------------------------- idea */

function IdeaFields({ drawing, symbol }: DrawingEditorProps) {
  const source = contentOf(drawing);
  const [first = '', ...rest] = source.split('\n');
  const [loaded, setLoaded] = useState(source);
  const [title, setTitle] = useState(first);
  const [body, setBody] = useState(rest.join('\n'));
  /** Whether a field was typed in since the idea was last stored. */
  const typed = useRef(false);
  // The stored idea changed (this form stored it, or undo put an older one back): show it, without
  // remounting the fields, so that moving from the title to the text keeps the focus.
  if (source !== loaded) {
    setLoaded(source);
    setTitle(first);
    setBody(rest.join('\n'));
  }
  const commit = (): void => {
    typed.current = false;
    const text = `${title.replace(/\s+/g, ' ').trim()}\n${body.trim()}`.slice(0, MAX_DRAWING_TEXT);
    if (text !== (drawing.text ?? '')) useChartStore.getState().updateDrawing(symbol, drawing.id, { text });
  };
  useSaveOnClose(() => {
    if (typed.current) commit();
  });
  return (
    <div className="k-idea-editor">
      <label className="k-idea-editor__label" htmlFor={`idea-title-${drawing.id}`}>
        Title
      </label>
      <input
        id={`idea-title-${drawing.id}`}
        className="k-inspector__text k-idea-editor__title"
        type="text"
        value={title}
        maxLength={60}
        onChange={(event) => {
          typed.current = true;
          setTitle(event.target.value);
        }}
        onBlur={commit}
        onKeyDown={(event) => {
          keepTyping(event);
          if (event.key === 'Enter') commit();
        }}
      />
      <label className="k-idea-editor__label" htmlFor={`idea-body-${drawing.id}`}>
        What you expect, and why
      </label>
      <textarea
        id={`idea-body-${drawing.id}`}
        className="k-idea-editor__body"
        rows={5}
        value={body}
        maxLength={MAX_DRAWING_TEXT - 62}
        onChange={(event) => {
          typed.current = true;
          setBody(event.target.value);
        }}
        onBlur={commit}
        // Enter starts a new line here.
        onKeyDown={keepTyping}
      />
    </div>
  );
}

/** An idea's title and body in a popover. */
export function IdeaEditor({ drawing, symbol }: DrawingEditorProps) {
  return (
    <Popover
      aria-label="Edit idea"
      placement="bottom"
      trigger={
        <Button size="sm" variant="secondary" leadingIcon="edit">
          Edit idea
        </Button>
      }
    >
      <IdeaFields key={drawing.id} drawing={drawing} symbol={symbol} />
    </Popover>
  );
}

/* --------------------------------------------------------------------- post */

/**
 * The link of a post. Committing a link to a post on X reads what the post says from X and stores
 * it with the link in one step; when X cannot be reached the card keeps just the link.
 */
export function PostEditor({ drawing, symbol }: DrawingEditorProps) {
  const stored = drawing.link ?? '';
  const [value, setValue] = useState(stored);
  const [loading, setLoading] = useState(false);
  const link = parsePostLink(stored);

  /**
   * Stores the typed link. `again` (Enter, not just leaving the field) also asks X once more for
   * a stored link whose post could not be read before: X did not answer, or we were offline.
   */
  const commit = async (again: boolean): Promise<void> => {
    const typed = value.trim();
    if (loading) return;
    const unread = typed !== '' && (drawing.text ?? '') === '';
    if (typed === stored && !(again && unread)) return;
    if (typed === '') {
      useChartStore.getState().updateDrawing(symbol, drawing.id, { link: undefined, text: '' });
      return;
    }
    const next = parsePostLink(typed);
    if (!next) {
      toast({ id: 'chart-post-link', tone: 'warn', title: 'That is not a link to a post', description: 'Paste a link such as x.com/name/status/123.' });
      return;
    }
    setLoading(true);
    const content = await fetchPost(next);
    setLoading(false);
    setValue(next.url);
    const result = useChartStore.getState().updateDrawing(symbol, drawing.id, { link: next.url, text: content ? postText(content) : '' });
    if (result.ok && !content) {
      toast({ id: 'chart-post-link', title: 'The post could not be read', description: 'X did not answer, or the post is private or gone. The card links to it.' });
    }
  };

  return (
    <>
      <input
        className="k-inspector__text k-inspector__link"
        type="url"
        inputMode="url"
        aria-label="Link to the post"
        placeholder="x.com/name/status/…"
        value={value}
        aria-busy={loading || undefined}
        onChange={(event) => setValue(event.target.value)}
        onBlur={() => void commit(false)}
        onKeyDown={(event) => {
          event.stopPropagation();
          if (event.key === 'Enter') void commit(true);
          if (event.key === 'Escape') setValue(stored);
        }}
      />
      <IconButton
        icon="external"
        label={link ? 'Open the post on X' : 'Open the post (paste its link first)'}
        aria-disabled={link ? undefined : true}
        onClick={() => {
          if (link) window.open(link.url, '_blank', 'noopener,noreferrer');
        }}
      />
    </>
  );
}

/* -------------------------------------------------------------------- image */

const IMAGE_SIZES: readonly { value: string; label: string; name: string }[] = [
  { value: '120', label: 'S', name: 'Small' },
  { value: '220', label: 'M', name: 'Medium' },
  { value: '360', label: 'L', name: 'Large' },
  { value: '560', label: 'XL', name: 'Extra large' },
];

const SIZE_OPTIONS: SegmentOption[] = IMAGE_SIZES.map((size) => ({ value: size.value, ariaLabel: size.name, label: size.label }));

/** An image's picture (chosen from the device, scaled down and kept in the drawing) and its size. */
export function ImageEditor({ drawing, symbol }: DrawingEditorProps) {
  const inputRef = useRef<HTMLInputElement | null>(null);
  const [loading, setLoading] = useState(false);
  // A drawing can outlive its picture (erased data, another browser): then it asks for one again.
  const shown = drawing.image !== undefined && pictureData(drawing.image) !== null;

  const choose = async (file: File | undefined): Promise<void> => {
    if (!file) return;
    setLoading(true);
    try {
      // This drawing gives up the picture it has now, which may be what makes room for the new one.
      const kept = keepPicture(await importImage(file), { symbol, id: drawing.id });
      const result = kept.ok
        ? useChartStore.getState().updateDrawing(symbol, drawing.id, { image: kept.id, size: drawing.size ?? DEFAULT_IMAGE_SIZE })
        : kept;
      if (!result.ok) toast({ id: 'chart-image', tone: 'warn', title: 'The picture was not added', description: result.error });
    } catch (error) {
      toast({
        id: 'chart-image',
        tone: 'warn',
        title: 'The picture was not added',
        description: error instanceof ImageImportError ? error.message : 'That file could not be read as a picture.',
      });
    } finally {
      setLoading(false);
    }
  };

  return (
    <>
      <input
        ref={inputRef}
        className="k-inspector__file"
        type="file"
        accept={IMAGE_ACCEPT}
        aria-label="Picture file"
        tabIndex={-1}
        onChange={(event) => {
          const file = event.target.files?.[0];
          // Cleared so that choosing the same file again still fires a change.
          event.target.value = '';
          void choose(file);
        }}
      />
      <Button size="sm" variant={shown ? 'secondary' : 'primary'} leadingIcon="tool-image" loading={loading} onClick={() => inputRef.current?.click()}>
        {shown ? 'Replace picture' : 'Choose picture'}
      </Button>
      {shown ? (
        <SegmentedControl
          size="sm"
          aria-label="Picture size"
          options={SIZE_OPTIONS}
          value={String(drawing.size ?? DEFAULT_IMAGE_SIZE)}
          onChange={(size) => useChartStore.getState().updateDrawing(symbol, drawing.id, { size: Number(size) })}
        />
      ) : null}
    </>
  );
}
