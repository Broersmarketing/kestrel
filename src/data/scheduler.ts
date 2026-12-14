/**
 * Demand-driven polling. Nothing is fetched unless the app asked for it recently.
 *
 * Each cache (quotes, statistics, chart bars) registers a task. Reading from a cache calls
 * `want()`, which keeps a one-second pump running; the pump runs every task, and each task decides
 * what is due. The pump stops by itself when nothing has been read for a while and pauses while
 * the tab is hidden, so a background tab makes no requests.
 */

type Task = (now: number) => void;

const PUMP_MS = 1000;
const IDLE_STOP_MS = 30_000;
const FIRST_RUN_MS = 60;
/** Shortest time between two notifications caused by stream updates. */
const NOTIFY_GAP_MS = 250;

const tasks: Task[] = [];
const dataListeners = new Set<() => void>();
let timer: ReturnType<typeof setInterval> | null = null;
let firstRun: ReturnType<typeof setTimeout> | null = null;
let lastWant = 0;
let version = 0;
let lastNotifyAt = 0;
let soon: ReturnType<typeof setTimeout> | null = null;
let enabled = (import.meta.env as Record<string, unknown>).MODE !== 'test';

function hidden(): boolean {
  return typeof document !== 'undefined' && document.hidden === true;
}

function run(): void {
  const now = Date.now();
  if (now - lastWant > IDLE_STOP_MS) {
    stopScheduler();
    return;
  }
  if (hidden()) return;
  for (const task of tasks) {
    try {
      task(now);
    } catch {
      // A failing task must not stop the others.
    }
  }
}

/** Adds a polling task. Tasks are called about once a second while data is being read. */
export function registerTask(task: Task): void {
  tasks.push(task);
}

/** Signals that some data was just read, so polling should (keep) run(ning). */
export function want(): void {
  lastWant = Date.now();
  if (!enabled || timer !== null) return;
  timer = setInterval(run, PUMP_MS);
  // Batch everything requested during this render pass into the first run.
  firstRun = setTimeout(() => {
    firstRun = null;
    run();
  }, FIRST_RUN_MS);
}

/** Stops the pump. It restarts on the next `want()`. */
export function stopScheduler(): void {
  if (timer !== null) clearInterval(timer);
  if (firstRun !== null) clearTimeout(firstRun);
  if (soon !== null) clearTimeout(soon);
  timer = null;
  firstRun = null;
  soon = null;
}

/** Test seam: run every task once, as the pump would. */
export function runTasksNow(now: number = Date.now()): void {
  for (const task of tasks) task(now);
}

/** Turns automatic polling on or off (off by default under test). */
export function setPollingEnabled(on: boolean): void {
  enabled = on;
  if (!on) stopScheduler();
}

/** Bumps the data version and tells subscribers that cached market data changed. */
export function notifyDataChanged(): void {
  version += 1;
  lastNotifyAt = Date.now();
  if (soon !== null) clearTimeout(soon);
  soon = null;
  for (const listener of Array.from(dataListeners)) {
    try {
      listener();
    } catch {
      // Listener errors are the listener's problem.
    }
  }
}

/**
 * Like {@link notifyDataChanged}, for changes that arrive many times a second (a stream): the
 * notifications are spaced at least a quarter of a second apart, and the last change is never lost.
 */
export function notifyDataChangedSoon(): void {
  if (soon !== null) return;
  const wait = NOTIFY_GAP_MS - (Date.now() - lastNotifyAt);
  if (wait <= 0) {
    notifyDataChanged();
    return;
  }
  soon = setTimeout(() => {
    soon = null;
    notifyDataChanged();
  }, wait);
}

/**
 * A counter that increases whenever cached quotes, sparklines, statistics or bars change. Suitable
 * as a `useSyncExternalStore` snapshot together with {@link subscribeMarketData}.
 */
export function getMarketDataVersion(): number {
  return version;
}

/** Calls `listener` after cached market data changed. Returns an unsubscribe function. */
export function subscribeMarketData(listener: () => void): () => void {
  dataListeners.add(listener);
  return () => {
    dataListeners.delete(listener);
  };
}
