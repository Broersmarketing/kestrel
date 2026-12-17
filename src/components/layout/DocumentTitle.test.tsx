import { act, render } from '@testing-library/react';
import { installFakeSources, loadFakeQuotes } from '../../data/testing';
import type { FakeSources } from '../../data/testing';
import { getLatestQuote, useChartStore } from '../../store';
import { resetQuoteService } from '../../store/quotes';
import type { Quote } from '../../types';
import { resetApp } from '../common/testing/resetApp';
import { DocumentTitle, formatDocumentTitle } from './DocumentTitle';

function quote(overrides: Partial<Quote>): Quote {
  return {
    symbol: 'BTCUSDT',
    price: 231.4,
    bid: 231.39,
    ask: 231.41,
    time: 0,
    prevClose: 230.2,
    change: 1.2,
    changePct: 0.52,
    dayOpen: 230,
    dayHigh: 232,
    dayLow: 229,
    dayVolume: 1,
    marketOpen: true,
    ...overrides,
  };
}

let source: FakeSources;

beforeEach(async () => {
  resetApp();
  resetQuoteService();
  source = installFakeSources();
  await loadFakeQuotes(['BTCUSDT', 'ETHUSDT']);
});

afterEach(() => {
  vi.useRealTimers();
  source.uninstall();
});

describe('formatDocumentTitle', () => {
  it('shows ticker, price and signed change, and says how fresh the data is', () => {
    expect(formatDocumentTitle('BTCUSDT', quote({}))).toBe('BTCUSDT 231.40 +0.52% – Kestrel (3 s refresh)');
    expect(formatDocumentTitle('DOGEUSDT', quote({ symbol: 'DOGEUSDT', price: 1.15154, changePct: -0.031 }))).toBe('DOGEUSDT 1.15154 −0.03% – Kestrel (3 s refresh)');
    expect(formatDocumentTitle('BTCUSDT', null)).toBe('BTCUSDT – Kestrel (3 s refresh)');
  });
});

describe('DocumentTitle', () => {
  it('writes the title, spaces updates a second apart and restores the original on unmount', () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-03-02T15:00:00Z'));
    document.title = 'Original';
    const { unmount } = render(<DocumentTitle />);
    expect(getLatestQuote('BTCUSDT')).not.toBeNull();
    expect(document.title).toBe(formatDocumentTitle('BTCUSDT', getLatestQuote('BTCUSDT')));

    // A change right after a write waits for the rest of the second.
    act(() => {
      useChartStore.getState().setSymbol('ETHUSDT');
    });
    expect(document.title).toMatch(/^BTCUSDT /);
    act(() => {
      vi.advanceTimersByTime(1000);
    });
    expect(document.title).toMatch(/^ETHUSDT [\d,.]+ [+−]?\d+\.\d{2}% – Kestrel \(3 s refresh\)$/);

    unmount();
    expect(document.title).toBe('Original');
  });
});

describe('DocumentTitle before any price has arrived', () => {
  it('shows only the ticker instead of a made-up price', () => {
    source.uninstall();
    resetQuoteService();
    source = installFakeSources();
    document.title = 'Original';
    const { unmount } = render(<DocumentTitle />);
    expect(document.title).toBe('BTCUSDT – Kestrel (3 s refresh)');
    unmount();
  });
});
