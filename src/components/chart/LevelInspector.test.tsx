import { act, fireEvent, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { Drawing, DrawingType } from '../../chart/drawings/types';
import { NOW_OPEN, installFakeSources } from '../../data/testing';
import type { FakeSources } from '../../data/testing';
import { resetAlertsStore, resetChartStore, resetDrawingTemplatesStore, resetToolsStore, useToolsStore, selectDrawings, useAlertsStore, useChartStore, useDrawingTemplatesStore } from '../../store';
import { Toaster, dismissToast } from '../../ui';
import { DrawingInspector } from './DrawingInspector';
import { ChartViewContext, createChartViewStore } from './viewStore';

let source: FakeSources;
const store = () => useChartStore.getState();
const drawings = (): Drawing[] => selectDrawings(store());
const find = (id: string): Drawing => drawings().find((drawing) => drawing.id === id) as Drawing;

function level(id: string, type: DrawingType = 'hray', extra: Partial<Drawing> = {}): Drawing {
  return { id, type, points: [{ time: NOW_OPEN, price: 100 }], color: '#4f8ff7', lineWidth: 2, lineStyle: 'solid', ...extra };
}

/** Puts `list` on the chart, selects the one called `d1` and shows its inspector. */
function inspect(list: Drawing[] = [level('d1')]): HTMLElement {
  act(() => {
    expect(store().setDrawings(store().symbol, list).ok).toBe(true);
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
  resetAlertsStore();
  resetDrawingTemplatesStore();
  resetToolsStore();
  localStorage.clear();
});

afterEach(() => {
  source.uninstall();
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe('the toolbar of a horizontal ray', () => {
  it('offers templates, colour, text, width, style, settings, alert, lock, delete and more, in that order', () => {
    const toolbar = inspect();
    const names = within(toolbar)
      .getAllByRole('button')
      .map((button) => button.getAttribute('aria-label'));
    expect(names).toEqual([
      'Templates',
      expect.stringMatching(/^Colour: /),
      'Text',
      'Line width: 2 px',
      'Line style: Solid',
      'Horizontal ray settings',
      'Add alert',
      'Lock position',
      'Delete horizontal ray',
      'More',
    ]);
  });

  it('is the same for a horizontal level, and not for other drawings', () => {
    inspect([level('d1', 'hline')]);
    expect(screen.getByRole('button', { name: 'Horizontal level settings' })).toBeInTheDocument();
  });

  it('keeps the older toolbar for a drawing that is not a level', () => {
    inspect([level('d1', 'vline')]);
    expect(screen.queryByRole('button', { name: 'Templates' })).toBeNull();
    expect(screen.getByRole('button', { name: 'Delete vertical line' })).toBeInTheDocument();
  });

  it('shows nothing for a drawing that is hidden', () => {
    act(() => {
      store().setDrawings(store().symbol, [level('d1', 'hray', { hidden: true })]);
      store().selectDrawing('d1');
    });
    render(
      <ChartViewContext.Provider value={createChartViewStore()}>
        <DrawingInspector variant="docked" />
      </ChartViewContext.Provider>,
    );
    expect(screen.queryByRole('toolbar')).toBeNull();
  });

  it('shows nothing on an interval the drawing is not shown on', () => {
    store().setInterval('1D');
    act(() => {
      store().setDrawings(store().symbol, [level('d1', 'hray', { intervals: ['5m'] })]);
      store().selectDrawing('d1');
    });
    render(
      <ChartViewContext.Provider value={createChartViewStore()}>
        <DrawingInspector variant="docked" />
      </ChartViewContext.Provider>,
    );
    expect(screen.queryByRole('toolbar')).toBeNull();
  });
});

describe('line width and style', () => {
  it('changes the width from the menu', async () => {
    const user = userEvent.setup();
    const toolbar = inspect();
    await user.click(within(toolbar).getByRole('button', { name: 'Line width: 2 px' }));
    const menu = screen.getByRole('menu', { name: 'Line width' });
    expect(within(menu).getAllByRole('menuitemradio').map((item) => item.textContent)).toEqual(['1px', '2px', '3px', '4px']);
    expect(within(menu).getByRole('menuitemradio', { name: '2px' })).toBeChecked();
    await user.click(within(menu).getByRole('menuitemradio', { name: '4px' }));
    expect(find('d1').lineWidth).toBe(4);
    expect(within(toolbar).getByRole('button', { name: 'Line width: 4 px' })).toHaveTextContent('4px');
    // The next new drawing gets it too, as with the other toolbars.
    expect(store().drawingStyle.lineWidth).toBe(4);
  });

  it('changes the line style from the menu', async () => {
    const user = userEvent.setup();
    const toolbar = inspect();
    await user.click(within(toolbar).getByRole('button', { name: 'Line style: Solid' }));
    await user.click(screen.getByRole('menuitemradio', { name: 'Dashed' }));
    expect(find('d1').lineStyle).toBe('dashed');
  });

  it('changes the colour and keeps the rest of the style', async () => {
    const user = userEvent.setup();
    const toolbar = inspect([level('d1', 'hray', { lineWidth: 3, lineStyle: 'dotted' })]);
    await user.click(within(toolbar).getByRole('button', { name: /^Colour: / }));
    const swatches = within(screen.getByRole('dialog', { name: 'Line colour' })).getAllByRole('radio');
    await user.click(swatches[swatches.length - 1]);
    expect(find('d1').color).not.toBe('#4f8ff7');
    expect(find('d1')).toMatchObject({ lineWidth: 3, lineStyle: 'dotted' });
  });
});

describe('text on the line', () => {
  it('is stored when Enter is pressed, as one change', async () => {
    const user = userEvent.setup();
    const toolbar = inspect();
    await user.click(within(toolbar).getByRole('button', { name: 'Text' }));
    const field = within(screen.getByRole('dialog', { name: 'Text on the line' })).getByRole('textbox', { name: 'Text on the line' });
    await user.type(field, 'Support');
    expect(find('d1').text).toBeUndefined();
    await user.keyboard('{Enter}');
    expect(find('d1').text).toBe('Support');
  });

  it('sets where the text sits and its colour', async () => {
    const user = userEvent.setup();
    const toolbar = inspect([level('d1', 'hray', { text: 'Target' })]);
    await user.click(within(toolbar).getByRole('button', { name: 'Text' }));
    const panel = screen.getByRole('dialog', { name: 'Text on the line' });
    await user.click(within(panel).getByRole('radio', { name: 'Right' }));
    expect(find('d1').textAlign).toBe('right');
    await user.click(within(panel).getByRole('radio', { name: 'Left' }));
    expect(find('d1')).not.toHaveProperty('textAlign');
    const swatches = within(panel).getAllByRole('radio').filter((swatch) => !['Left', 'Centre', 'Right'].includes(swatch.getAttribute('aria-label') ?? swatch.textContent ?? ''));
    await user.click(swatches[1]);
    expect(find('d1').textColor).toBeDefined();
    await user.click(within(panel).getByRole('button', { name: 'Reset colour' }));
    expect(find('d1')).not.toHaveProperty('textColor');
  });

  it('removes the text when the field is emptied', async () => {
    const user = userEvent.setup();
    const toolbar = inspect([level('d1', 'hray', { text: 'Target' })]);
    await user.click(within(toolbar).getByRole('button', { name: 'Text' }));
    await user.clear(within(screen.getByRole('dialog', { name: 'Text on the line' })).getByRole('textbox'));
    await user.keyboard('{Enter}');
    expect(find('d1')).not.toHaveProperty('text');
  });
});

describe('templates', () => {
  it('saves the look of the line, lists it for this tool only, and gives it to another line', async () => {
    const user = userEvent.setup();
    const toolbar = inspect([level('d1', 'hray', { color: '#e08a1e', lineWidth: 4, lineStyle: 'dashed', text: 'Resistance', textColor: '#00ff00' }), level('d2')]);
    await user.click(within(toolbar).getByRole('button', { name: 'Templates' }));
    const panel = screen.getByRole('dialog', { name: 'Templates' });
    expect(within(panel).getByText(/No templates for the horizontal ray yet/)).toBeInTheDocument();
    await user.type(within(panel).getByRole('textbox', { name: 'Save this look as' }), 'Resistance');
    await user.click(within(panel).getByRole('button', { name: 'Save template' }));
    expect(useDrawingTemplatesStore.getState().templates).toEqual([
      expect.objectContaining({ name: 'Resistance', type: 'hray', look: { color: '#e08a1e', lineWidth: 4, lineStyle: 'dashed', textColor: '#00ff00' } }),
    ]);

    // Another line takes it: the look, not the text.
    act(() => store().selectDrawing('d2'));
    await user.click(within(screen.getByRole('toolbar')).getByRole('button', { name: 'Templates' }));
    await user.click(within(screen.getByRole('dialog', { name: 'Templates' })).getByRole('button', { name: 'Resistance' }));
    expect(find('d2')).toMatchObject({ color: '#e08a1e', lineWidth: 4, lineStyle: 'dashed', textColor: '#00ff00' });
    expect(find('d2')).not.toHaveProperty('text');
  });

  it('does not list the templates of another tool, and deletes one', async () => {
    const user = userEvent.setup();
    useDrawingTemplatesStore.getState().saveTemplate('hline', 'Level look', { color: '#fff', lineWidth: 1, lineStyle: 'solid' });
    useDrawingTemplatesStore.getState().saveTemplate('hray', 'Ray look', { color: '#fff', lineWidth: 1, lineStyle: 'solid' });
    const toolbar = inspect();
    await user.click(within(toolbar).getByRole('button', { name: 'Templates' }));
    const panel = screen.getByRole('dialog', { name: 'Templates' });
    expect(within(panel).queryByText('Level look')).toBeNull();
    await user.click(within(panel).getByRole('button', { name: 'Delete template Ray look' }));
    expect(useDrawingTemplatesStore.getState().templates.map((template) => template.name)).toEqual(['Level look']);
  });

  it('asks for a name', async () => {
    const user = userEvent.setup();
    const toolbar = inspect();
    await user.click(within(toolbar).getByRole('button', { name: 'Templates' }));
    expect(within(screen.getByRole('dialog', { name: 'Templates' })).getByRole('button', { name: 'Save template' })).toBeDisabled();
  });
});

describe('alert', () => {
  it('sets an alert at the price of the line', async () => {
    const user = userEvent.setup();
    const toolbar = inspect();
    await user.click(within(toolbar).getByRole('button', { name: 'Add alert' }));
    const form = screen.getByRole('dialog', { name: 'Add alert' });
    await user.selectOptions(within(form).getByRole('combobox'), 'crossing-up');
    await user.type(within(form).getByRole('textbox', { name: 'Message' }), 'Retest');
    await user.click(within(form).getByRole('button', { name: 'Create alert' }));
    expect(useAlertsStore.getState().alerts).toEqual([
      expect.objectContaining({ symbol: store().symbol, price: 100, condition: 'crossing-up', message: 'Retest', status: 'active' }),
    ]);
    expect(screen.queryByRole('dialog', { name: 'Add alert' })).toBeNull();
    expect(screen.getByText('Alert set')).toBeInTheDocument();
  });
});

describe('lock and delete', () => {
  it('locks the line', async () => {
    const user = userEvent.setup();
    const toolbar = inspect();
    await user.click(within(toolbar).getByRole('button', { name: 'Lock position' }));
    expect(find('d1').locked).toBe(true);
  });

  it('deletes the line', async () => {
    const user = userEvent.setup();
    const toolbar = inspect();
    await user.click(within(toolbar).getByRole('button', { name: 'Delete horizontal ray' }));
    expect(drawings()).toEqual([]);
  });
});

describe('the more menu', () => {
  const open = async (user: ReturnType<typeof userEvent.setup>, toolbar: HTMLElement): Promise<HTMLElement> => {
    await user.click(within(toolbar).getByRole('button', { name: 'More' }));
    return screen.getByRole('menu', { name: 'More' });
  };

  it('lists visual order, visibility on intervals, clone, copy and hide', async () => {
    const user = userEvent.setup();
    const menu = await open(user, inspect());
    expect(within(menu).getAllByRole('menuitem').map((item) => item.textContent?.replace(/⌘C|Ctrl\+C/, '').trim())).toEqual(['Visual order', 'Visibility on intervals', 'Clone', 'Copy', 'Hide']);
    expect(within(menu).getByRole('menuitem', { name: 'Visual order' })).toHaveAttribute('aria-haspopup', 'menu');
  });

  it('orders the drawing in front of and behind the others, and disables what cannot move', async () => {
    const user = userEvent.setup();
    const toolbar = inspect([level('d1'), level('d2'), level('d3')]);
    let menu = await open(user, toolbar);
    await user.click(within(menu).getByRole('menuitem', { name: 'Visual order' }));
    let order = screen.getByRole('menu', { name: 'Visual order' });
    // The drawing is the lowest of three: it cannot go further back.
    expect(within(order).getByRole('menuitem', { name: 'Send to back' })).toHaveAttribute('aria-disabled', 'true');
    expect(within(order).getByRole('menuitem', { name: 'Send backward' })).toHaveAttribute('aria-disabled', 'true');
    await user.click(within(order).getByRole('menuitem', { name: 'Bring forward' }));
    expect(drawings().map((drawing) => drawing.id)).toEqual(['d2', 'd1', 'd3']);
    expect(screen.queryByRole('menu')).toBeNull();

    menu = await open(user, within(screen.getByRole('toolbar')).getByRole('button', { name: 'More' }).closest('[role="toolbar"]') as HTMLElement);
    await user.click(within(menu).getByRole('menuitem', { name: 'Visual order' }));
    order = screen.getByRole('menu', { name: 'Visual order' });
    await user.click(within(order).getByRole('menuitem', { name: 'Bring to front' }));
    expect(drawings().map((drawing) => drawing.id)).toEqual(['d2', 'd3', 'd1']);
    expect(find('d1')).toBeDefined();
  });

  it('opens the submenu with the arrow key and closes it with the other one', async () => {
    const user = userEvent.setup();
    const menu = await open(user, inspect([level('d1'), level('d2')]));
    within(menu).getByRole('menuitem', { name: 'Visual order' }).focus();
    await user.keyboard('{ArrowRight}');
    const order = screen.getByRole('menu', { name: 'Visual order' });
    expect(order.contains(document.activeElement)).toBe(true);
    await user.keyboard('{ArrowDown}');
    expect(order.contains(document.activeElement)).toBe(true);
    expect(menu.contains(document.activeElement)).toBe(false);
    await user.keyboard('{ArrowLeft}');
    expect(screen.queryByRole('menu', { name: 'Visual order' })).toBeNull();
    expect(screen.getByRole('menu', { name: 'More' })).toBeInTheDocument();
    expect(document.activeElement).toBe(within(menu).getByRole('menuitem', { name: 'Visual order' }));
  });

  it('limits the drawing to some intervals, and never to none', async () => {
    const user = userEvent.setup();
    store().setInterval('1D');
    const toolbar = inspect();
    const menu = await open(user, toolbar);
    await user.click(within(menu).getByRole('menuitem', { name: 'Visibility on intervals' }));
    const intervals = screen.getByRole('menu', { name: 'Visibility on intervals' });
    expect(within(intervals).getAllByRole('menuitemcheckbox')).toHaveLength(7);
    for (const item of within(intervals).getAllByRole('menuitemcheckbox')) expect(item).toBeChecked();
    await user.click(within(intervals).getByRole('menuitemcheckbox', { name: '1 minute' }));
    expect(find('d1').intervals).toEqual(['5m', '15m', '1h', '4h', '1D', '1W']);
    // The menu stays open to pick more.
    expect(screen.getByRole('menu', { name: 'Visibility on intervals' })).toBeInTheDocument();
    await user.click(within(intervals).getByRole('menuitemcheckbox', { name: '1 minute' }));
    expect(find('d1')).not.toHaveProperty('intervals');
  });

  it('will not turn off the last interval', async () => {
    const user = userEvent.setup();
    const toolbar = inspect([level('d1', 'hray', { intervals: ['1D'] })]);
    const menu = await open(user, toolbar);
    await user.click(within(menu).getByRole('menuitem', { name: 'Visibility on intervals' }));
    expect(screen.getByRole('menuitemcheckbox', { name: '1 day' })).toHaveAttribute('aria-disabled', 'true');
  });

  it('clones the drawing: a copy on top, selected', async () => {
    const user = userEvent.setup();
    const menu = await open(user, inspect());
    await user.click(within(menu).getByRole('menuitem', { name: 'Clone' }));
    expect(drawings()).toHaveLength(2);
    expect(drawings()[1].id).not.toBe('d1');
    expect(drawings()[1].points[0].price).toBeGreaterThan(100);
    expect(store().selectedDrawingId).toBe(drawings()[1].id);
  });

  it('copies the drawing', async () => {
    const user = userEvent.setup();
    const menu = await open(user, inspect());
    await user.click(within(menu).getByRole('menuitem', { name: 'Copy' }));
    expect(screen.getByText('Horizontal ray copied')).toBeInTheDocument();
    expect(drawings()).toHaveLength(1);
  });

  it('hides the drawing: it stays in the list, and the toolbar goes', async () => {
    const user = userEvent.setup();
    const menu = await open(user, inspect());
    await user.click(within(menu).getByRole('menuitem', { name: 'Hide' }));
    expect(find('d1').hidden).toBe(true);
    expect(store().selectedDrawingId).toBeNull();
    expect(screen.queryByRole('toolbar')).toBeNull();
  });
});

describe('the settings', () => {
  const openSettings = async (user: ReturnType<typeof userEvent.setup>, toolbar: HTMLElement): Promise<HTMLElement> => {
    await user.click(within(toolbar).getByRole('button', { name: 'Horizontal ray settings' }));
    return screen.getByRole('dialog', { name: 'Horizontal ray settings' });
  };

  it('has style, coordinates and visibility', async () => {
    const user = userEvent.setup();
    const dialog = await openSettings(user, inspect());
    expect(within(dialog).getAllByRole('tab').map((tab) => tab.textContent)).toEqual(['Style', 'Coordinates', 'Visibility']);
  });

  it('changes the style and the label at once', async () => {
    const user = userEvent.setup();
    const dialog = await openSettings(user, inspect());
    await user.click(within(dialog).getByRole('radio', { name: '3 pixels' }));
    expect(find('d1').lineWidth).toBe(3);
    await user.click(within(dialog).getByRole('radio', { name: 'Dotted' }));
    expect(find('d1').lineStyle).toBe('dotted');
    await user.click(within(dialog).getByRole('switch', { name: 'Show the price on the line' }));
    expect(find('d1').hidePrice).toBe(true);
    await user.click(within(dialog).getByRole('switch', { name: 'Show the price on the line' }));
    expect(find('d1')).not.toHaveProperty('hidePrice');
    await user.type(within(dialog).getByRole('textbox', { name: 'Text on the line' }), 'Target{Enter}');
    expect(find('d1').text).toBe('Target');
  });

  it('moves the line to another price', async () => {
    const user = userEvent.setup();
    const dialog = await openSettings(user, inspect());
    await user.click(within(dialog).getByRole('tab', { name: 'Coordinates' }));
    const price = within(dialog).getByRole('spinbutton', { name: 'Price' });
    await user.clear(price);
    await user.type(price, '123.456');
    expect(find('d1').points[0].price).toBe(100);
    await user.keyboard('{Enter}');
    expect(find('d1').points[0].price).toBe(123.46);
    expect(find('d1').points[0].time).toBe(NOW_OPEN);
  });

  it('puts the old price back when the field is left empty', async () => {
    const user = userEvent.setup();
    const dialog = await openSettings(user, inspect());
    await user.click(within(dialog).getByRole('tab', { name: 'Coordinates' }));
    const price = within(dialog).getByRole('spinbutton', { name: 'Price' });
    await user.clear(price);
    await user.tab();
    expect(find('d1').points[0].price).toBe(100);
    expect(price).toHaveValue('100.00');
  });

  it('does not move a locked line', async () => {
    const user = userEvent.setup();
    const dialog = await openSettings(user, inspect([level('d1', 'hray', { locked: true })]));
    await user.click(within(dialog).getByRole('tab', { name: 'Coordinates' }));
    expect(within(dialog).getByRole('spinbutton', { name: 'Price' })).toBeDisabled();
  });

  it('picks the intervals the line is shown on', async () => {
    const user = userEvent.setup();
    const dialog = await openSettings(user, inspect());
    await user.click(within(dialog).getByRole('tab', { name: 'Visibility' }));
    await user.click(within(dialog).getByRole('checkbox', { name: '1 minute' }));
    await user.click(within(dialog).getByRole('checkbox', { name: '5 minutes' }));
    expect(find('d1').intervals).toEqual(['15m', '1h', '4h', '1D', '1W']);
  });

  it('closes with Done', async () => {
    const user = userEvent.setup();
    const dialog = await openSettings(user, inspect());
    await user.click(within(dialog).getByRole('button', { name: 'Done' }));
    expect(screen.queryByRole('dialog', { name: 'Horizontal ray settings' })).toBeNull();
  });
});

describe('moving the toolbar', () => {
  /** The floating toolbar (as on a desktop), with the drawing `d1` selected. */
  function floating(): HTMLElement {
    act(() => {
      store().setDrawings(store().symbol, [level('d1')]);
      store().selectDrawing('d1');
    });
    render(
      <ChartViewContext.Provider value={createChartViewStore()}>
        <DrawingInspector variant="float" />
      </ChartViewContext.Provider>,
    );
    return screen.getByRole('toolbar', { name: /^Selected drawing/ });
  }
  const grip = (toolbar: HTMLElement): HTMLElement => within(toolbar).getByRole('button', { name: /^Move drawing toolbar/ });

  it('has a grip at the far left of the floating toolbar, and none when it is docked', () => {
    const toolbar = floating();
    expect(within(toolbar).getAllByRole('button')[0]).toBe(grip(toolbar));
    expect(within(toolbar).getAllByRole('button')[1]).toHaveAccessibleName('Templates');
  });

  it('has no grip when docked under the chart', () => {
    const toolbar = inspect();
    expect(within(toolbar).queryByRole('button', { name: /^Move drawing toolbar/ })).toBeNull();
  });

  it('is dragged by its grip, and stays where it is dropped', () => {
    const toolbar = floating();
    Object.defineProperty(HTMLElement.prototype, 'setPointerCapture', { configurable: true, value: () => {} });
    try {
      fireEvent.pointerDown(grip(toolbar), { button: 0, pointerId: 1, clientX: 10, clientY: 10 });
      fireEvent.pointerMove(grip(toolbar), { pointerId: 1, clientX: 130, clientY: 90 });
      expect(toolbar).toHaveStyle({ left: '120px', top: '80px' });
      expect(toolbar).toHaveAttribute('data-dragging');
      // Saved once, when it is dropped.
      expect(useToolsStore.getState().drawingToolbarPosition).toBeNull();
      fireEvent.pointerUp(grip(toolbar), { pointerId: 1, clientX: 130, clientY: 90 });
      expect(useToolsStore.getState().drawingToolbarPosition).toEqual({ x: 120, y: 80 });
    } finally {
      delete (HTMLElement.prototype as { setPointerCapture?: unknown }).setPointerCapture;
    }
  });

  it('keeps its spot for the next drawing', () => {
    useToolsStore.getState().setDrawingToolbarPosition({ x: 200, y: 50 });
    const toolbar = floating();
    expect(toolbar).toHaveStyle({ left: '200px', top: '50px' });
  });

  it('moves with the arrow keys on its grip (Shift for bigger steps)', async () => {
    const user = userEvent.setup();
    useToolsStore.getState().setDrawingToolbarPosition({ x: 100, y: 100 });
    const toolbar = floating();
    grip(toolbar).focus();
    await user.keyboard('{ArrowDown}{ArrowLeft}');
    expect(useToolsStore.getState().drawingToolbarPosition).toEqual({ x: 84, y: 116 });
    await user.keyboard('{Shift>}{ArrowRight}{/Shift}');
    expect(useToolsStore.getState().drawingToolbarPosition).toEqual({ x: 164, y: 116 });
    expect(store().selectedDrawingId).toBe('d1');
  });

  it('goes back to its own spot on a double-click', async () => {
    const user = userEvent.setup();
    useToolsStore.getState().setDrawingToolbarPosition({ x: 200, y: 50 });
    const toolbar = floating();
    await user.dblClick(grip(toolbar));
    expect(useToolsStore.getState().drawingToolbarPosition).toBeNull();
    expect(toolbar.style.left).toBe('');
  });
});
