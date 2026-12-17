import { act, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useChartStore, useLayoutStore } from '../../store';
import { Toaster } from '../../ui';
import { resetApp } from '../common/testing/resetApp';
import { LayoutDialogs } from './LayoutDialogs';
import { LayoutsMenu } from './LayoutsMenu';
import { saveLayout } from './layoutActions';

function setup() {
  const user = userEvent.setup();
  render(
    <>
      <LayoutsMenu />
      <LayoutDialogs />
      <Toaster />
    </>,
  );
  return { user };
}

const trigger = () => screen.getByRole('button', { name: /^Layout:/ });
const chart = () => useChartStore.getState();
const layouts = () => useLayoutStore.getState();
/** The inline message under a field (the toaster adds its own alert region to open dialogs). */
const fieldError = () => document.querySelector('.k-field__error');

async function saveAs(user: ReturnType<typeof userEvent.setup>, name: string) {
  await user.click(trigger());
  await user.click(screen.getByRole('menuitem', { name: 'Save as…' }));
  const field = screen.getByRole('textbox', { name: 'Layout name' });
  await user.clear(field);
  if (name !== '') await user.type(field, name);
  await user.click(screen.getByRole('button', { name: 'Save layout' }));
}

beforeEach(() => {
  resetApp();
});

describe('LayoutsMenu', () => {
  it('names an unsaved chart and offers the layout commands', async () => {
    const { user } = setup();
    expect(trigger()).toHaveTextContent('Unsaved layout');
    expect(trigger()).not.toHaveTextContent('edited');
    await user.click(trigger());
    const menu = screen.getByRole('menu', { name: 'Chart layouts' });
    expect(within(menu).getByRole('menuitem', { name: 'Save layout' })).toBeInTheDocument();
    expect(within(menu).getByRole('menuitem', { name: 'New layout' })).toHaveAttribute('aria-disabled', 'true');
    expect(within(menu).getByRole('menuitem', { name: 'Nothing saved yet' })).toHaveAttribute('aria-disabled', 'true');
    expect(within(menu).getByRole('menuitem', { name: 'Manage layouts…' })).toBeInTheDocument();
  });

  it('opens "Save as" from Save when there is no active layout, suggesting a name', async () => {
    const { user } = setup();
    await user.click(trigger());
    await user.click(screen.getByRole('menuitem', { name: 'Save layout' }));
    const dialog = screen.getByRole('dialog', { name: 'Save layout as' });
    const field = within(dialog).getByRole('textbox', { name: 'Layout name' });
    expect(field).toHaveValue('BTCUSDT 1D');
    expect(field).toHaveFocus();
    expect(dialog).toHaveTextContent('symbol, interval, chart type, indicators and drawings');
  });

  it('shows the store validation errors inline and keeps the dialog open', async () => {
    const { user } = setup();
    await saveAs(user, '');
    const field = screen.getByRole('textbox', { name: 'Layout name' });
    expect(fieldError()).toHaveTextContent('Layout name is required.');
    expect(fieldError()).toHaveAttribute('role', 'alert');
    expect(field).toHaveAttribute('aria-invalid', 'true');
    expect(field).toHaveFocus();
    expect(layouts().layouts).toHaveLength(0);

    // Editing clears the message; a valid name saves and closes.
    await user.type(field, 'Swing');
    expect(fieldError()).not.toBeInTheDocument();
    await user.keyboard('{Enter}');
    expect(screen.queryByRole('dialog', { name: 'Save layout as' })).not.toBeInTheDocument();
    expect(layouts().layouts.map((layout) => layout.name)).toEqual(['Swing']);
    expect(trigger()).toHaveTextContent('Swing');
    expect(screen.getByText('Layout “Swing” saved')).toBeInTheDocument();

    // Duplicate names (ignoring case) are refused with the store's sentence.
    await saveAs(user, 'swing');
    expect(fieldError()).toHaveTextContent('A layout named "swing" already exists.');
    expect(layouts().layouts).toHaveLength(1);
    await user.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(screen.queryByRole('dialog', { name: 'Save layout as' })).not.toBeInTheDocument();
  });

  it('marks the layout as edited when the chart changes and clears the mark on save', async () => {
    const { user } = setup();
    await saveAs(user, 'Swing');
    expect(trigger()).not.toHaveTextContent('edited');

    act(() => chart().setInterval('1h'));
    expect(trigger()).toHaveTextContent('Swing');
    expect(trigger()).toHaveTextContent('edited');
    expect(trigger()).toHaveAccessibleName(/Swing.*edited/);

    await user.click(trigger());
    await user.click(screen.getByRole('menuitem', { name: 'Save “Swing”' }));
    expect(trigger()).not.toHaveTextContent('edited');
    expect(layouts().layouts[0].snapshot.interval).toBe('1h');
  });

  it('loads a saved layout from the menu and marks it as the active one', async () => {
    const { user } = setup();
    await saveAs(user, 'Daily');
    act(() => {
      chart().setInterval('5m');
      chart().setSymbol('ETHUSDT');
    });
    await saveAs(user, 'Scalp');
    expect(trigger()).toHaveTextContent('Scalp');

    await user.click(trigger());
    const daily = screen.getByRole('menuitemradio', { name: 'Daily' });
    expect(daily).toHaveAttribute('aria-checked', 'false');
    expect(screen.getByRole('menuitemradio', { name: 'Scalp' })).toHaveAttribute('aria-checked', 'true');
    await user.click(daily);

    expect(chart().symbol).toBe('BTCUSDT');
    expect(chart().interval).toBe('1D');
    expect(trigger()).toHaveTextContent('Daily');
    expect(screen.getByText('Layout “Daily” loaded')).toBeInTheDocument();
  });

  it('asks before discarding unsaved changes when loading another layout', async () => {
    const { user } = setup();
    await saveAs(user, 'Daily');
    act(() => chart().setInterval('5m'));
    await saveAs(user, 'Scalp');
    act(() => chart().setInterval('15m'));
    expect(trigger()).toHaveTextContent('edited');

    await user.click(trigger());
    await user.click(screen.getByRole('menuitemradio', { name: 'Daily' }));
    const confirm = screen.getByRole('dialog', { name: 'Discard unsaved changes?' });
    expect(confirm).toHaveTextContent('“Scalp” has changes that were not saved. Loading “Daily” discards them.');
    // Nothing changed yet.
    expect(chart().interval).toBe('15m');

    await user.click(within(confirm).getByRole('button', { name: 'Keep editing' }));
    expect(chart().interval).toBe('15m');
    expect(trigger()).toHaveTextContent('Scalp');

    await user.click(trigger());
    await user.click(screen.getByRole('menuitemradio', { name: 'Daily' }));
    await user.click(screen.getByRole('button', { name: 'Discard and load' }));
    expect(chart().interval).toBe('1D');
    expect(trigger()).toHaveTextContent('Daily');
    expect(trigger()).not.toHaveTextContent('edited');
  });

  it('detaches with "New layout" and saves through the hotkey command', async () => {
    const { user } = setup();
    await saveAs(user, 'Daily');
    await user.click(trigger());
    await user.click(screen.getByRole('menuitem', { name: 'New layout' }));
    expect(layouts().activeLayoutId).toBeNull();
    expect(trigger()).toHaveTextContent('Unsaved layout');
    expect(layouts().layouts).toHaveLength(1);

    // With no active layout the save command asks for a name.
    act(() => saveLayout());
    expect(screen.getByRole('dialog', { name: 'Save layout as' })).toBeInTheDocument();
  });
});

describe('Manage layouts dialog', () => {
  async function openManage(user: ReturnType<typeof userEvent.setup>) {
    await user.click(trigger());
    await user.click(screen.getByRole('menuitem', { name: 'Manage layouts…' }));
    return screen.getByRole('dialog', { name: 'Manage layouts' });
  }

  it('explains what a layout stores when there are none', async () => {
    const { user } = setup();
    const dialog = await openManage(user);
    expect(within(dialog).getByText('No saved layouts yet')).toBeInTheDocument();
    expect(dialog).toHaveTextContent('A layout stores the symbol, interval, chart type, indicators and drawings');
    await user.click(within(dialog).getByRole('button', { name: 'Save current chart as…' }));
    expect(screen.queryByRole('dialog', { name: 'Manage layouts' })).not.toBeInTheDocument();
    expect(screen.getByRole('dialog', { name: 'Save layout as' })).toBeInTheDocument();
  });

  it('lists layouts with symbol, interval and save time, and renames with inline validation', async () => {
    const { user } = setup();
    await saveAs(user, 'Daily');
    act(() => chart().setSymbol('AVAXUSDT'));
    await saveAs(user, 'Crypto');
    const dialog = await openManage(user);
    const rows = within(within(dialog).getByRole('list', { name: 'Saved layouts' })).getAllByRole('listitem');
    expect(rows).toHaveLength(2);
    expect(rows[0]).toHaveTextContent('Daily');
    expect(rows[0]).toHaveTextContent('BTCUSDT');
    expect(rows[0]).toHaveTextContent('1D');
    expect(rows[0]).toHaveTextContent(/Saved \w{3} \d+, \d{2}:\d{2}/);
    expect(rows[1]).toHaveTextContent('AVAXUSDT');
    expect(rows[1]).toHaveTextContent('Active');

    await user.click(within(dialog).getByRole('button', { name: 'Rename Daily' }));
    const field = within(dialog).getByRole('textbox', { name: 'New name for Daily' });
    expect(field).toHaveFocus();
    await user.clear(field);
    await user.type(field, 'crypto{Enter}');
    expect(fieldError()).toHaveTextContent('A layout named "crypto" already exists.');
    await user.clear(field);
    await user.type(field, 'Long term{Enter}');
    expect(layouts().layouts[0].name).toBe('Long term');
    expect(within(dialog).getByRole('button', { name: 'Rename Long term' })).toHaveFocus();
  });

  it('duplicates, and deletes only after confirmation', async () => {
    const { user } = setup();
    await saveAs(user, 'Daily');
    const dialog = await openManage(user);
    await user.click(within(dialog).getByRole('button', { name: 'Duplicate Daily' }));
    expect(layouts().layouts.map((layout) => layout.name)).toEqual(['Daily', 'Daily copy']);
    expect(layouts().activeLayoutId).toBe(layouts().layouts[0].id);

    await user.click(within(dialog).getByRole('button', { name: 'Delete Daily copy' }));
    const confirm = screen.getByRole('dialog', { name: 'Delete layout?' });
    expect(confirm).toHaveTextContent('“Daily copy” will be removed');
    await user.click(within(confirm).getByRole('button', { name: 'Cancel' }));
    expect(layouts().layouts).toHaveLength(2);

    await user.click(within(dialog).getByRole('button', { name: 'Delete Daily copy' }));
    await user.click(screen.getByRole('button', { name: 'Delete layout' }));
    expect(layouts().layouts.map((layout) => layout.name)).toEqual(['Daily']);
    expect(screen.getByText('Layout “Daily copy” deleted')).toBeInTheDocument();
  });

  it('loads a layout from the list and closes', async () => {
    const { user } = setup();
    await saveAs(user, 'Daily');
    act(() => chart().setInterval('1h'));
    await saveAs(user, 'Hourly');
    const dialog = await openManage(user);
    await user.click(within(dialog).getByRole('button', { name: 'Load Daily' }));
    expect(screen.queryByRole('dialog', { name: 'Manage layouts' })).not.toBeInTheDocument();
    expect(chart().interval).toBe('1D');
    expect(layouts().activeLayoutId).toBe(layouts().layouts[0].id);
  });
});
