/**
 * Self-contained toast store. `toast()` and `dismissToast()` can be called from anywhere (stores,
 * event handlers, non-React code); `<Toaster />` subscribes with `useSyncExternalStore`.
 */
import { uid } from '../lib/id';

/** Visual and announcement role of a toast. 'danger' is announced assertively. */
export type ToastTone = 'neutral' | 'success' | 'danger' | 'warn';

/** A button inside a toast, e.g. "Undo". The toast is dismissed after it runs. */
export interface ToastAction {
  label: string;
  onClick: () => void;
}

/** Options for {@link toast}. */
export interface ToastOptions {
  /** Reuse an id to replace a toast that is still showing instead of stacking a new one. */
  id?: string;
  /** Short headline, e.g. "Order filled". */
  title: string;
  /** Optional supporting line. */
  description?: string;
  /** Default 'neutral'. */
  tone?: ToastTone;
  /**
   * Milliseconds before auto-dismissal. Default 5000 (8000 for 'danger' or when there is an
   * action). `0` or `Infinity` keeps the toast until it is dismissed.
   */
  duration?: number;
  action?: ToastAction;
}

/** A toast held in the store. */
export interface ToastRecord {
  id: string;
  title: string;
  description?: string;
  tone: ToastTone;
  /** Resolved auto-dismiss delay in ms; `Infinity` means sticky. */
  duration: number;
  action?: ToastAction;
  /** Changes whenever the toast is replaced via the same id, so timers restart. */
  revision: number;
}

/** How many toasts are shown at once; the rest wait in the queue. */
export const MAX_VISIBLE_TOASTS = 4;

let records: readonly ToastRecord[] = [];
let revision = 0;
const listeners = new Set<() => void>();

function publish(next: readonly ToastRecord[]): void {
  records = next;
  listeners.forEach((listener) => listener());
}

function resolveDuration(options: ToastOptions): number {
  const { duration } = options;
  if (duration !== undefined) return Number.isFinite(duration) && duration > 0 ? duration : Infinity;
  return options.tone === 'danger' || options.action ? 8000 : 5000;
}

/**
 * Shows a toast and returns its id. Toasts queue in order; at most {@link MAX_VISIBLE_TOASTS} are
 * visible and a queued toast's timer starts only once it is shown.
 */
export function toast(options: ToastOptions): string {
  const id = options.id ?? uid('toast');
  revision += 1;
  const record: ToastRecord = {
    id,
    title: options.title,
    description: options.description,
    tone: options.tone ?? 'neutral',
    duration: resolveDuration(options),
    action: options.action,
    revision,
  };
  const existing = records.findIndex((item) => item.id === id);
  if (existing === -1) publish([...records, record]);
  else publish(records.map((item, index) => (index === existing ? record : item)));
  return id;
}

/** Removes the toast with `id`, or every toast when called without an argument. Unknown ids are ignored. */
export function dismissToast(id?: string): void {
  if (id === undefined) {
    if (records.length > 0) publish([]);
    return;
  }
  if (records.some((item) => item.id === id)) publish(records.filter((item) => item.id !== id));
}

/** Current toasts, oldest first (stable reference between changes; for `useSyncExternalStore`). */
export function getToasts(): readonly ToastRecord[] {
  return records;
}

/** Subscribes to store changes. Returns the unsubscribe function. */
export function subscribeToasts(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}
