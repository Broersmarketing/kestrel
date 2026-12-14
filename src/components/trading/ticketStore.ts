/**
 * The order ticket's draft: side, type, quantity and prices. It lives outside the component so
 * that what the user typed survives the ticket being unmounted and mounted again (the ticket
 * moves between the dock column, the "New order" drawer and the phone view as the layout
 * changes). Nothing here is persisted.
 */
import { create } from 'zustand';
import type { OrderSide, OrderTicketPrefill, OrderType } from '../../store';

/** The two price fields of the ticket. */
export type PriceField = 'limitPrice' | 'stopPrice';

interface TicketDraft {
  side: OrderSide;
  type: OrderType;
  /** null = the field is empty. */
  qty: number | null;
  limitPrice: number | null;
  stopPrice: number | null;
  /** True once the user (or a prefill) chose the limit price; a suggested price never sets it. */
  limitEdited: boolean;
  /** Same, for the stop price. */
  stopEdited: boolean;
}

/** State and actions of {@link useTicketStore}. */
export interface TicketState extends TicketDraft {
  setSide(side: OrderSide): void;
  setType(type: OrderType): void;
  setQty(qty: number | null): void;
  /** A price the user entered. Emptying the field hands it back to the suggestions. */
  editPrice(field: PriceField, value: number | null): void;
  /** A price suggested from the quote. Ignored once the user has edited that field. */
  suggestPrice(field: PriceField, value: number): void;
  /** Applies a prefill request; omitted fields keep their current value. */
  applyPrefill(prefill: OrderTicketPrefill): void;
}

const INITIAL: TicketDraft = {
  side: 'buy',
  type: 'market',
  qty: null,
  limitPrice: null,
  stopPrice: null,
  limitEdited: false,
  stopEdited: false,
};

/** The order ticket's draft store. */
export const useTicketStore = create<TicketState>()((set, get) => ({
  ...INITIAL,
  setSide(side) {
    if (get().side !== side) set({ side });
  },
  setType(type) {
    if (get().type !== type) set({ type });
  },
  setQty(qty) {
    if (!Object.is(get().qty, qty)) set({ qty });
  },
  editPrice(field, value) {
    if (field === 'limitPrice') set({ limitPrice: value, limitEdited: value !== null });
    else set({ stopPrice: value, stopEdited: value !== null });
  },
  suggestPrice(field, value) {
    const state = get();
    if (field === 'limitPrice') {
      if (!state.limitEdited && state.limitPrice !== value) set({ limitPrice: value });
    } else if (!state.stopEdited && state.stopPrice !== value) set({ stopPrice: value });
  },
  applyPrefill(prefill) {
    const next: Partial<TicketDraft> = {};
    if (prefill.side) next.side = prefill.side;
    if (prefill.type) next.type = prefill.type;
    if (prefill.qty !== undefined) next.qty = prefill.qty;
    const type = prefill.type ?? get().type;
    if (prefill.price !== undefined && type === 'limit') {
      next.limitPrice = prefill.price;
      next.limitEdited = true;
    } else if (prefill.price !== undefined && type === 'stop') {
      next.stopPrice = prefill.price;
      next.stopEdited = true;
    }
    set(next);
  },
}));

/** Empties the ticket (used by tests and by an account reset). */
export function resetTicketStore(): void {
  useTicketStore.setState({ ...INITIAL });
}
