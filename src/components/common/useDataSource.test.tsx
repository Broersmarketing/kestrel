import { act, render, screen } from '@testing-library/react';
import { useMemo } from 'react';
import { dataSourcesOf, getQuote, runTasksNow } from '../../data';
import { NOW_OPEN, installFakeSources, installFakeYahooStream } from '../../data/testing';
import type { FakeSources, FakeYahooStream } from '../../data/testing';
import { summariseSources } from './sourceLabels';
import { useStreamStates } from './useDataSource';

const SYMBOLS = ['AAPL'];

/** A source badge computed the way the watchlist computes its own. */
function Badge() {
  const streams = useStreamStates();
  // `streams` is the dependency: the descriptions change with it.
  const source = useMemo(() => summariseSources(dataSourcesOf(SYMBOLS)), [streams]);
  return <span data-testid="badge">{source.label}</span>;
}

let fake: FakeSources;
let stream: FakeYahooStream;

async function poll(): Promise<void> {
  await act(async () => {
    runTasksNow();
    for (let i = 0; i < 30; i += 1) await Promise.resolve();
  });
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(NOW_OPEN);
  fake = installFakeSources();
  stream = installFakeYahooStream();
});

afterEach(() => {
  stream.uninstall();
  fake.uninstall();
  vi.useRealTimers();
});

describe('useStreamStates', () => {
  it('changes when a single symbol starts streaming on a connection that was live already', async () => {
    render(<Badge />);
    const badge = screen.getByTestId('badge');
    getQuote('AAPL');
    await poll();
    await poll();
    const socket = stream.socket();
    // The connection is live on a heartbeat; AAPL has not streamed yet.
    act(() => {
      socket.accept();
      socket.pushPrice('BTC-USD');
    });
    expect(badge.textContent).toBe('Yahoo Finance · 15 s refresh');

    act(() => socket.pushPrice('AAPL'));
    expect(badge.textContent).toBe('Yahoo Finance · real-time');

    act(() => socket.drop());
    expect(badge.textContent).toBe('Yahoo Finance · 15 s refresh');
  });
});
