/**
 * React hooks that combine the trading account with the latest quotes.
 */
import { useMemo } from 'react';
import { useQuotes } from './quotes';
import { accountSummary, positionPnl } from './trading/engine';
import type { AccountSummary, Position, PositionPnl } from './trading/types';
import { selectPositions, useTradingStore } from './tradingStore';

/**
 * Hook: equity, cash, buying power, exposure and P&L of the account, valued at the latest
 * latest quotes. Recomputed only when the ledger changes or a held symbol's quote changes.
 */
export function useAccountSummary(): AccountSummary {
  const account = useTradingStore((state) => state.account);
  const positions = useTradingStore((state) => state.positions);
  const symbols = useMemo(() => Object.keys(positions), [positions]);
  const quotes = useQuotes(symbols);
  return useMemo(() => accountSummary({ account, positions }, quotes), [account, positions, quotes]);
}

/** An open position together with its valuation at the latest quote. */
export interface PositionRow extends PositionPnl {
  position: Position;
}

/**
 * Hook: open positions (sorted by symbol), each with mark, market value and unrealised P&L at the
 * latest quotes. The array is recomputed only when positions or their quotes change.
 */
export function usePositionRows(): PositionRow[] {
  const positions = useTradingStore(selectPositions);
  const symbols = useMemo(() => positions.map((position) => position.symbol), [positions]);
  const quotes = useQuotes(symbols);
  return useMemo(
    () => positions.map((position) => ({ position, ...positionPnl(position, quotes[position.symbol]) })),
    [positions, quotes],
  );
}
