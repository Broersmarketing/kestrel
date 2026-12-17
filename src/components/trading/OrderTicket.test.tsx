import { act, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { selectWorkingOrders, useChartStore, useTradingStore, useUiStore } from '../../store';
import { resetQuoteService } from '../../store/quotes';
import { fakeMarket } from '../../store/testing/fakeData';
import { OrderTicket } from './OrderTicket';
import { resetTradingTestState, seedOrder } from './testSupport';
import { useTicketStore } from './ticketStore';

const session = vi.hoisted(() => ({ next: null as { at: number; opens: boolean } | null }));

vi.mock('../../data', async () => ({
  ...(await import('../../store/testing/fakeData')).fakeDataModule,
  nextSessionChange: () => session.next,
}));

const trading = () => useTradingStore.getState();
const quantity = () => screen.getByRole('spinbutton', { name: /quantity/i });
const submit = () => within(screen.getByRole('form', { name: 'Order ticket' })).getByRole('button', { name: /^(buy|sell) /i });
const status = () => screen.getByRole('status');
const estimate = (label: string): string => {
  const list = screen.getByLabelText('Order estimate');
  const term = within(list).getByText(label);
  return term.nextElementSibling?.textContent ?? '';
};

beforeEach(() => {
  session.next = null;
  resetTradingTestState();
});

afterEach(() => {
  resetQuoteService();
});

describe('placing orders', () => {
  it('fills a market buy at the quoted price and confirms it', async () => {
    const user = userEvent.setup();
    render(<OrderTicket />);

    await user.type(quantity(), '10');
    expect(submit()).toHaveTextContent('Buy 10 AAPL at market');
    expect(estimate('Estimated fill price')).toBe('200.01');
    expect(estimate('Order value')).toBe('$2,000.10');
    expect(estimate('Buying power after')).toBe('$97,999.90');
    expect(estimate('Resulting position')).toBe('Long 10 shares');

    await user.click(submit());

    expect(status()).toHaveTextContent('Paper order filled: bought 10 AAPL at 200.01.');
    expect(trading().positions.AAPL).toMatchObject({ qty: 10, avgPrice: 200.01 });
    expect(trading().fills).toHaveLength(1);
    // The ticket keeps its values so the same order can be repeated or adjusted.
    expect(quantity()).toHaveValue('10');
  });

  it('places a limit order as a working order, starting from the bid', async () => {
    const user = userEvent.setup();
    render(<OrderTicket />);

    await user.click(screen.getByRole('radio', { name: 'Limit' }));
    const price = screen.getByRole('spinbutton', { name: /limit price/i });
    expect(price).toHaveValue('199.99');
    await user.type(quantity(), '5');
    expect(submit()).toHaveTextContent('Buy 5 AAPL limit 199.99');
    await user.click(submit());

    expect(status()).toHaveTextContent('Paper limit buy for 5 AAPL at 199.99 is working.');
    expect(selectWorkingOrders(trading())).toMatchObject([{ symbol: 'AAPL', side: 'buy', type: 'limit', qty: 5, limitPrice: 199.99 }]);
    expect(trading().positions).toEqual({});
  });

  it('places a stop order as a working order, one tick beyond the trigger side', async () => {
    const user = userEvent.setup();
    seedOrder({ symbol: 'AAPL', side: 'buy', type: 'market', qty: 10 });
    render(<OrderTicket />);

    await user.click(screen.getByRole('radio', { name: 'Sell' }));
    await user.click(screen.getByRole('radio', { name: 'Stop' }));
    expect(screen.getByRole('spinbutton', { name: /stop price/i })).toHaveValue('199.98');
    await user.type(quantity(), '10');
    expect(estimate('Resulting position')).toBe('Flat');
    await user.click(submit());

    expect(status()).toHaveTextContent('Paper stop sell for 10 AAPL at 199.98 is working.');
    expect(selectWorkingOrders(trading())).toMatchObject([{ side: 'sell', type: 'stop', qty: 10, stopPrice: 199.98 }]);
  });

  it('follows the side with the suggested price until the price is edited', async () => {
    const user = userEvent.setup();
    render(<OrderTicket />);

    await user.click(screen.getByRole('radio', { name: 'Limit' }));
    const price = () => screen.getByRole('spinbutton', { name: /limit price/i });
    await user.click(screen.getByRole('radio', { name: 'Sell' }));
    expect(price()).toHaveValue('200.01');

    await user.clear(price());
    await user.type(price(), '210');
    await user.click(screen.getByRole('radio', { name: 'Buy' }));
    expect(useTicketStore.getState().limitPrice).toBe(210);
  });

  it('warns that a marketable limit fills at the quote, not at the limit', async () => {
    const user = userEvent.setup();
    render(<OrderTicket />);

    await user.click(screen.getByRole('radio', { name: 'Limit' }));
    const price = screen.getByRole('spinbutton', { name: /limit price/i });
    await user.clear(price);
    await user.type(price, '250');
    await user.type(quantity(), '2');

    expect(screen.getByText(/this limit is already marketable/i)).toHaveTextContent('at the last price (200.01 now), not at your limit');
    expect(estimate('Estimated fill price')).toBe('200.01');
  });

  it('says how an off-tick price will be rounded', async () => {
    const user = userEvent.setup();
    render(<OrderTicket />);

    await user.click(screen.getByRole('radio', { name: 'Limit' }));
    const price = screen.getByRole('spinbutton', { name: /limit price/i });
    await user.clear(price);
    await user.type(price, '199.994');

    expect(screen.getByText('Will be rounded to 199.99, the nearest 0.01 tick.')).toBeInTheDocument();
  });
});

describe('validation', () => {
  it('asks for a quantity when the form is submitted empty, and focuses the field', async () => {
    const user = userEvent.setup();
    render(<OrderTicket />);

    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    await user.click(submit());

    expect(screen.getByRole('alert')).toHaveTextContent('Enter a quantity.');
    expect(quantity()).toHaveFocus();
    expect(quantity()).toBeInvalid();
    expect(status()).toHaveTextContent('Order not placed. Enter a quantity.');
    expect(trading().orders).toHaveLength(0);
  });

  it('refuses a zero quantity', async () => {
    const user = userEvent.setup();
    render(<OrderTicket />);

    await user.type(quantity(), '0');
    expect(screen.getByRole('alert')).toHaveTextContent('Quantity must be greater than zero.');
    await user.click(submit());
    expect(trading().orders).toHaveLength(0);
  });

  it('refuses fractional shares and keeps the message after the field loses focus', async () => {
    const user = userEvent.setup();
    render(<OrderTicket />);

    await user.type(quantity(), '1.5');
    expect(screen.getByRole('alert')).toHaveTextContent('Quantity must be a whole number for AAPL.');
    await user.click(submit());

    expect(screen.getByRole('alert')).toHaveTextContent('Quantity must be a whole number for AAPL.');
    expect(trading().orders).toHaveLength(0);
  });

  it('refuses more decimals than the instrument allows', async () => {
    const user = userEvent.setup();
    act(() => {
      useChartStore.getState().setSymbol('BTCUSDT');
    });
    render(<OrderTicket />);

    await user.type(quantity(), '0.12345');
    expect(screen.getByRole('alert')).toHaveTextContent('Quantity can have at most 4 decimal places for BTCUSDT.');

    await user.clear(quantity());
    await user.type(quantity(), '0.1234');
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('asks for a missing limit price', async () => {
    const user = userEvent.setup();
    render(<OrderTicket />);

    await user.click(screen.getByRole('radio', { name: 'Limit' }));
    await user.type(quantity(), '5');
    const price = screen.getByRole('spinbutton', { name: /limit price/i });
    await user.clear(price);
    await user.click(submit());

    expect(screen.getByRole('alert')).toHaveTextContent('Enter a limit price.');
    expect(screen.getByRole('spinbutton', { name: /limit price/i })).toHaveFocus();
    expect(trading().orders).toHaveLength(0);
  });

  it('asks for a missing stop price', async () => {
    const user = userEvent.setup();
    render(<OrderTicket />);

    await user.click(screen.getByRole('radio', { name: 'Stop' }));
    await user.type(quantity(), '5');
    await user.clear(screen.getByRole('spinbutton', { name: /stop price/i }));
    await user.click(submit());

    expect(screen.getByRole('alert')).toHaveTextContent('Enter a stop price.');
    expect(trading().orders).toHaveLength(0);
  });

  it('refuses an order the account cannot pay for', async () => {
    const user = userEvent.setup();
    render(<OrderTicket />);

    await user.type(quantity(), '1000');
    expect(screen.getByRole('alert')).toHaveTextContent(
      'Not enough buying power: this order needs $200,010.00 but only $100,000.00 is available.',
    );
    expect(estimate('Order value')).toBe('—');
    await user.click(submit());

    expect(status()).toHaveTextContent('Order not placed. Not enough buying power');
    expect(trading().orders).toHaveLength(0);
    expect(trading().positions).toEqual({});
  });

  it('clears the message as soon as the value is valid', async () => {
    const user = userEvent.setup();
    render(<OrderTicket />);

    await user.type(quantity(), '1000');
    expect(screen.getByRole('alert')).toBeInTheDocument();
    await user.clear(quantity());
    await user.type(quantity(), '100');
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    expect(quantity()).toBeValid();
  });
});

describe('quick sizes', () => {
  it('sets the quantity to a share of buying power, rounded down', async () => {
    const user = userEvent.setup();
    render(<OrderTicket />);

    await user.click(screen.getByRole('button', { name: '50% of buying power' }));
    expect(quantity()).toHaveValue('249');
    expect(quantity()).toHaveFocus();

    await user.click(screen.getByRole('button', { name: '25% of buying power' }));
    expect(quantity()).toHaveValue('124');

    await user.click(screen.getByRole('button', { name: '100% of buying power' }));
    expect(quantity()).toHaveValue('499');
    // The largest size is still an order the engine accepts.
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('uses the instrument precision for fractional instruments', async () => {
    const user = userEvent.setup();
    act(() => {
      useChartStore.getState().setSymbol('BTCUSDT');
    });
    render(<OrderTicket />);

    await user.click(screen.getByRole('button', { name: '25% of buying power' }));
    expect(useTicketStore.getState().qty).toBe(0.3846);
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('offers the open position size only on the side that closes it', async () => {
    const user = userEvent.setup();
    seedOrder({ symbol: 'AAPL', side: 'buy', type: 'market', qty: 12 });
    render(<OrderTicket />);

    expect(screen.queryByRole('button', { name: /position size/i })).not.toBeInTheDocument();
    await user.click(screen.getByRole('radio', { name: 'Sell' }));
    await user.click(screen.getByRole('button', { name: 'Position size: 12 shares' }));

    expect(quantity()).toHaveValue('12');
    expect(estimate('Resulting position')).toBe('Flat');
  });

  it('disables the sizes when nothing is affordable', () => {
    seedOrder({ symbol: 'AAPL', side: 'buy', type: 'market', qty: 499 });
    act(() => {
      useChartStore.getState().setSymbol('SPY');
    });
    render(<OrderTicket />);

    expect(screen.getByRole('button', { name: '25% of buying power' })).toBeDisabled();
    expect(screen.getByRole('button', { name: '100% of buying power' })).toBeDisabled();
  });
});

describe('session state', () => {
  it('shows the last price, its source and the open session', () => {
    session.next = { at: Date.now() + 60 * 60 * 1000, opens: false };
    render(<OrderTicket />);

    expect(screen.getByText('Yahoo Finance · 15 s refresh')).toBeInTheDocument();
    expect(screen.getByText('Last price')).toBeInTheDocument();
    expect(screen.getByText('200.00')).toBeInTheDocument();
    expect(screen.queryByText('Bid')).not.toBeInTheDocument();
    expect(screen.queryByText('Ask')).not.toBeInTheDocument();
    expect(screen.getByText('Session open')).toBeInTheDocument();
    expect(screen.getByText(/^Closes /)).toBeInTheDocument();
    expect(screen.queryByText(/session closed/i)).not.toBeInTheDocument();
  });

  it('explains that an order placed while the session is closed will wait', async () => {
    const user = userEvent.setup();
    fakeMarket.setQuote('AAPL', { marketOpen: false });
    session.next = { at: Date.now() + 48 * 60 * 60 * 1000, opens: true };
    render(<OrderTicket />);

    expect(screen.getByText('Session closed')).toBeInTheDocument();
    expect(screen.getByText(/^Opens /)).toBeInTheDocument();
    expect(screen.getByText('Market closed - this order will wait and fill when the market opens.')).toBeInTheDocument();

    await user.type(quantity(), '10');
    await user.click(submit());

    expect(status()).toHaveTextContent('Paper market buy for 10 AAPL is waiting. It will fill when the market opens.');
    expect(selectWorkingOrders(trading())).toMatchObject([{ symbol: 'AAPL', type: 'market', qty: 10 }]);
    expect(trading().positions).toEqual({});
  });

  it('says an around-the-clock instrument never closes', () => {
    act(() => {
      useChartStore.getState().setSymbol('BTCUSDT');
    });
    render(<OrderTicket />);
    expect(screen.getByText('Trades around the clock')).toBeInTheDocument();
  });
});

describe('view-only instruments', () => {
  it('replaces the form with an explanation and a tradable alternative', async () => {
    const user = userEvent.setup();
    act(() => {
      useChartStore.getState().setSymbol('SPX');
    });
    render(<OrderTicket />);

    expect(screen.getByText('SPX is view-only')).toBeInTheDocument();
    expect(screen.getByText(/indices can be charted but not paper-traded/i)).toHaveTextContent('SPY (S&P 500 ETF)');
    expect(screen.queryByRole('spinbutton')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /at market/i })).not.toBeInTheDocument();
    // The price stays visible and labelled with its source.
    expect(screen.getByText('Yahoo Finance · 15 s refresh')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Chart SPY' }));

    expect(useChartStore.getState().symbol).toBe('SPY');
    expect(quantity()).toBeInTheDocument();
    expect(submit()).toHaveTextContent('Buy SPY at market');
  });
});

describe('prefill requests', () => {
  it('applies a prefill, charts its symbol, clears the request and focuses the quantity', () => {
    render(<OrderTicket />);

    act(() => {
      useUiStore.getState().prefillOrderTicket({ symbol: 'MSFT', side: 'sell', type: 'limit', price: 410, qty: 3 });
    });

    expect(useChartStore.getState().symbol).toBe('MSFT');
    expect(useUiStore.getState().orderTicketPrefill).toBeNull();
    expect(screen.getByRole('radio', { name: 'Sell' })).toBeChecked();
    expect(screen.getByRole('radio', { name: 'Limit' })).toBeChecked();
    expect(quantity()).toHaveValue('3');
    expect(screen.getByRole('spinbutton', { name: /limit price/i })).toHaveValue('410.00');
    expect(quantity()).toHaveFocus();
    expect(screen.getByRole('button', { name: 'Sell 3 MSFT limit 410.00' })).toBeInTheDocument();
  });

  it('consumes a prefill that was requested before the ticket mounted', () => {
    act(() => {
      useUiStore.getState().prefillOrderTicket({ side: 'buy', qty: 25 });
    });
    render(<OrderTicket />);

    expect(useUiStore.getState().orderTicketPrefill).toBeNull();
    expect(quantity()).toHaveValue('25');
    expect(submit()).toHaveTextContent('Buy 25 AAPL at market');
  });

  it('keeps a prefilled price when the quote would suggest another', () => {
    render(<OrderTicket />);
    act(() => {
      useUiStore.getState().prefillOrderTicket({ type: 'stop', side: 'buy', price: 215.5 });
    });
    expect(screen.getByRole('spinbutton', { name: /stop price/i })).toHaveValue('215.50');
  });

  it('moves from a view-only symbol to the prefilled tradable one', () => {
    act(() => {
      useChartStore.getState().setSymbol('SPX');
    });
    render(<OrderTicket />);
    act(() => {
      useUiStore.getState().prefillOrderTicket({ symbol: 'SPY', qty: 4 });
    });

    expect(quantity()).toHaveValue('4');
    expect(quantity()).toHaveFocus();
  });
});

describe('structure', () => {
  it('names the form, even when its heading is visually hidden', () => {
    const { rerender } = render(<OrderTicket />);
    expect(screen.getByRole('heading', { name: 'Order ticket' })).not.toHaveClass('k-visually-hidden');

    rerender(<OrderTicket hideHeading />);
    expect(screen.getByRole('heading', { name: 'Order ticket' })).toHaveClass('k-visually-hidden');
    expect(screen.getByRole('form', { name: 'Order ticket' })).toBeInTheDocument();
  });

  it('labels every control', () => {
    render(<OrderTicket />);
    expect(screen.getByRole('radiogroup', { name: 'Side' })).toBeInTheDocument();
    expect(screen.getByRole('radiogroup', { name: 'Order type' })).toBeInTheDocument();
    expect(screen.getByRole('group', { name: 'Buying power' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Increase quantity' })).toBeInTheDocument();
    expect(quantity()).toBeRequired();
  });

  it('keeps the draft when the ticket is unmounted and mounted again', async () => {
    const user = userEvent.setup();
    const first = render(<OrderTicket />);
    await user.click(screen.getByRole('radio', { name: 'Sell' }));
    await user.type(quantity(), '7');
    first.unmount();

    render(<OrderTicket />);
    expect(screen.getByRole('radio', { name: 'Sell' })).toBeChecked();
    expect(quantity()).toHaveValue('7');
  });
});
