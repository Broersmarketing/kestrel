import { act, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { formatMoney, formatMoneySigned, formatPercent } from '../../lib/format';
import { STARTING_CASH, TRADING_RULES, accountSummary, selectWorkingOrders, useChartStore, useTradingStore, useUiStore } from '../../store';
import { resetQuoteService } from '../../store/quotes';
import { fakeMarket, makeQuote } from '../../store/testing/fakeData';
import { TradingPanel } from './TradingPanel';
import { resetTradingTestState, seedOrder, stubPanelWidth } from './testSupport';

vi.mock('../../data', async () => ({
  ...(await import('../../store/testing/fakeData')).fakeDataModule,
}));

const trading = () => useTradingStore.getState();
const quantity = () => screen.getByRole('spinbutton', { name: /quantity/i });
const tab = (name: RegExp) => screen.getByRole('tab', { name });
const stat = (key: string): string => {
  const summary = screen.getByRole('group', { name: 'Account summary' });
  return summary.querySelector(`[data-stat="${key}"] dd`)?.textContent ?? '';
};
/** The table row (or card) that carries the "Chart <symbol>" button. */
const rowOf = (symbol: string): HTMLElement => {
  const button = screen.getAllByRole('button', { name: `Chart ${symbol}` })[0];
  const row = button.closest<HTMLElement>('tr, li');
  if (!row) throw new Error(`No row for ${symbol}`);
  return row;
};
const cells = (row: HTMLElement): string[] => Array.from(row.querySelectorAll('th, td')).map((cell) => cell.textContent?.trim() ?? '');
const dialog = (title: string): HTMLElement => {
  const found = screen.getAllByText(title).map((node) => node.closest('dialog')).find((node) => node !== null);
  if (!found) throw new Error(`No dialog titled ${title}`);
  return found;
};

beforeEach(() => {
  resetTradingTestState();
});

afterEach(() => {
  resetQuoteService();
  vi.unstubAllGlobals();
});

describe('header', () => {
  it('names the panel and labels it as pretend money', () => {
    render(<TradingPanel />);
    const panel = screen.getByRole('region', { name: 'Paper trading' });
    expect(within(panel).getByRole('heading', { level: 2, name: 'Paper trading' })).toBeInTheDocument();
    expect(within(panel).getByText('Pretend money')).toBeInTheDocument();
    expect(within(panel).getByText('Binance Spot · 3 s refresh')).toBeInTheDocument();
  });

  it('explains the rules of paper trading on request', async () => {
    const user = userEvent.setup();
    render(<TradingPanel />);

    expect(screen.queryByText(TRADING_RULES[0])).not.toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'How paper trading works' }));

    expect(screen.getByRole('heading', { name: 'How paper trading works' })).toBeInTheDocument();
    for (const rule of TRADING_RULES) expect(screen.getByText(rule)).toBeInTheDocument();
  });

  it('starts with the untouched paper balance', () => {
    render(<TradingPanel />);
    expect(stat('equity')).toBe(formatMoney(STARTING_CASH));
    expect(stat('cash')).toBe('$100,000.00');
    expect(stat('buying-power')).toBe('$100,000.00');
    expect(stat('unrealised')).toContain(formatMoneySigned(0));
    expect(stat('return')).toContain(formatPercent(0));
  });
});

describe('trading from the panel', () => {
  it('shows a filled market buy as a position, a history row and an updated account', async () => {
    const user = userEvent.setup();
    render(<TradingPanel />);

    expect(screen.getByText('No open positions')).toBeInTheDocument();
    await user.type(quantity(), '10');
    await user.click(screen.getByRole('button', { name: 'Buy 10 BTCUSDT at market' }));

    expect(tab(/positions/i)).toHaveTextContent('1');
    expect(tab(/history/i)).toHaveTextContent('1');
    const position = rowOf('BTCUSDT');
    expect(position).toHaveAttribute('aria-current', 'true');
    expect(cells(position).slice(0, 5)).toEqual(['BTCUSDTCrypto', 'Long 10', '200.01', '199.99', '$1,999.90']);
    expect(cells(position)[5]).toContain(formatMoneySigned(-0.2));
    expect(cells(position)[5]).toContain(formatPercent(-0.01));

    // The summary shows exactly what the engine computes for this ledger at these quotes.
    const expected = accountSummary(trading(), { BTCUSDT: makeQuote('BTCUSDT') });
    expect(expected.cash).toBeCloseTo(97_999.9, 2);
    expect(stat('equity')).toBe(formatMoney(expected.equity));
    expect(stat('cash')).toBe(formatMoney(expected.cash));
    expect(stat('buying-power')).toBe(formatMoney(expected.buyingPower));
    expect(stat('unrealised')).toContain(formatMoneySigned(expected.unrealizedPnl));
    expect(stat('realised')).toContain(formatMoneySigned(expected.realizedPnl));
    expect(stat('return')).toContain(formatPercent(expected.returnPct));

    await user.click(tab(/history/i));
    const fill = rowOf('BTCUSDT');
    expect(cells(fill).slice(1, 5)).toEqual(['BTCUSDT', 'Buy', '10', '200.01']);
    expect(screen.getByText('Total realised P&L')).toBeInTheDocument();
  });

  it('revalues the account when a held symbol is quoted differently', () => {
    seedOrder({ symbol: 'BTCUSDT', side: 'buy', type: 'market', qty: 10 });
    fakeMarket.setQuote('BTCUSDT', { price: 210 });
    resetQuoteService();
    render(<TradingPanel />);

    const expected = accountSummary(trading(), { BTCUSDT: makeQuote('BTCUSDT', { price: 210 }) });
    expect(expected.unrealizedPnl).toBeCloseTo(99.8, 2);
    expect(stat('equity')).toBe(formatMoney(expected.equity));
    expect(stat('unrealised')).toContain(formatMoneySigned(expected.unrealizedPnl));
    expect(cells(rowOf('BTCUSDT'))[3]).toBe('209.99');
  });

  it('lists limit and stop orders as working orders and cancels one', async () => {
    const user = userEvent.setup();
    render(<TradingPanel />);

    await user.type(quantity(), '5');
    await user.click(screen.getByRole('radio', { name: 'Limit' }));
    await user.click(screen.getByRole('button', { name: 'Buy 5 BTCUSDT limit 199.99' }));
    await user.click(screen.getByRole('radio', { name: 'Stop' }));
    await user.click(screen.getByRole('button', { name: 'Buy 5 BTCUSDT stop 200.02' }));

    expect(tab(/orders/i)).toHaveTextContent('2');
    expect(tab(/positions/i)).toHaveTextContent('0');
    await user.click(tab(/orders/i));

    const table = screen.getByRole('table');
    const rows = within(table).getAllByRole('button', { name: 'Chart BTCUSDT' }).map((button) => cells(button.closest('tr') as HTMLElement));
    // Newest first: the stop was placed last.
    expect(rows[0].slice(1, 6)).toEqual(['BTCUSDT', 'Buy', 'Stop', '5', '200.02']);
    expect(rows[1].slice(1, 6)).toEqual(['BTCUSDT', 'Buy', 'Limit', '5', '199.99']);
    expect(within(table).getAllByText('Working')).toHaveLength(2);

    await user.click(screen.getByRole('button', { name: 'Cancel limit buy order for BTCUSDT' }));

    expect(tab(/orders/i)).toHaveTextContent('1');
    expect(selectWorkingOrders(trading())).toMatchObject([{ type: 'stop' }]);
    expect(screen.queryByRole('button', { name: 'Cancel limit buy order for BTCUSDT' })).not.toBeInTheDocument();

    // Cancelled orders come back on request, without a cancel button.
    await user.click(screen.getByRole('checkbox', { name: 'Show cancelled and rejected' }));
    expect(screen.getByText('Cancelled')).toBeInTheDocument();
    expect(screen.getAllByRole('button', { name: /^Cancel .* order for BTCUSDT$/ })).toHaveLength(1);
  });

  it('cancels a single working order without a second question', async () => {
    const user = userEvent.setup();
    seedOrder({ symbol: 'BTCUSDT', side: 'buy', type: 'limit', qty: 5, limitPrice: 150 });
    act(() => {
      useUiStore.getState().setBottomPanelTab('orders');
    });
    render(<TradingPanel />);

    await user.click(screen.getByRole('button', { name: 'Cancel all' }));

    expect(selectWorkingOrders(trading())).toHaveLength(0);
    expect(screen.getByText('1 working order cancelled.')).toBeInTheDocument();
    expect(screen.getByText('No working orders')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Cancel all' })).toBeDisabled();
  });

  it('asks before cancelling several working orders', async () => {
    const user = userEvent.setup();
    seedOrder({ symbol: 'BTCUSDT', side: 'buy', type: 'limit', qty: 5, limitPrice: 150 });
    seedOrder({ symbol: 'ETHUSDT', side: 'buy', type: 'limit', qty: 2, limitPrice: 300 });
    render(<TradingPanel />);

    await user.click(screen.getByRole('button', { name: 'Paper account actions' }));
    await user.click(screen.getByRole('menuitem', { name: 'Cancel all working orders' }));

    const question = dialog('Cancel all working orders?');
    expect(question).toHaveTextContent('This cancels all 2 working orders in the paper account.');
    await user.click(within(question).getByRole('button', { name: 'Keep orders' }));
    expect(selectWorkingOrders(trading())).toHaveLength(2);

    await user.click(screen.getByRole('button', { name: 'Paper account actions' }));
    await user.click(screen.getByRole('menuitem', { name: 'Cancel all working orders' }));
    await user.click(within(dialog('Cancel all working orders?')).getByRole('button', { name: 'Cancel all orders' }));

    expect(selectWorkingOrders(trading())).toHaveLength(0);
    expect(screen.getByText('2 working orders cancelled.')).toBeInTheDocument();
    expect(screen.queryByText('Cancel all working orders?')).not.toBeInTheDocument();
  });

  it('disables "Cancel all working orders" when nothing is working', async () => {
    const user = userEvent.setup();
    render(<TradingPanel />);
    await user.click(screen.getByRole('button', { name: 'Paper account actions' }));
    expect(screen.getByRole('menuitem', { name: 'Cancel all working orders' })).toHaveAttribute('aria-disabled', 'true');
  });

  it('closes a position at market and records the realised result', async () => {
    const user = userEvent.setup();
    seedOrder({ symbol: 'BTCUSDT', side: 'buy', type: 'market', qty: 10 });
    render(<TradingPanel />);

    await user.click(screen.getByRole('button', { name: 'Close BTCUSDT position' }));

    expect(trading().positions).toEqual({});
    expect(screen.getByText('No open positions')).toBeInTheDocument();
    expect(tab(/history/i)).toHaveTextContent('2');
    expect(trading().account.realizedPnl).toBeCloseTo(-0.2, 2);
    expect(stat('realised')).toContain(formatMoneySigned(-0.2));
    expect(stat('cash')).toBe('$99,999.80');

    await user.click(tab(/history/i));
    const table = screen.getByRole('table');
    const newest = cells(within(table).getAllByRole('button', { name: 'Chart BTCUSDT' })[0].closest('tr') as HTMLElement);
    expect(newest.slice(1, 5)).toEqual(['BTCUSDT', 'Sell', '10', '199.99']);
    expect(newest[5]).toContain(formatMoneySigned(-0.2));
  });

  it('queues the closing order while the session is closed, and says so once', async () => {
    const user = userEvent.setup();
    seedOrder({ symbol: 'BTCUSDT', side: 'buy', type: 'market', qty: 10 });
    fakeMarket.setQuote('BTCUSDT', { marketOpen: false });
    resetQuoteService();
    render(<TradingPanel />);

    await user.click(screen.getByRole('button', { name: 'Close BTCUSDT position' }));
    expect(screen.getByText('The closing order for BTCUSDT is waiting. It will fill when the market opens.')).toBeInTheDocument();
    expect(trading().positions.BTCUSDT).toMatchObject({ qty: 10 });
    expect(selectWorkingOrders(trading())).toMatchObject([{ symbol: 'BTCUSDT', side: 'sell', type: 'market', qty: 10 }]);

    await user.click(screen.getByRole('button', { name: 'Close BTCUSDT position' }));
    expect(screen.getByText('A closing order for BTCUSDT is already waiting to fill.')).toBeInTheDocument();
    expect(selectWorkingOrders(trading())).toHaveLength(1);

    await user.click(tab(/orders/i));
    expect(screen.getByText('Waiting for open')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Dismiss message' }));
    expect(screen.queryByText('A closing order for BTCUSDT is already waiting to fill.')).not.toBeInTheDocument();
  });

  it('sends a position to the ticket as its closing order', async () => {
    const user = userEvent.setup();
    seedOrder({ symbol: 'ETHUSDT', side: 'buy', type: 'market', qty: 7 });
    render(<TradingPanel />);

    await user.click(screen.getByRole('button', { name: 'Trade ETHUSDT' }));

    expect(useChartStore.getState().symbol).toBe('ETHUSDT');
    expect(screen.getByRole('radio', { name: 'Sell' })).toBeChecked();
    expect(quantity()).toHaveValue('7');
    expect(quantity()).toHaveFocus();
    expect(screen.getByRole('button', { name: 'Sell 7 ETHUSDT at market' })).toBeInTheDocument();
  });

  it('charts the symbol of an activated row', async () => {
    const user = userEvent.setup();
    seedOrder({ symbol: 'ETHUSDT', side: 'buy', type: 'market', qty: 7 });
    render(<TradingPanel />);

    expect(rowOf('ETHUSDT')).not.toHaveAttribute('aria-current');
    await user.click(screen.getByRole('button', { name: 'Chart ETHUSDT' }));

    expect(useChartStore.getState().symbol).toBe('ETHUSDT');
    expect(rowOf('ETHUSDT')).toHaveAttribute('aria-current', 'true');
  });
});

describe('resetting the paper account', () => {
  it('asks first, keeps everything on cancel and erases everything on confirm', async () => {
    const user = userEvent.setup();
    seedOrder({ symbol: 'BTCUSDT', side: 'buy', type: 'market', qty: 10 });
    seedOrder({ symbol: 'ETHUSDT', side: 'buy', type: 'limit', qty: 2, limitPrice: 300 });
    render(<TradingPanel />);

    await user.click(screen.getByRole('button', { name: 'Paper account actions' }));
    await user.click(screen.getByRole('menuitem', { name: /reset paper account/i }));

    const question = dialog('Reset paper account?');
    expect(question).toHaveTextContent('returns cash to the starting balance of $100,000.00');
    expect(question).toHaveTextContent('It cannot be undone.');
    expect(within(question).getByRole('button', { name: 'Cancel' })).toHaveFocus();

    await user.click(within(question).getByRole('button', { name: 'Cancel' }));
    expect(screen.queryByText('Reset paper account?')).not.toBeInTheDocument();
    expect(trading().positions.BTCUSDT).toMatchObject({ qty: 10 });
    expect(trading().orders).toHaveLength(2);

    await user.click(screen.getByRole('button', { name: 'Paper account actions' }));
    await user.click(screen.getByRole('menuitem', { name: /reset paper account/i }));
    await user.click(within(dialog('Reset paper account?')).getByRole('button', { name: 'Reset account' }));

    expect(screen.queryByText('Reset paper account?')).not.toBeInTheDocument();
    expect(trading().positions).toEqual({});
    expect(trading().orders).toHaveLength(0);
    expect(trading().fills).toHaveLength(0);
    expect(trading().account.cash).toBe(STARTING_CASH);
    expect(stat('equity')).toBe('$100,000.00');
    expect(tab(/positions/i)).toHaveTextContent('0');
    expect(tab(/orders/i)).toHaveTextContent('0');
    expect(tab(/history/i)).toHaveTextContent('0');
    expect(screen.getByText('No open positions')).toBeInTheDocument();
    expect(screen.getByText('Paper account reset. Cash is back to $100,000.00.')).toBeInTheDocument();
  });
});

describe('tabs', () => {
  it('shows real empty states', async () => {
    const user = userEvent.setup();
    render(<TradingPanel />);

    expect(screen.getByText('Place a paper order to get started.')).toBeInTheDocument();
    await user.click(tab(/orders/i));
    expect(screen.getByText('No working orders')).toBeInTheDocument();
    await user.click(tab(/history/i));
    expect(screen.getByText('No fills yet')).toBeInTheDocument();
  });

  it('follows and updates the shared panel tab', async () => {
    const user = userEvent.setup();
    render(<TradingPanel />);
    expect(tab(/positions/i)).toHaveAttribute('aria-selected', 'true');

    act(() => {
      useUiStore.getState().setBottomPanelTab('history');
    });
    expect(tab(/history/i)).toHaveAttribute('aria-selected', 'true');

    await user.click(tab(/orders/i));
    expect(useUiStore.getState().bottomPanelTab).toBe('orders');

    // 'ticket' is not a table: the tables keep showing the last one.
    act(() => {
      useUiStore.getState().setBottomPanelTab('ticket');
    });
    expect(tab(/orders/i)).toHaveAttribute('aria-selected', 'true');
  });
});

describe('layout by variant and room', () => {
  beforeEach(() => {
    seedOrder({ symbol: 'BTCUSDT', side: 'buy', type: 'market', qty: 10 });
    seedOrder({ symbol: 'ETHUSDT', side: 'buy', type: 'limit', qty: 2, limitPrice: 300 });
  });

  it('renders tables and an inline ticket in a roomy dock', async () => {
    const user = userEvent.setup();
    render(<TradingPanel variant="dock" />);

    expect(screen.getByRole('region', { name: 'Paper trading' })).toHaveAttribute('data-ticket', 'inline');
    expect(screen.getByRole('table', { name: /open positions/i })).toBeInTheDocument();
    expect(screen.getByRole('columnheader', { name: 'Market value' })).toBeInTheDocument();
    expect(screen.queryByRole('list', { name: 'Open positions' })).not.toBeInTheDocument();
    expect(quantity()).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'New order' })).not.toBeInTheDocument();

    await user.click(tab(/orders/i));
    expect(screen.getByRole('table', { name: /orders/i })).toBeInTheDocument();
    await user.click(tab(/history/i));
    expect(screen.getByRole('table', { name: /paper fills/i })).toBeInTheDocument();
  });

  it('renders cards and the ticket first in the stack variant', async () => {
    const user = userEvent.setup();
    render(<TradingPanel variant="stack" />);

    const panel = screen.getByRole('region', { name: 'Paper trading' });
    expect(panel).toHaveAttribute('data-variant', 'stack');
    expect(panel).toHaveAttribute('data-ticket', 'stacked');
    expect(screen.queryByRole('table')).not.toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Order ticket' })).not.toHaveClass('k-visually-hidden');

    const positions = screen.getByRole('list', { name: 'Open positions' });
    expect(within(positions).getByText('Market value')).toBeInTheDocument();
    expect(within(positions).getByRole('button', { name: 'Close BTCUSDT position' })).toHaveTextContent('Close position');
    // The ticket comes before the tables in reading order.
    expect(quantity().compareDocumentPosition(positions) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();

    await user.click(tab(/orders/i));
    const orders = screen.getByRole('list', { name: 'Orders' });
    expect(within(orders).getByRole('button', { name: 'Cancel limit buy order for ETHUSDT' })).toHaveTextContent('Cancel order');
    expect(screen.getByRole('checkbox', { name: 'Show cancelled and rejected' })).toBeInTheDocument();

    await user.click(tab(/history/i));
    expect(screen.getByRole('list', { name: 'Fill history' })).toBeInTheDocument();
    expect(screen.queryByRole('table')).not.toBeInTheDocument();
  });

  it('drops the least important column when the tables area is tight', () => {
    stubPanelWidth(1000, 640);
    render(<TradingPanel />);

    expect(screen.getByRole('region', { name: 'Paper trading' })).toHaveAttribute('data-density', 'compact');
    expect(screen.getByRole('table', { name: /open positions/i })).toBeInTheDocument();
    expect(screen.queryByRole('columnheader', { name: 'Market value' })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Trade BTCUSDT' })).toBeInTheDocument();
  });

  it('moves the ticket into a drawer when the dock is too narrow for it', async () => {
    const user = userEvent.setup();
    stubPanelWidth(700);
    render(<TradingPanel />);

    expect(screen.getByRole('region', { name: 'Paper trading' })).toHaveAttribute('data-ticket', 'drawer');
    expect(screen.queryByRole('spinbutton')).not.toBeInTheDocument();
    expect(screen.getByRole('table', { name: /open positions/i })).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'New order' }));

    const drawer = dialog('Order ticket');
    expect(within(drawer).getByRole('spinbutton', { name: /quantity/i })).toHaveFocus();

    await user.type(within(drawer).getByRole('spinbutton', { name: /quantity/i }), '3');
    await user.click(within(drawer).getByRole('button', { name: 'Buy 3 BTCUSDT at market' }));
    expect(trading().positions.BTCUSDT).toMatchObject({ qty: 13 });
    expect(within(drawer).getByRole('status')).toHaveTextContent('Paper order filled: bought 3 BTCUSDT at 200.01.');
  });

  it('opens the drawer for a prefill and uses cards when the dock is very narrow', async () => {
    const user = userEvent.setup();
    stubPanelWidth(520);
    render(<TradingPanel />);

    expect(screen.queryByRole('table')).not.toBeInTheDocument();
    await user.click(within(screen.getByRole('list', { name: 'Open positions' })).getByRole('button', { name: 'Trade BTCUSDT' }));

    const drawer = dialog('Order ticket');
    expect(within(drawer).getByRole('radio', { name: 'Sell' })).toBeChecked();
    expect(within(drawer).getByRole('spinbutton', { name: /quantity/i })).toHaveValue('10');
    expect(useUiStore.getState().orderTicketPrefill).toBeNull();
  });

  it('opens the drawer when the shell switches to the ticket tab, but not for a leftover ticket tab', async () => {
    const user = userEvent.setup();
    stubPanelWidth(700);
    // The interface store starts on the ticket tab: in a narrow dock that must not open a drawer.
    expect(useUiStore.getState().bottomPanelTab).toBe('ticket');
    render(<TradingPanel />);
    expect(screen.queryByText('Order ticket')).not.toBeInTheDocument();
    expect(useUiStore.getState().bottomPanelTab).toBe('positions');

    act(() => {
      useUiStore.getState().setBottomPanelTab('ticket');
    });
    const drawer = dialog('Order ticket');
    expect(within(drawer).getByRole('spinbutton', { name: /quantity/i })).toBeInTheDocument();

    // Closing leaves the ticket tab, so the same request opens the drawer again.
    await user.click(within(drawer).getByRole('button', { name: /close/i }));
    expect(screen.queryByText('Order ticket')).not.toBeInTheDocument();
    expect(useUiStore.getState().bottomPanelTab).toBe('positions');

    act(() => {
      useUiStore.getState().setBottomPanelTab('ticket');
    });
    expect(dialog('Order ticket')).toBeInTheDocument();
  });
});
