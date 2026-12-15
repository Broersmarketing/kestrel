import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { pictureId } from '../../chart/drawings/images';
import type { Drawing, DrawingType } from '../../chart/drawings/types';
import { DEFAULT_TABLE_TEXT, MAX_DRAWING_IMAGE } from '../../chart/drawings/types';
import { NOW_OPEN, installFakeSources } from '../../data/testing';
import type { FakeSources } from '../../data/testing';
import { PICTURE_BUDGET, keepPicture, pictureData, resetChartStore, selectDrawings, useChartStore } from '../../store';
import { resetPictureStore } from '../../store/pictureStore';
import { Toaster, dismissToast } from '../../ui';
import { DrawingInspector } from './DrawingInspector';
import { ImageImportError, importImage } from './lib/imageImport';
import { fetchPost } from './lib/postEmbed';
import { ChartViewContext, createChartViewStore } from './viewStore';

vi.mock('./lib/imageImport', async (importOriginal) => {
  const actual = await importOriginal<typeof import('./lib/imageImport')>();
  return { ...actual, importImage: vi.fn() };
});

vi.mock('./lib/postEmbed', async (importOriginal) => {
  const actual = await importOriginal<typeof import('./lib/postEmbed')>();
  return { ...actual, fetchPost: vi.fn() };
});

const PICTURE = 'data:image/png;base64,AAAA';

let source: FakeSources;
const store = () => useChartStore.getState();
const selected = (): Drawing => selectDrawings(store())[0];

/** Puts one drawing of `type` on the chart, selects it and shows its inspector. */
function inspect(type: DrawingType, extra: Partial<Drawing> = {}): HTMLElement {
  const drawing: Drawing = { id: 'd1', type, points: [{ time: NOW_OPEN, price: 100 }], color: '#4f8ff7', lineWidth: 2, lineStyle: 'solid', ...extra };
  act(() => {
    expect(store().setDrawings(store().symbol, [drawing]).ok).toBe(true);
    store().selectDrawing('d1');
  });
  render(
    <ChartViewContext.Provider value={createChartViewStore()}>
      <DrawingInspector variant="docked" />
      <Toaster />
    </ChartViewContext.Provider>,
  );
  return screen.getByRole('toolbar', { name: /^Selected drawing/ });
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(NOW_OPEN);
  source = installFakeSources();
  dismissToast();
  resetChartStore();
  resetPictureStore();
  localStorage.clear();
  vi.mocked(importImage).mockReset();
  vi.mocked(fetchPost).mockReset();
});

afterEach(() => {
  source.uninstall();
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe('table editor', () => {
  it('edits cells and stores them when a cell is left', async () => {
    const user = userEvent.setup();
    const inspector = inspect('table', { text: DEFAULT_TABLE_TEXT });
    await user.click(within(inspector).getByRole('button', { name: 'Edit table' }));
    const editor = screen.getByRole('dialog', { name: 'Edit table' });
    expect(within(editor).getByRole('textbox', { name: 'Heading of column 1' })).toHaveValue('Level');

    const cell = within(editor).getByRole('textbox', { name: 'Row 2, column 2' });
    await user.type(cell, '231.40');
    // Nothing is stored while typing: one edit is one undo step.
    expect(selected().text).toBe(DEFAULT_TABLE_TEXT);
    await user.keyboard('{Enter}');
    expect(selected().text).toBe('Level\tPrice\nEntry\t231.40\nStop\t\nTarget\t');

    // Storing a cell keeps the grid in place: the next cell can be typed in straight away.
    expect(cell).toHaveFocus();
    await user.tab();
    await user.keyboard('S');
    await user.tab();
    await user.keyboard('229');
    await user.tab();
    expect(selected().text).toBe('Level\tPrice\nEntry\t231.40\nS\t229\nTarget\t');

    // Undo shows in the open grid.
    act(() => {
      store().undoDrawings();
    });
    expect(within(editor).getByRole('textbox', { name: 'Row 3, column 2' })).toHaveValue('');
    expect(within(editor).getByRole('textbox', { name: 'Row 3, column 1' })).toHaveValue('S');
  });

  it('adds and removes rows and columns, up to its limits', async () => {
    const user = userEvent.setup();
    const inspector = inspect('table', { text: 'A\tB\n1\t2' });
    await user.click(within(inspector).getByRole('button', { name: 'Edit table' }));
    const buttons = (): HTMLElement[] => within(screen.getByRole('dialog', { name: 'Edit table' })).getAllByRole('button');
    const [addRow, , addColumn] = buttons();

    await user.click(addRow);
    expect(selected().text).toBe('A\tB\n1\t2\n\t');
    await user.click(buttons()[2]);
    expect(selected().text).toBe('A\tB\t\n1\t2\t\n\t\t');
    await user.click(buttons()[1]);
    await user.click(buttons()[3]);
    expect(selected().text).toBe('A\tB\n1\t2');
    expect(addColumn).toBeDefined();

    // Down to one row and one column, and no further.
    await user.click(buttons()[1]);
    await user.click(buttons()[3]);
    expect(selected().text).toBe('A');
    expect(buttons()[1]).toBeDisabled();
    expect(buttons()[3]).toBeDisabled();
  });
});

describe('a table that is emptied', () => {
  it('stays an empty table of the shape it had, in the editor and on the chart', async () => {
    const user = userEvent.setup();
    const inspector = inspect('table', { text: 'A\tB\n1\t2\n3\t4' });
    await user.click(within(inspector).getByRole('button', { name: 'Edit table' }));
    const editor = screen.getByRole('dialog', { name: 'Edit table' });
    for (const cell of within(editor).getAllByRole('textbox')) await user.clear(cell);
    await user.keyboard('{Enter}');
    // Only tabs and line breaks are left: that is still three rows of two cells.
    expect(selected().text).toBe('\t\n\t\n\t');
    const cells = within(editor).getAllByRole('textbox');
    expect(cells).toHaveLength(6);
    expect(cells.every((cell) => (cell as HTMLInputElement).value === '')).toBe(true);
    expect(within(editor).queryByDisplayValue('Level')).not.toBeInTheDocument();
  });
});

describe('closing an editor while typing', () => {
  it('stores the cell being typed in when the table editor is closed by a press outside it', async () => {
    const user = userEvent.setup();
    const inspector = inspect('table', { text: DEFAULT_TABLE_TEXT });
    await user.click(within(inspector).getByRole('button', { name: 'Edit table' }));
    await user.type(within(screen.getByRole('dialog', { name: 'Edit table' })).getByRole('textbox', { name: 'Row 2, column 2' }), '231.40');
    expect(selected().text).toBe(DEFAULT_TABLE_TEXT);
    await user.click(document.body);
    expect(screen.queryByRole('dialog', { name: 'Edit table' })).not.toBeInTheDocument();
    expect(selected().text).toBe('Level\tPrice\nEntry\t231.40\nStop\t\nTarget\t');
  });

  it('stores the text of an idea when its editor is closed by a press outside it', async () => {
    const user = userEvent.setup();
    const inspector = inspect('idea', { text: 'Breakout\n' });
    await user.click(within(inspector).getByRole('button', { name: 'Edit idea' }));
    await user.type(within(screen.getByRole('dialog', { name: 'Edit idea' })).getByRole('textbox', { name: 'What you expect, and why' }), 'Above the range');
    await user.click(document.body);
    expect(screen.queryByRole('dialog', { name: 'Edit idea' })).not.toBeInTheDocument();
    expect(selected().text).toBe('Breakout\nAbove the range');
  });

  it('stores nothing when an editor is opened and closed without typing', async () => {
    const user = userEvent.setup();
    // Rows of unequal length: storing what the grid shows would rewrite this text.
    const inspector = inspect('table', { text: 'A\tB\n1' });
    await user.click(within(inspector).getByRole('button', { name: 'Edit table' }));
    await user.click(document.body);
    expect(selected().text).toBe('A\tB\n1');
    expect(store().canUndo).toBe(true);
    act(() => {
      store().undoDrawings();
    });
    // The one undo step was placing the drawing: closing the editor added none.
    expect(selectDrawings(store())).toEqual([]);
  });

  it('closes on Escape and when Tab leaves it, also from inside a field', async () => {
    const user = userEvent.setup();
    const inspector = inspect('idea', { text: 'Breakout\n' });
    await user.click(within(inspector).getByRole('button', { name: 'Edit idea' }));
    const body = (): HTMLElement => within(screen.getByRole('dialog', { name: 'Edit idea' })).getByRole('textbox', { name: 'What you expect, and why' });
    await user.type(body(), 'Up');
    await user.keyboard('{Escape}');
    expect(screen.queryByRole('dialog', { name: 'Edit idea' })).not.toBeInTheDocument();
    // What was typed is kept; undo takes it back.
    expect(selected().text).toBe('Breakout\nUp');

    await user.click(within(inspector).getByRole('button', { name: 'Edit idea' }));
    await user.click(body());
    // The text field is the last stop in the editor: Tab leaves it, and the editor closes.
    await user.tab();
    expect(screen.queryByRole('dialog', { name: 'Edit idea' })).not.toBeInTheDocument();
  });
});

describe('idea editor', () => {
  it('keeps an idea whose title and text were both cleared, as an empty card', async () => {
    const user = userEvent.setup();
    const inspector = inspect('idea', { text: 'Idea\nWhat do you expect, and why?' });
    await user.click(within(inspector).getByRole('button', { name: 'Edit idea' }));
    const editor = screen.getByRole('dialog', { name: 'Edit idea' });
    await user.clear(within(editor).getByRole('textbox', { name: 'Title' }));
    await user.clear(within(editor).getByRole('textbox', { name: 'What you expect, and why' }));
    await user.click(within(editor).getByRole('textbox', { name: 'Title' }));
    expect(selected().text).toBe('\n');
    // The starting text does not come back.
    expect(within(editor).getByRole('textbox', { name: 'Title' })).toHaveValue('');
    expect(within(editor).getByRole('textbox', { name: 'What you expect, and why' })).toHaveValue('');
  });

  it('stores a title and a body', async () => {
    const user = userEvent.setup();
    const inspector = inspect('idea', { text: 'Idea\nWhat do you expect, and why?' });
    await user.click(within(inspector).getByRole('button', { name: 'Edit idea' }));
    const editor = screen.getByRole('dialog', { name: 'Edit idea' });
    const title = within(editor).getByRole('textbox', { name: 'Title' });
    await user.clear(title);
    await user.type(title, 'Breakout');
    const body = within(editor).getByRole('textbox', { name: 'What you expect, and why' });
    await user.clear(body);
    await user.type(body, 'Above the range{Enter}on volume');
    await user.tab();
    expect(selected().text).toBe('Breakout\nAbove the range\non volume');
  });
});

describe('post editor', () => {
  it('reads the post behind a pasted link and stores both in one step', async () => {
    const user = userEvent.setup();
    vi.mocked(fetchPost).mockResolvedValue({ author: 'jack (@jack) · March 21, 2006', text: 'just setting up my twttr' });
    const inspector = inspect('post', { text: '' });
    expect(within(inspector).getByRole('button', { name: 'Open the post (paste its link first)' })).toHaveAttribute('aria-disabled', 'true');

    const input = within(inspector).getByRole('textbox', { name: 'Link to the post' });
    await user.click(input);
    await user.paste('twitter.com/jack/status/20?s=46');
    await user.keyboard('{Enter}');
    await waitFor(() => expect(selected().link).toBe('https://x.com/jack/status/20'));
    expect(fetchPost).toHaveBeenCalledWith({ handle: 'jack', id: '20', url: 'https://x.com/jack/status/20' });
    expect(selected().text).toBe('jack (@jack) · March 21, 2006\njust setting up my twttr');
    // Link and text arrived together: one undo takes both away.
    act(() => {
      store().undoDrawings();
    });
    expect(selected().link).toBeUndefined();
    expect(selected().text).toBe('');
  });

  it('opens the post in a new tab without handing over the page', async () => {
    const user = userEvent.setup();
    const open = vi.spyOn(window, 'open').mockReturnValue(null);
    const inspector = inspect('post', { text: '', link: 'https://x.com/jack/status/20' });
    await user.click(within(inspector).getByRole('button', { name: 'Open the post on X' }));
    expect(open).toHaveBeenCalledWith('https://x.com/jack/status/20', '_blank', 'noopener,noreferrer');
  });

  it('keeps just the link when the post cannot be read, and says so', async () => {
    const user = userEvent.setup();
    vi.mocked(fetchPost).mockResolvedValue(null);
    const inspector = inspect('post', { text: '' });
    await user.click(within(inspector).getByRole('textbox', { name: 'Link to the post' }));
    await user.paste('https://x.com/jack/status/20');
    await user.keyboard('{Enter}');
    await waitFor(() => expect(selected().link).toBe('https://x.com/jack/status/20'));
    expect(selected().text).toBe('');
    expect(await screen.findByText('The post could not be read')).toBeInTheDocument();
  });

  it('asks X again for a post that could not be read, when Enter is pressed on its link', async () => {
    const user = userEvent.setup();
    vi.mocked(fetchPost).mockResolvedValue(null);
    const inspector = inspect('post', { text: '' });
    const input = (): HTMLElement => within(inspector).getByRole('textbox', { name: 'Link to the post' });
    await user.click(input());
    await user.paste('https://x.com/jack/status/20');
    await user.keyboard('{Enter}');
    await waitFor(() => expect(selected().link).toBe('https://x.com/jack/status/20'));
    expect(fetchPost).toHaveBeenCalledTimes(1);

    // Just passing through the field asks nobody.
    await user.click(input());
    await user.tab();
    expect(fetchPost).toHaveBeenCalledTimes(1);

    // Back online: Enter on the same link reads the post.
    vi.mocked(fetchPost).mockResolvedValue({ author: 'jack (@jack) · March 21, 2006', text: 'just setting up my twttr' });
    await user.click(input());
    await user.keyboard('{Enter}');
    await waitFor(() => expect(selected().text).toBe('jack (@jack) · March 21, 2006\njust setting up my twttr'));
    expect(fetchPost).toHaveBeenCalledTimes(2);

    // Once it has been read, Enter asks nobody again.
    await user.click(input());
    await user.keyboard('{Enter}');
    expect(fetchPost).toHaveBeenCalledTimes(2);
  });

  it('refuses a link that is not a post and asks nobody about it', async () => {
    const user = userEvent.setup();
    const inspector = inspect('post', { text: '' });
    await user.click(within(inspector).getByRole('textbox', { name: 'Link to the post' }));
    await user.paste('https://example.com/jack/status/20');
    await user.keyboard('{Enter}');
    expect(await screen.findByText('That is not a link to a post')).toBeInTheDocument();
    expect(fetchPost).not.toHaveBeenCalled();
    expect(selected().link).toBeUndefined();
  });

  it('forgets the post when its link is cleared', async () => {
    const user = userEvent.setup();
    const inspector = inspect('post', { text: 'jack (@jack)\nhello', link: 'https://x.com/jack/status/20' });
    await user.clear(within(inspector).getByRole('textbox', { name: 'Link to the post' }));
    await user.keyboard('{Enter}');
    expect(selected().link).toBeUndefined();
    expect(selected().text).toBe('');
  });
});

describe('image editor', () => {
  const file = new File(['x'], 'chart.png', { type: 'image/png' });

  it('keeps the chosen picture in the picture store and its id in the drawing', async () => {
    const user = userEvent.setup();
    vi.mocked(importImage).mockResolvedValue(PICTURE);
    const inspector = inspect('image');
    // A picture has no colour or line of its own.
    expect(within(inspector).queryByRole('button', { name: /^Line width/ })).not.toBeInTheDocument();
    expect(within(inspector).queryByRole('button', { name: /^Colour/ })).not.toBeInTheDocument();
    expect(within(inspector).queryByRole('radiogroup', { name: 'Picture size' })).not.toBeInTheDocument();
    expect(within(inspector).getByRole('button', { name: 'Choose picture' })).toBeInTheDocument();

    await user.upload(within(inspector).getByLabelText('Picture file'), file);
    await waitFor(() => expect(selected().image).toBe(pictureId(PICTURE)));
    expect(importImage).toHaveBeenCalledWith(file);
    expect(pictureData(pictureId(PICTURE))).toBe(PICTURE);
    expect(selected().size).toBe(220);
    // The stored drawing holds the id, never the picture itself.
    expect(localStorage.getItem('kestrel:chart')).not.toContain('base64');
    expect(within(inspector).getByRole('button', { name: 'Replace picture' })).toBeInTheDocument();

    await user.click(within(within(inspector).getByRole('radiogroup', { name: 'Picture size' })).getByRole('radio', { name: 'Large' }));
    expect(selected().size).toBe(360);
  });

  it('says why a picture was not added', async () => {
    const user = userEvent.setup();
    vi.mocked(importImage).mockRejectedValue(new ImageImportError('That picture is too large. Choose one under 25 MB.'));
    const inspector = inspect('image');
    await user.upload(within(inspector).getByLabelText('Picture file'), file);
    expect(await screen.findByText('The picture was not added')).toBeInTheDocument();
    expect(screen.getByText('That picture is too large. Choose one under 25 MB.')).toBeInTheDocument();
    expect(selected().image).toBeUndefined();
  });

  it('replaces a picture when the room for pictures is full, by giving up the one it had', async () => {
    const user = userEvent.setup();
    const big = (seed: string): string => `data:image/png;base64,${seed.repeat(MAX_DRAWING_IMAGE - 22)}`;
    const ids: string[] = [];
    for (let i = 0; (i + 1) * MAX_DRAWING_IMAGE <= PICTURE_BUDGET; i++) {
      const kept = keepPicture(big('ABCDEFGHIJ'[i]));
      if (!kept.ok) throw new Error(kept.error);
      ids.push(kept.id);
    }
    const drawings: Drawing[] = ids.map((id, i) => ({
      id: `d${i + 1}`,
      type: 'image',
      points: [{ time: NOW_OPEN, price: 100 + i }],
      color: '#4f8ff7',
      lineWidth: 2,
      lineStyle: 'solid',
      image: id,
      size: 220,
    }));
    act(() => {
      expect(store().setDrawings(store().symbol, drawings).ok).toBe(true);
      store().selectDrawing('d1');
    });
    render(
      <ChartViewContext.Provider value={createChartViewStore()}>
        <DrawingInspector variant="docked" />
        <Toaster />
      </ChartViewContext.Provider>,
    );
    const inspector = screen.getByRole('toolbar', { name: 'Selected drawing: Image' });
    vi.mocked(importImage).mockResolvedValue(big('Z'));
    await user.upload(within(inspector).getByLabelText('Picture file'), file);
    await waitFor(() => expect(selected().image).toBe(pictureId(big('Z'))));
    expect(screen.queryByText('The picture was not added')).not.toBeInTheDocument();
    expect(pictureData(ids[0])).toBeNull();
    expect(ids.slice(1).every((id) => pictureData(id) !== null)).toBe(true);
  });

  it('asks for a picture again when the one it had is no longer kept', () => {
    const inspector = inspect('image', { image: pictureId(PICTURE), size: 360 });
    expect(within(inspector).getByRole('button', { name: 'Choose picture' })).toBeInTheDocument();
    expect(within(inspector).queryByRole('radiogroup', { name: 'Picture size' })).not.toBeInTheDocument();
  });
});
