/**
 * Width thresholds the trading panel lays itself out by. They are measured on the panel (and on
 * its tables area), not on the viewport, so the panel adapts to whatever room the shell gives it.
 */
import type { TableDensity } from './tableParts';

/** Narrowest dock, in CSS px, that still fits the order ticket beside the tables. */
export const TICKET_INLINE_MIN_WIDTH = 900;
/** Narrowest dock that gives the ticket a two-column slot, so it fits a short panel without scrolling. */
export const TICKET_TWO_COLUMN_MIN_WIDTH = 1060;
/** Narrowest dock that gives the two-column ticket its roomier width. */
export const TICKET_WIDE_MIN_WIDTH = 1320;
/** Narrowest tables area rendered as a table rather than as cards. */
export const TABLE_MIN_WIDTH = 576;
/** Narrowest tables area that shows every column. */
export const FULL_TABLE_MIN_WIDTH = 800;

/** Where the dock puts the order ticket for a panel of `width` (null = width unknown). */
export function ticketFitsInline(width: number | null): boolean {
  return width === null || width >= TICKET_INLINE_MIN_WIDTH;
}

/** Width class of the dock's inline ticket slot for a panel of `width` (null = width unknown). */
export function ticketSlotSize(width: number | null): 'single' | 'double' | 'wide' {
  if (width === null || width >= TICKET_WIDE_MIN_WIDTH) return 'wide';
  return width >= TICKET_TWO_COLUMN_MIN_WIDTH ? 'double' : 'single';
}

/** How the tables are rendered in a tables area of `width` (null or undefined = width unknown). */
export function tableDensity(width: number | null | undefined): TableDensity {
  if (width == null || width >= FULL_TABLE_MIN_WIDTH) return 'full';
  return width >= TABLE_MIN_WIDTH ? 'compact' : 'cards';
}
