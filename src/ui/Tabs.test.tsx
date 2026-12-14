import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { Tab, TabList, TabPanel, Tabs } from './Tabs';

function Harness({ onValueChange }: { onValueChange?: (value: string) => void }) {
  return (
    <Tabs defaultValue="positions" onValueChange={onValueChange}>
      <TabList aria-label="Trading panel">
        <Tab value="positions" count={2}>
          Positions
        </Tab>
        <Tab value="orders">Orders</Tab>
        <Tab value="alerts" disabled>
          Alerts
        </Tab>
        <Tab value="history">History</Tab>
      </TabList>
      <TabPanel value="positions">Positions content</TabPanel>
      <TabPanel value="orders">Orders content</TabPanel>
      <TabPanel value="alerts">Alerts content</TabPanel>
      <TabPanel value="history" keepMounted>
        History content
      </TabPanel>
    </Tabs>
  );
}

describe('Tabs', () => {
  it('exposes tablist, tab and tabpanel roles with linked ids', () => {
    render(<Harness />);
    expect(screen.getByRole('tablist', { name: 'Trading panel' })).toBeInTheDocument();
    const selected = screen.getByRole('tab', { name: /Positions/ });
    const panel = screen.getByRole('tabpanel');
    expect(selected).toHaveAttribute('aria-selected', 'true');
    expect(selected).toHaveAttribute('aria-controls', panel.id);
    expect(panel).toHaveAttribute('aria-labelledby', selected.id);
    expect(panel).toHaveTextContent('Positions content');
    expect(screen.getByRole('tab', { name: 'Orders' })).toHaveAttribute('aria-selected', 'false');
  });

  it('includes the count badge in the tab name', () => {
    render(<Harness />);
    expect(screen.getByRole('tab', { name: 'Positions 2' })).toBeInTheDocument();
  });

  it('keeps only the selected tab in the Tab order', () => {
    render(<Harness />);
    expect(screen.getByRole('tab', { name: /Positions/ })).toHaveAttribute('tabindex', '0');
    expect(screen.getByRole('tab', { name: 'Orders' })).toHaveAttribute('tabindex', '-1');
    expect(screen.getByRole('tab', { name: 'History' })).toHaveAttribute('tabindex', '-1');
  });

  it('selects on click and swaps the panel', async () => {
    const user = userEvent.setup();
    const onValueChange = vi.fn();
    render(<Harness onValueChange={onValueChange} />);
    await user.click(screen.getByRole('tab', { name: 'Orders' }));
    expect(onValueChange).toHaveBeenCalledWith('orders');
    expect(screen.getByRole('tabpanel')).toHaveTextContent('Orders content');
    expect(screen.queryByText('Positions content')).not.toBeInTheDocument();
  });

  it('moves and activates with arrow keys, skipping disabled tabs and wrapping', async () => {
    const user = userEvent.setup();
    render(<Harness />);
    const positions = screen.getByRole('tab', { name: /Positions/ });
    const orders = screen.getByRole('tab', { name: 'Orders' });
    const history = screen.getByRole('tab', { name: 'History' });
    positions.focus();

    await user.keyboard('{ArrowRight}');
    expect(orders).toHaveFocus();
    expect(orders).toHaveAttribute('aria-selected', 'true');

    await user.keyboard('{ArrowRight}');
    expect(history).toHaveFocus();
    expect(history).toHaveAttribute('aria-selected', 'true');
    expect(screen.getByRole('tabpanel')).toHaveTextContent('History content');

    await user.keyboard('{ArrowRight}');
    expect(positions).toHaveFocus();
    expect(positions).toHaveAttribute('aria-selected', 'true');

    await user.keyboard('{ArrowLeft}');
    expect(history).toHaveFocus();
  });

  it('jumps with Home and End', async () => {
    const user = userEvent.setup();
    render(<Harness />);
    screen.getByRole('tab', { name: /Positions/ }).focus();
    await user.keyboard('{End}');
    expect(screen.getByRole('tab', { name: 'History' })).toHaveFocus();
    expect(screen.getByRole('tab', { name: 'History' })).toHaveAttribute('aria-selected', 'true');
    await user.keyboard('{Home}');
    expect(screen.getByRole('tab', { name: /Positions/ })).toHaveAttribute('aria-selected', 'true');
  });

  it('keeps a keepMounted panel in the DOM but hidden', () => {
    render(<Harness />);
    const hidden = screen.getByText('History content');
    expect(hidden).not.toBeVisible();
    expect(screen.getAllByRole('tabpanel')).toHaveLength(1);
  });

  it('works controlled', async () => {
    const user = userEvent.setup();
    const onValueChange = vi.fn();
    render(
      <Tabs value="a" onValueChange={onValueChange}>
        <TabList aria-label="Controlled">
          <Tab value="a">A</Tab>
          <Tab value="b">B</Tab>
        </TabList>
      </Tabs>,
    );
    await user.click(screen.getByRole('tab', { name: 'B' }));
    expect(onValueChange).toHaveBeenCalledWith('b');
    expect(screen.getByRole('tab', { name: 'A' })).toHaveAttribute('aria-selected', 'true');
  });

  it('keeps the first enabled tab reachable when the value matches no enabled tab', () => {
    const { rerender } = render(
      <Tabs value="gone">
        <TabList aria-label="Stale selection">
          <Tab value="a" disabled>
            A
          </Tab>
          <Tab value="b">B</Tab>
          <Tab value="c">C</Tab>
        </TabList>
      </Tabs>,
    );
    expect(screen.getByRole('tab', { name: 'A' })).toHaveAttribute('tabindex', '-1');
    expect(screen.getByRole('tab', { name: 'B' })).toHaveAttribute('tabindex', '0');
    expect(screen.getByRole('tab', { name: 'C' })).toHaveAttribute('tabindex', '-1');
    expect(screen.queryByRole('tab', { selected: true })).not.toBeInTheDocument();

    // Once a real tab is selected it becomes the only Tab stop again.
    rerender(
      <Tabs value="c">
        <TabList aria-label="Stale selection">
          <Tab value="a" disabled>
            A
          </Tab>
          <Tab value="b">B</Tab>
          <Tab value="c">C</Tab>
        </TabList>
      </Tabs>,
    );
    expect(screen.getByRole('tab', { name: 'B' })).toHaveAttribute('tabindex', '-1');
    expect(screen.getByRole('tab', { name: 'C' })).toHaveAttribute('tabindex', '0');
  });

  it('scrolls the tab it moves to into view', async () => {
    const user = userEvent.setup();
    const scrollIntoView = vi.fn();
    Element.prototype.scrollIntoView = scrollIntoView;
    try {
      render(<Harness />);
      screen.getByRole('tab', { name: /Positions/ }).focus();
      await user.keyboard('{End}');
      expect(scrollIntoView).toHaveBeenCalledTimes(1);
      expect(scrollIntoView.mock.instances[0]).toBe(screen.getByRole('tab', { name: 'History' }));
      expect(scrollIntoView).toHaveBeenCalledWith({ block: 'nearest', inline: 'nearest' });
    } finally {
      delete (Element.prototype as { scrollIntoView?: unknown }).scrollIntoView;
    }
  });
});
