/**
 * Shared set-up for the trading panel's component tests. Test-only: never imported by
 * application code.
 *
 * Each test file replaces the market-data layer with the store's test double, so that every
 * quote is under the test's control (AAPL is quoted 199.99 / 200.01 unless a test changes it):
 *
 *   vi.mock('../../data', async () => ({
 *     ...(await import('../../store/testing/fakeData')).fakeDataModule,
 *     nextSessionChange: () => null,
 *   }));
 */
import { resetChartStore, resetTradingStore, resetUiStore, useTradingStore } from '../../store';
import type { OrderDraft } from '../../store';
import { resetQuoteService } from '../../store/quotes';
import { fakeMarket } from '../../store/testing/fakeData';
import { resetTicketStore } from './ticketStore';

/** Returns every store, the fake market and the quote service to their initial state. */
export function resetTradingTestState(): void {
  localStorage.clear();
  fakeMarket.reset();
  resetQuoteService();
  resetTradingStore();
  resetUiStore();
  resetChartStore();
  resetTicketStore();
}

/** Places an order straight through the store and fails loudly when the engine refuses it. */
export function seedOrder(draft: OrderDraft): void {
  const outcome = useTradingStore.getState().placeOrder(draft);
  if (!outcome.ok) throw new Error(`Test order was refused: ${outcome.message}`);
}

/**
 * jsdom has no layout, so the panel measures no width and falls back to its roomy layout. This
 * installs a ResizeObserver that reports `panelWidth` for the panel and `tablesWidth` for its
 * tables area as soon as they are observed. Undo it with `vi.unstubAllGlobals()`.
 */
export function stubPanelWidth(panelWidth: number, tablesWidth: number = panelWidth): void {
  class FakeResizeObserver {
    private readonly callback: ResizeObserverCallback;

    constructor(callback: ResizeObserverCallback) {
      this.callback = callback;
    }

    observe(target: Element): void {
      const width = target.classList.contains('k-trade') ? panelWidth : target.classList.contains('k-trade__tables') ? tablesWidth : null;
      if (width === null) return;
      const entry = { target, contentRect: { width } } as unknown as ResizeObserverEntry;
      this.callback([entry], this as unknown as ResizeObserver);
    }

    unobserve(): void {}

    disconnect(): void {}
  }
  vi.stubGlobal('ResizeObserver', FakeResizeObserver);
}
