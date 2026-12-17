import { act, render, screen } from '@testing-library/react';
import { installFakeSources, loadFakeQuotes } from '../../data/testing';
import type { FakeSources } from '../../data/testing';
import { useTradingStore } from '../../store';
import { resetQuoteService } from '../../store/quotes';
import type { Fill, Order } from '../../store';
import { Toaster } from '../../ui';
import { resetApp } from '../common/testing/resetApp';
import { TradeToasts, cancelledToast, fillToast, placedToast, rejectionToast } from './TradeToasts';

const trading = () => useTradingStore.getState();

function order(overrides: Partial<Order> = {}): Order {
  return { id: 'o1', symbol: 'BTCUSDT', side: 'buy', type: 'limit', qty: 10, limitPrice: 230, status: 'working', createdAt: 0, updatedAt: 0, ...overrides };
}

let source: FakeSources;

beforeEach(async () => {
  resetApp();
  resetQuoteService();
  source = installFakeSources();
  await loadFakeQuotes(['BTCUSDT', 'DOTUSDT']);
});

afterEach(() => {
  source.uninstall();
});

describe('toast wording', () => {
  it('describes a fill with side, quantity, symbol and price, and says it is a paper fill', () => {
    const fill: Fill = { id: 'f1', orderId: 'o1', symbol: 'BTCUSDT', side: 'buy', qty: 10, price: 231.4, time: 0, realizedPnl: 0 };
    expect(fillToast(fill)).toEqual({ title: 'Bought 10 BTCUSDT at 231.40 – paper fill', tone: 'success' });
    expect(fillToast({ ...fill, side: 'sell', symbol: 'DOGEUSDT', qty: 25000, price: 1.15432, realizedPnl: -12.5 })).toEqual({
      title: 'Sold 25,000 DOGEUSDT at 1.15432 – paper fill',
      tone: 'success',
      description: 'Realised paper P&L −$12.50',
    });
  });

  it('reports rejections in the danger tone with the reason', () => {
    expect(rejectionToast(order({ status: 'rejected', rejectReason: 'Not enough buying power.' }))).toEqual({
      title: 'Order rejected: Buy 10 BTCUSDT, limit 230.00',
      description: 'Not enough buying power.',
      tone: 'danger',
    });
  });

  it('describes placed and cancelled orders', () => {
    expect(placedToast(order()).title).toBe('Order placed: Buy 10 BTCUSDT, limit 230.00');
    expect(placedToast(order({ type: 'market', limitPrice: undefined })).description).toMatch(/market to open/);
    expect(placedToast(order({ type: 'stop', side: 'sell', limitPrice: undefined, stopPrice: 220 })).title).toBe('Order placed: Sell 10 BTCUSDT, stop 220.00');
    expect(cancelledToast([order()]).title).toBe('Order cancelled: Buy 10 BTCUSDT, limit 230.00');
    expect(cancelledToast([order(), order({ id: 'o2' }), order({ id: 'o3' })]).title).toBe('3 orders cancelled');
  });
});

describe('TradeToasts wiring', () => {
  function setup() {
    return render(
      <>
        <TradeToasts />
        <Toaster />
      </>,
    );
  }

  it('toasts a paper fill when a market order executes', () => {
    setup();
    // Crypto trades around the clock, so a market order fills at once whatever the time is.
    let outcome: ReturnType<ReturnType<typeof trading>['placeOrder']> | undefined;
    act(() => {
      outcome = trading().placeOrder({ symbol: 'BTCUSDT', side: 'buy', type: 'market', qty: 0.01 });
    });
    expect(outcome?.ok).toBe(true);
    expect(trading().fills).toHaveLength(1);
    const toastText = screen.getByText(/^Bought 0\.01 BTCUSDT at [\d,]+\.\d{2} – paper fill$/);
    expect(toastText.closest('.k-toast')).toHaveAttribute('data-tone', 'success');
  });

  it('toasts a rejection as an alert with the engine reason', () => {
    setup();
    act(() => {
      trading().placeOrder({ symbol: 'BTCUSDT', side: 'buy', type: 'market', qty: 1000 });
    });
    const rejected = trading().orders.find((entry) => entry.status === 'rejected');
    expect(rejected?.rejectReason).toBeTruthy();
    const alert = screen.getByRole('alert');
    expect(alert).toHaveTextContent('Order rejected: Buy 1,000 BTCUSDT at market');
    expect(alert).toHaveTextContent(rejected?.rejectReason ?? '');
    expect(alert.querySelector('.k-toast')).toHaveAttribute('data-tone', 'danger');
  });

  it('toasts a working order once and reports a batch of cancellations together', async () => {
    setup();
    act(() => {
      trading().placeOrder({ symbol: 'BTCUSDT', side: 'buy', type: 'limit', qty: 0.01, limitPrice: 1000 });
      trading().placeOrder({ symbol: 'DOTUSDT', side: 'buy', type: 'limit', qty: 0.01, limitPrice: 100 });
    });
    expect(screen.getAllByText(/^Order placed: Buy 0\.01 /)).toHaveLength(2);
    await act(async () => {
      trading().cancelAllOrders();
      await Promise.resolve();
    });
    expect(screen.getByText('2 orders cancelled')).toBeInTheDocument();
  });

  it('stops toasting after unmount', () => {
    const { unmount } = setup();
    unmount();
    render(<Toaster />);
    act(() => {
      trading().placeOrder({ symbol: 'BTCUSDT', side: 'buy', type: 'market', qty: 0.01 });
    });
    expect(screen.queryByText(/paper fill/)).not.toBeInTheDocument();
  });
});
