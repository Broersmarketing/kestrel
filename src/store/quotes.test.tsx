import { StrictMode } from 'react';
import { act, render } from '@testing-library/react';
import type { Quote } from '../types';
import {
  QUOTE_TICK_MS,
  getLatestQuote,
  quoteServiceStats,
  resetQuoteService,
  subscribeQuotes,
  useQuote,
  useQuotes,
} from './quotes';
import { fakeMarket } from './testing/fakeData';

vi.mock('../data', async () => (await import('./testing/fakeData')).fakeDataModule);

let hidden = false;

function setHidden(value: boolean): void {
  hidden = value;
  document.dispatchEvent(new Event('visibilitychange'));
}

function tick(times = 1): void {
  vi.advanceTimersByTime(QUOTE_TICK_MS * times);
}

beforeAll(() => {
  Object.defineProperty(document, 'hidden', { configurable: true, get: () => hidden });
});

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date('2026-03-02T15:00:00Z'));
  hidden = false;
  fakeMarket.reset();
  resetQuoteService();
});

afterEach(() => {
  resetQuoteService();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('subscribeQuotes', () => {
  it('has the first value synchronously and does not call the listener for it', () => {
    const listener = vi.fn();
    const unsubscribe = subscribeQuotes(['BTCUSDT'], listener);
    expect(getLatestQuote('BTCUSDT')).toMatchObject({ symbol: 'BTCUSDT', price: 200 });
    expect(listener).not.toHaveBeenCalled();
    unsubscribe();
  });

  it('computes only subscribed symbols, once each per tick, however many subscribers share them', () => {
    const a = subscribeQuotes(['BTCUSDT', 'ETHUSDT'], vi.fn());
    const b = subscribeQuotes(['ETHUSDT', 'SOLUSDT'], vi.fn());
    const c = subscribeQuotes(['ethusdt'], vi.fn());
    expect(quoteServiceStats().symbols.sort()).toEqual(['BTCUSDT', 'ETHUSDT', 'SOLUSDT']);

    fakeMarket.clearCalls();
    tick();
    expect(fakeMarket.quoteCalls().slice().sort()).toEqual(['BTCUSDT', 'ETHUSDT', 'SOLUSDT']);

    a();
    fakeMarket.clearCalls();
    tick();
    expect(fakeMarket.quoteCalls().slice().sort()).toEqual(['ETHUSDT', 'SOLUSDT']);

    b();
    fakeMarket.clearCalls();
    tick();
    expect(fakeMarket.quoteCalls()).toEqual(['ETHUSDT']);

    c();
    fakeMarket.clearCalls();
    tick(5);
    expect(fakeMarket.quoteCalls()).toEqual([]);
  });

  it('runs the ticker only while something is subscribed', () => {
    expect(quoteServiceStats()).toEqual({ symbols: [], subscriptions: 0, ticking: false });
    expect(vi.getTimerCount()).toBe(0);
    const first = subscribeQuotes(['BTCUSDT'], vi.fn());
    const second = subscribeQuotes(['BTCUSDT'], vi.fn());
    expect(quoteServiceStats()).toEqual({ symbols: ['BTCUSDT'], subscriptions: 2, ticking: true });
    expect(vi.getTimerCount()).toBe(1);
    first();
    expect(quoteServiceStats().ticking).toBe(true);
    second();
    expect(quoteServiceStats()).toEqual({ symbols: [], subscriptions: 0, ticking: false });
    expect(vi.getTimerCount()).toBe(0);
  });

  it('tolerates unsubscribing twice', () => {
    const first = subscribeQuotes(['BTCUSDT'], vi.fn());
    const second = subscribeQuotes(['BTCUSDT'], vi.fn());
    first();
    first();
    expect(quoteServiceStats()).toMatchObject({ symbols: ['BTCUSDT'], subscriptions: 1, ticking: true });
    second();
  });

  it('does not notify when nothing changed, and notifies once per tick when something did', () => {
    const listener = vi.fn();
    subscribeQuotes(['BTCUSDT', 'ETHUSDT'], listener);
    tick(3);
    expect(listener).not.toHaveBeenCalled();

    fakeMarket.setQuote('BTCUSDT', { price: 201 });
    fakeMarket.setQuote('ETHUSDT', { price: 401 });
    tick();
    expect(listener).toHaveBeenCalledTimes(1);
    const quotes = listener.mock.calls[0][0] as Record<string, Quote>;
    expect(Object.keys(quotes).sort()).toEqual(['BTCUSDT', 'ETHUSDT']);
    expect(quotes.BTCUSDT.price).toBe(201);
    expect(quotes.ETHUSDT.price).toBe(401);

    tick(3);
    expect(listener).toHaveBeenCalledTimes(1);
  });

  it('notifies only the subscriptions whose symbols changed', () => {
    const apple = vi.fn();
    const microsoft = vi.fn();
    const both = vi.fn();
    subscribeQuotes(['BTCUSDT'], apple);
    subscribeQuotes(['ETHUSDT'], microsoft);
    subscribeQuotes(['BTCUSDT', 'ETHUSDT'], both);
    fakeMarket.setQuote('ETHUSDT', { price: 402 });
    tick();
    expect(apple).not.toHaveBeenCalled();
    expect(microsoft).toHaveBeenCalledTimes(1);
    expect(both).toHaveBeenCalledTimes(1);
  });

  it.each([
    ['price', { price: 200.5, bid: 199.99, ask: 200.01 }],
    ['bid', { bid: 199.5 }],
    ['ask', { ask: 200.5 }],
    ['session state', { marketOpen: false }],
  ])('treats a different %s as a change', (_label, change) => {
    const listener = vi.fn();
    subscribeQuotes(['BTCUSDT'], listener);
    const before = getLatestQuote('BTCUSDT');
    fakeMarket.setQuote('BTCUSDT', change);
    tick();
    expect(listener).toHaveBeenCalledTimes(1);
    expect(getLatestQuote('BTCUSDT')).not.toBe(before);
  });

  it('keeps the quote object identity while it is unchanged', () => {
    subscribeQuotes(['BTCUSDT'], vi.fn());
    const before = getLatestQuote('BTCUSDT');
    tick(4);
    expect(getLatestQuote('BTCUSDT')).toBe(before);
  });

  it('does not treat a newer timestamp alone as a change', () => {
    const listener = vi.fn();
    subscribeQuotes(['BTCUSDT'], listener);
    const before = getLatestQuote('BTCUSDT');
    expect(before?.time).toBe(Date.now());
    tick(3);
    // The data layer was asked again with a later `now`, yet nothing in the quote moved.
    expect(fakeMarket.quoteCalls().length).toBeGreaterThan(3);
    expect(listener).not.toHaveBeenCalled();
    expect(getLatestQuote('BTCUSDT')).toBe(before);

    fakeMarket.setQuote('BTCUSDT', { price: 207 });
    tick();
    expect(getLatestQuote('BTCUSDT')?.time).toBe(Date.now());
  });

  it('notices day statistics changing while the price stands still', () => {
    const listener = vi.fn();
    subscribeQuotes(['BTCUSDT'], listener);
    fakeMarket.setQuote('BTCUSDT', { dayVolume: 1_250_000 });
    tick();
    expect(listener).toHaveBeenCalledTimes(1);
    expect(getLatestQuote('BTCUSDT')).toMatchObject({ price: 200, dayVolume: 1_250_000 });
  });

  it('normalises symbols and ignores blanks, repeats and unknown tickers', () => {
    const listener = vi.fn();
    subscribeQuotes([' btcusdt ', 'BTCUSDT', '', 'NOPE'], listener);
    expect(quoteServiceStats().symbols.sort()).toEqual(['BTCUSDT', 'NOPE']);
    expect(getLatestQuote('NOPE')).toBeNull();
    fakeMarket.setQuote('BTCUSDT', { price: 210 });
    tick();
    expect(Object.keys(listener.mock.calls[0][0] as object)).toEqual(['BTCUSDT']);
  });

  it('keeps serving the last quote if the data layer starts failing', () => {
    const listener = vi.fn();
    subscribeQuotes(['BTCUSDT'], listener);
    const before = getLatestQuote('BTCUSDT');
    fakeMarket.setFailing(true);
    expect(() => tick(2)).not.toThrow();
    expect(getLatestQuote('BTCUSDT')).toBe(before);
    expect(listener).not.toHaveBeenCalled();
  });

  it('isolates a throwing listener from the others', () => {
    const report = vi.fn();
    vi.stubGlobal('reportError', report);
    const good = vi.fn();
    subscribeQuotes(['BTCUSDT'], () => {
      throw new Error('listener bug');
    });
    subscribeQuotes(['BTCUSDT'], good);
    fakeMarket.setQuote('BTCUSDT', { price: 222 });
    expect(() => tick()).not.toThrow();
    expect(good).toHaveBeenCalledTimes(1);
    expect(report).toHaveBeenCalledTimes(1);
    fakeMarket.setQuote('BTCUSDT', { price: 223 });
    tick();
    expect(good).toHaveBeenCalledTimes(2);
  });

  it('lets a listener unsubscribe another subscription during a tick', () => {
    const second = vi.fn();
    let stopSecond: () => void = () => {};
    subscribeQuotes(['BTCUSDT'], () => stopSecond());
    stopSecond = subscribeQuotes(['BTCUSDT'], second);
    fakeMarket.setQuote('BTCUSDT', { price: 230 });
    tick();
    expect(second).not.toHaveBeenCalled();
  });
});

describe('visibility', () => {
  it('pauses while the document is hidden and catches up immediately when it is shown', () => {
    const listener = vi.fn();
    subscribeQuotes(['BTCUSDT'], listener);
    setHidden(true);
    expect(quoteServiceStats().ticking).toBe(false);
    expect(vi.getTimerCount()).toBe(0);

    fakeMarket.clearCalls();
    fakeMarket.setQuote('BTCUSDT', { price: 250 });
    tick(10);
    expect(fakeMarket.quoteCalls()).toEqual([]);
    expect(listener).not.toHaveBeenCalled();
    expect(getLatestQuote('BTCUSDT')?.price).toBe(200);

    setHidden(false);
    expect(listener).toHaveBeenCalledTimes(1);
    expect(getLatestQuote('BTCUSDT')?.price).toBe(250);
    expect(quoteServiceStats().ticking).toBe(true);

    fakeMarket.setQuote('BTCUSDT', { price: 251 });
    tick();
    expect(listener).toHaveBeenCalledTimes(2);
  });

  it('does not start a timer for a subscription made while hidden, until shown', () => {
    setHidden(true);
    const unsubscribe = subscribeQuotes(['BTCUSDT'], vi.fn());
    expect(getLatestQuote('BTCUSDT')).not.toBeNull();
    expect(vi.getTimerCount()).toBe(0);
    setHidden(false);
    expect(vi.getTimerCount()).toBe(1);
    unsubscribe();
    expect(vi.getTimerCount()).toBe(0);
  });

  it('stops listening for visibility changes once nothing is subscribed', () => {
    const unsubscribe = subscribeQuotes(['BTCUSDT'], vi.fn());
    unsubscribe();
    fakeMarket.clearCalls();
    setHidden(true);
    setHidden(false);
    expect(fakeMarket.quoteCalls()).toEqual([]);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('does not stack timers across repeated visibility events', () => {
    subscribeQuotes(['BTCUSDT'], vi.fn());
    setHidden(false);
    setHidden(false);
    setHidden(true);
    setHidden(true);
    setHidden(false);
    expect(vi.getTimerCount()).toBe(1);
  });
});

describe('getLatestQuote', () => {
  it('computes an unsubscribed symbol on demand and reuses it within a tick interval', () => {
    fakeMarket.clearCalls();
    const first = getLatestQuote('btcusdt');
    expect(first?.symbol).toBe('BTCUSDT');
    expect(getLatestQuote('BTCUSDT')).toBe(first);
    expect(fakeMarket.quoteCalls()).toEqual(['BTCUSDT']);

    vi.advanceTimersByTime(QUOTE_TICK_MS);
    expect(getLatestQuote('BTCUSDT')).toBe(first);
    expect(fakeMarket.quoteCalls()).toEqual(['BTCUSDT', 'BTCUSDT']);

    fakeMarket.setQuote('BTCUSDT', { price: 199 });
    expect(getLatestQuote('BTCUSDT')).toBe(first);
    vi.advanceTimersByTime(QUOTE_TICK_MS);
    expect(getLatestQuote('BTCUSDT')?.price).toBe(199);
    expect(quoteServiceStats().ticking).toBe(false);
  });

  it('returns null for unknown or empty symbols and never throws', () => {
    expect(getLatestQuote('NOPE')).toBeNull();
    expect(getLatestQuote('')).toBeNull();
    expect(getLatestQuote(undefined as unknown as string)).toBeNull();
    fakeMarket.setFailing(true);
    expect(getLatestQuote('ETHUSDT')).toBeNull();
  });
});

describe('useQuote', () => {
  function QuoteProbe({ symbol, onRender }: { symbol: string | null; onRender: (quote: Quote | null) => void }) {
    onRender(useQuote(symbol));
    return null;
  }

  it('has a value on the first render and re-renders only when the quote changes', () => {
    const renders: (Quote | null)[] = [];
    const view = render(<QuoteProbe symbol="BTCUSDT" onRender={(quote) => renders.push(quote)} />);
    expect(renders).toHaveLength(1);
    expect(renders[0]?.price).toBe(200);

    act(() => tick(5));
    expect(renders).toHaveLength(1);

    fakeMarket.setQuote('ETHUSDT', { price: 1 });
    act(() => tick());
    expect(renders).toHaveLength(1);

    fakeMarket.setQuote('BTCUSDT', { price: 205 });
    act(() => tick());
    expect(renders).toHaveLength(2);
    expect(renders[1]?.price).toBe(205);

    view.unmount();
    expect(quoteServiceStats()).toEqual({ symbols: [], subscriptions: 0, ticking: false });
  });

  it('follows a symbol change and releases the old symbol', () => {
    const renders: (Quote | null)[] = [];
    const view = render(<QuoteProbe symbol="BTCUSDT" onRender={(quote) => renders.push(quote)} />);
    view.rerender(<QuoteProbe symbol="ETHUSDT" onRender={(quote) => renders.push(quote)} />);
    expect(renders[renders.length - 1]?.symbol).toBe('ETHUSDT');
    expect(quoteServiceStats().symbols).toEqual(['ETHUSDT']);
    view.unmount();
  });

  it('returns null without subscribing for an empty or unknown symbol', () => {
    const renders: (Quote | null)[] = [];
    const view = render(<QuoteProbe symbol={null} onRender={(quote) => renders.push(quote)} />);
    expect(renders).toEqual([null]);
    expect(quoteServiceStats().subscriptions).toBe(0);
    view.rerender(<QuoteProbe symbol="NOPE" onRender={(quote) => renders.push(quote)} />);
    expect(renders[renders.length - 1]).toBeNull();
    view.unmount();
  });

  it('is StrictMode-safe: one live subscription while mounted, none after unmount', () => {
    const renders: (Quote | null)[] = [];
    const view = render(
      <StrictMode>
        <QuoteProbe symbol="BTCUSDT" onRender={(quote) => renders.push(quote)} />
      </StrictMode>,
    );
    expect(quoteServiceStats()).toEqual({ symbols: ['BTCUSDT'], subscriptions: 1, ticking: true });
    expect(vi.getTimerCount()).toBe(1);
    const settled = renders.length;
    expect(new Set(renders).size).toBe(1);

    act(() => tick(3));
    expect(renders).toHaveLength(settled);

    view.unmount();
    expect(quoteServiceStats()).toEqual({ symbols: [], subscriptions: 0, ticking: false });
    expect(vi.getTimerCount()).toBe(0);
  });

  it('shares one ticker and one computation between many components', () => {
    const view = render(
      <>
        <QuoteProbe symbol="BTCUSDT" onRender={() => {}} />
        <QuoteProbe symbol="BTCUSDT" onRender={() => {}} />
        <QuoteProbe symbol="btcusdt" onRender={() => {}} />
      </>,
    );
    expect(vi.getTimerCount()).toBe(1);
    fakeMarket.clearCalls();
    act(() => tick());
    expect(fakeMarket.quoteCalls()).toEqual(['BTCUSDT']);
    view.unmount();
  });
});

describe('useQuotes', () => {
  function QuotesProbe({ symbols, onRender }: { symbols: readonly string[]; onRender: (quotes: Record<string, Quote>) => void }) {
    onRender(useQuotes(symbols));
    return null;
  }

  it('returns a stable record that changes only when one of its symbols does', () => {
    const renders: Record<string, Quote>[] = [];
    const view = render(<QuotesProbe symbols={['BTCUSDT', 'ethusdt', 'NOPE']} onRender={(quotes) => renders.push(quotes)} />);
    expect(renders).toHaveLength(1);
    expect(Object.keys(renders[0]).sort()).toEqual(['BTCUSDT', 'ETHUSDT']);

    act(() => tick(4));
    expect(renders).toHaveLength(1);

    fakeMarket.setQuote('SOLUSDT', { price: 1 });
    act(() => tick());
    expect(renders).toHaveLength(1);

    fakeMarket.setQuote('ETHUSDT', { price: 410 });
    act(() => tick());
    expect(renders).toHaveLength(2);
    expect(renders[1]).not.toBe(renders[0]);
    expect(renders[1].ETHUSDT.price).toBe(410);
    expect(renders[1].BTCUSDT).toBe(renders[0].BTCUSDT);
    view.unmount();
    expect(quoteServiceStats().subscriptions).toBe(0);
  });

  it('does not resubscribe or change identity for a new array with the same symbols', () => {
    const renders: Record<string, Quote>[] = [];
    const view = render(<QuotesProbe symbols={['BTCUSDT', 'ETHUSDT']} onRender={(quotes) => renders.push(quotes)} />);
    fakeMarket.clearCalls();
    view.rerender(<QuotesProbe symbols={['BTCUSDT', 'ETHUSDT']} onRender={(quotes) => renders.push(quotes)} />);
    view.rerender(<QuotesProbe symbols={['btcusdt', 'ETHUSDT', 'BTCUSDT']} onRender={(quotes) => renders.push(quotes)} />);
    expect(renders).toHaveLength(3);
    expect(renders[1]).toBe(renders[0]);
    expect(renders[2]).toBe(renders[0]);
    expect(fakeMarket.quoteCalls()).toEqual([]);
    expect(quoteServiceStats().subscriptions).toBe(1);
    view.unmount();
  });

  it('follows a changed symbol list', () => {
    const renders: Record<string, Quote>[] = [];
    const view = render(<QuotesProbe symbols={['BTCUSDT']} onRender={(quotes) => renders.push(quotes)} />);
    view.rerender(<QuotesProbe symbols={['ETHUSDT', 'SOLUSDT']} onRender={(quotes) => renders.push(quotes)} />);
    expect(Object.keys(renders[renders.length - 1]).sort()).toEqual(['ETHUSDT', 'SOLUSDT']);
    expect(quoteServiceStats().symbols.sort()).toEqual(['ETHUSDT', 'SOLUSDT']);
    view.rerender(<QuotesProbe symbols={[]} onRender={(quotes) => renders.push(quotes)} />);
    expect(renders[renders.length - 1]).toEqual({});
    expect(quoteServiceStats()).toEqual({ symbols: [], subscriptions: 0, ticking: false });
    view.unmount();
  });

  it('returns the same empty record for an empty list on every render', () => {
    const renders: Record<string, Quote>[] = [];
    const view = render(<QuotesProbe symbols={[]} onRender={(quotes) => renders.push(quotes)} />);
    view.rerender(<QuotesProbe symbols={[]} onRender={(quotes) => renders.push(quotes)} />);
    expect(renders[0]).toEqual({});
    expect(renders[1]).toBe(renders[0]);
    view.unmount();
  });

  it('is StrictMode-safe', () => {
    const view = render(
      <StrictMode>
        <QuotesProbe symbols={['BTCUSDT', 'ETHUSDT']} onRender={() => {}} />
      </StrictMode>,
    );
    expect(quoteServiceStats()).toMatchObject({ subscriptions: 1, ticking: true });
    expect(quoteServiceStats().symbols.sort()).toEqual(['BTCUSDT', 'ETHUSDT']);
    view.unmount();
    expect(quoteServiceStats()).toEqual({ symbols: [], subscriptions: 0, ticking: false });
  });
});
