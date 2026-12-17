import { act, render, screen } from '@testing-library/react';
import { useMemo } from 'react';
import { dataSourcesOf, getQuote, runTasksNow } from '../../data';
import { NOW_OPEN, installFakeSources, installFakeStream } from '../../data/testing';
import type { FakeSources, FakeStream } from '../../data/testing';
import { summariseSources } from './sourceLabels';
import { useStreamStates } from './useDataSource';

const SYMBOLS = ['BTC-PERP'];

/** A source badge computed the way the watchlist computes its own. */
function Badge() {
  const streams = useStreamStates();
  // `streams` is the dependency: the descriptions change with it.
  const source = useMemo(() => summariseSources(dataSourcesOf(SYMBOLS)), [streams]);
  return <span data-testid="badge">{source.label}</span>;
}

let fake: FakeSources;
let stream: FakeStream;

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
  stream = installFakeStream();
});

afterEach(() => {
  stream.uninstall();
  fake.uninstall();
  vi.useRealTimers();
});

describe('useStreamStates', () => {
  it('changes when the market’s stream starts delivering, and back when it is lost', async () => {
    render(<Badge />);
    const badge = screen.getByTestId('badge');
    getQuote('BTC-PERP');
    await poll();
    const socket = stream.socket();
    act(() => socket.accept());
    expect(badge.textContent).toBe('Binance · 3 s refresh');

    act(() => socket.pushMarkPrice('BTC-PERP'));
    expect(badge.textContent).toBe('Binance · real-time');

    act(() => socket.drop());
    expect(badge.textContent).toBe('Binance · 3 s refresh');
  });
});
