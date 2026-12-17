import { STARTING_CASH } from '../../store';
import type { Position } from '../../store';
import { FAKE_SYMBOLS, makeQuote } from '../../store/testing/fakeData';
import type { SymbolInfo } from '../../types';
import { FULL_TABLE_MIN_WIDTH, TABLE_MIN_WIDTH, TICKET_INLINE_MIN_WIDTH, tableDensity, ticketFitsInline, ticketSlotSize } from './panelLayout';
import {
  immediateFillPrice,
  orderTypeHelp,
  positionLabel,
  projectOrder,
  quantityStep,
  quantityUnit,
  sizeForBuyingPower,
  submitLabel,
  suggestedPrice,
  tickAdjusted,
  tradableAlternative,
} from './ticketModel';
import { resetTicketStore, useTicketStore } from './ticketStore';

vi.mock('../../data', async () => ({
  ...(await import('../../store/testing/fakeData')).fakeDataModule,
  nextSessionChange: () => null,
}));

function symbol(ticker: string): SymbolInfo {
  const found = FAKE_SYMBOLS.find((entry) => entry.symbol === ticker);
  if (!found) throw new Error(`No fake symbol ${ticker}`);
  return found;
}

const AAPL = symbol('AAPL');
const BTC = symbol('BTCUSDT');
const EUR = symbol('EURUSD');

describe('quantity helpers', () => {
  it('names what a quantity counts, singular at one', () => {
    expect(quantityUnit('stock', 10)).toBe('shares');
    expect(quantityUnit('etf', 1)).toBe('share');
    expect(quantityUnit('forex', 1000)).toBe('units');
    expect(quantityUnit('crypto', 1)).toBe('coin');
    expect(quantityUnit('crypto', -0.5)).toBe('coins');
  });

  it('steps shares by one, forex by a thousand and crypto by about 100 of quote currency', () => {
    expect(quantityStep(AAPL, 200)).toBe(1);
    expect(quantityStep(EUR, 1.08)).toBe(1000);
    expect(quantityStep(BTC, 65_000)).toBe(0.001);
    expect(quantityStep(BTC, 0.5)).toBe(100);
    // Never finer than the instrument's precision, with or without a reference price.
    expect(quantityStep(BTC, 50_000_000)).toBe(0.0001);
    expect(quantityStep(BTC, null)).toBe(0.0001);
  });

  it('sizes a share of buying power, rounded down to the quantity precision', () => {
    expect(sizeForBuyingPower(100_000, 200.01, 1, 0)).toBe(499);
    expect(sizeForBuyingPower(100_000, 200.01, 0.5, 0)).toBe(249);
    expect(sizeForBuyingPower(100_000, 65_000.01, 0.25, 4)).toBe(0.3846);
    expect(sizeForBuyingPower(100, 200.01, 1, 0)).toBe(0);
    expect(sizeForBuyingPower(0, 200, 1, 0)).toBe(0);
    expect(sizeForBuyingPower(100_000, 0, 1, 0)).toBe(0);
  });
});

describe('price helpers', () => {
  const quote = makeQuote('AAPL');

  it('suggests a resting price: limits join their own side, stops sit one tick beyond the trigger', () => {
    expect(suggestedPrice('limit', 'buy', quote, AAPL)).toBe(199.99);
    expect(suggestedPrice('limit', 'sell', quote, AAPL)).toBe(200.01);
    expect(suggestedPrice('stop', 'buy', quote, AAPL)).toBe(200.02);
    expect(suggestedPrice('stop', 'sell', quote, AAPL)).toBe(199.98);
  });

  it('never suggests a price that would execute at once', () => {
    for (const type of ['limit', 'stop'] as const) {
      for (const side of ['buy', 'sell'] as const) {
        const price = suggestedPrice(type, side, quote, AAPL);
        expect(price).not.toBeNull();
        const order = type === 'limit' ? { side, type, limitPrice: price ?? 0 } : { side, type, stopPrice: price ?? 0 };
        expect(immediateFillPrice(order, quote)).toBeNull();
      }
    }
  });

  it('reports the price a marketable order would fill at, whatever the session state', () => {
    expect(immediateFillPrice({ side: 'buy', type: 'limit', limitPrice: 250 }, quote)).toBe(200.01);
    expect(immediateFillPrice({ side: 'sell', type: 'stop', stopPrice: 205 }, makeQuote('AAPL', { marketOpen: false }))).toBe(199.99);
    expect(immediateFillPrice({ side: 'buy', type: 'market' }, quote)).toBeNull();
  });

  it('reports the tick-aligned price only when it differs from what was typed', () => {
    expect(tickAdjusted(199.994, AAPL)).toBe(199.99);
    expect(tickAdjusted(199.99, AAPL)).toBeNull();
    expect(tickAdjusted(null, AAPL)).toBeNull();
    expect(tickAdjusted(-1, AAPL)).toBeNull();
  });
});

describe('copy helpers', () => {
  it('explains each order type in terms of the side it compares with', () => {
    expect(orderTypeHelp('market', 'buy')).toContain('at the last price');
    expect(orderTypeHelp('market', 'sell')).toContain('while the market is open');
    expect(orderTypeHelp('limit', 'buy')).toContain('at or below your limit');
    expect(orderTypeHelp('stop', 'sell')).toContain('falls to your stop');
  });

  it('labels the submit button with exactly what will be sent', () => {
    expect(submitLabel('buy', 'market', 10, null, AAPL)).toBe('Buy 10 AAPL at market');
    expect(submitLabel('sell', 'limit', 0.5, 98_400, BTC)).toBe('Sell 0.5 BTCUSDT limit 98,400.00');
    expect(submitLabel('buy', 'stop', 3, 200.016, AAPL)).toBe('Buy 3 AAPL stop 200.02');
    expect(submitLabel('buy', 'market', null, null, AAPL)).toBe('Buy AAPL at market');
    expect(submitLabel('sell', 'limit', 0, null, AAPL)).toBe('Sell AAPL limit');
  });

  it('describes a position', () => {
    expect(positionLabel(10, AAPL)).toBe('Long 10 shares');
    expect(positionLabel(1, AAPL)).toBe('Long 1 share');
    expect(positionLabel(-0.5, BTC)).toBe('Short 0.5 coins');
    expect(positionLabel(0, AAPL)).toBe('Flat');
  });

  it('offers the fund that follows a view-only index', () => {
    expect(tradableAlternative({ symbol: 'SPX' })).toMatchObject({ related: true, symbol: { symbol: 'SPY' } });
    expect(tradableAlternative({ symbol: 'NDX' })).toMatchObject({ related: true, symbol: { symbol: 'QQQ' } });
    // No fund follows this one in the universe: fall back to a broad fund, flagged as unrelated.
    expect(tradableAlternative({ symbol: 'RUT' })).toMatchObject({ related: false, symbol: { symbol: 'SPY' } });
  });
});

describe('projectOrder', () => {
  const account = { cash: STARTING_CASH, startingCash: STARTING_CASH, realizedPnl: 0 };
  const quotes = { AAPL: makeQuote('AAPL') };

  it('projects an opening buy: cash is spent and the position is valued at the bid', () => {
    const projection = projectOrder({ account, positions: {} }, { symbol: 'AAPL', side: 'buy', qty: 10 }, 200.01, quotes);
    expect(projection.resultingQty).toBe(10);
    expect(projection.buyingPowerAfter).toBeCloseTo(97_999.9, 2);
  });

  it('projects a full close back to flat', () => {
    const held: Position = { symbol: 'AAPL', qty: 10, avgPrice: 200.01, openedAt: 0, cost: 2000.1 };
    const state = { account: { ...account, cash: 97_999.9 }, positions: { AAPL: held } };
    const projection = projectOrder(state, { symbol: 'AAPL', side: 'sell', qty: 10 }, 199.99, quotes);
    expect(projection.resultingQty).toBe(0);
    expect(projection.buyingPowerAfter).toBeCloseTo(99_999.8, 2);
  });

  it('projects a sell larger than the position as a short', () => {
    const held: Position = { symbol: 'AAPL', qty: 10, avgPrice: 200.01, openedAt: 0, cost: 2000.1 };
    const state = { account: { ...account, cash: 97_999.9 }, positions: { AAPL: held } };
    expect(projectOrder(state, { symbol: 'AAPL', side: 'sell', qty: 15 }, 199.99, quotes).resultingQty).toBe(-5);
  });
});

describe('panel layout thresholds', () => {
  it('puts the ticket inline only when the dock is wide enough', () => {
    expect(ticketFitsInline(TICKET_INLINE_MIN_WIDTH)).toBe(true);
    expect(ticketFitsInline(TICKET_INLINE_MIN_WIDTH - 1)).toBe(false);
    expect(ticketFitsInline(null)).toBe(true);
  });

  it('widens the ticket slot with the dock', () => {
    expect(ticketSlotSize(950)).toBe('single');
    expect(ticketSlotSize(1100)).toBe('double');
    expect(ticketSlotSize(1400)).toBe('wide');
    expect(ticketSlotSize(null)).toBe('wide');
  });

  it('degrades tables to fewer columns and then to cards', () => {
    expect(tableDensity(FULL_TABLE_MIN_WIDTH)).toBe('full');
    expect(tableDensity(FULL_TABLE_MIN_WIDTH - 1)).toBe('compact');
    expect(tableDensity(TABLE_MIN_WIDTH)).toBe('compact');
    expect(tableDensity(TABLE_MIN_WIDTH - 1)).toBe('cards');
    expect(tableDensity(null)).toBe('full');
    expect(tableDensity(undefined)).toBe('full');
  });
});

describe('ticket draft store', () => {
  const ticket = () => useTicketStore.getState();

  beforeEach(() => {
    resetTicketStore();
  });

  it('starts as an empty market buy', () => {
    expect(ticket()).toMatchObject({ side: 'buy', type: 'market', qty: null, limitPrice: null, stopPrice: null });
  });

  it('lets suggestions follow the quote until the user edits the price', () => {
    ticket().suggestPrice('limitPrice', 199.99);
    ticket().suggestPrice('limitPrice', 200.5);
    expect(ticket().limitPrice).toBe(200.5);

    ticket().editPrice('limitPrice', 180);
    ticket().suggestPrice('limitPrice', 201);
    expect(ticket().limitPrice).toBe(180);

    // Emptying the field hands it back to the suggestions.
    ticket().editPrice('limitPrice', null);
    ticket().suggestPrice('limitPrice', 201);
    expect(ticket().limitPrice).toBe(201);
  });

  it('keeps limit and stop prices apart', () => {
    ticket().editPrice('stopPrice', 150);
    ticket().suggestPrice('limitPrice', 199.99);
    expect(ticket()).toMatchObject({ stopPrice: 150, limitPrice: 199.99, stopEdited: true, limitEdited: false });
  });

  it('applies a prefill, routing the price to the field of its order type', () => {
    ticket().setQty(7);
    ticket().applyPrefill({ side: 'sell', type: 'stop', price: 190 });
    expect(ticket()).toMatchObject({ side: 'sell', type: 'stop', qty: 7, stopPrice: 190, stopEdited: true, limitPrice: null });

    ticket().applyPrefill({ type: 'limit', price: 210, qty: 3 });
    expect(ticket()).toMatchObject({ side: 'sell', type: 'limit', qty: 3, limitPrice: 210, limitEdited: true });
  });

  it('ignores a prefilled price for a market order', () => {
    ticket().applyPrefill({ price: 210, qty: 2 });
    expect(ticket()).toMatchObject({ type: 'market', qty: 2, limitPrice: null, stopPrice: null });
  });
});
