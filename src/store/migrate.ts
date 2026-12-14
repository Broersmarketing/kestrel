/**
 * Versioned migration of persisted store state.
 *
 * Each persisted store declares an integer `version` and a table of step functions. The step
 * registered under version N upgrades a payload written by version N to the shape of version
 * N + 1. Steps receive and return `unknown` on purpose: stored data is untrusted, and the store's
 * `merge` sanitiser validates the result afterwards, so a step only has to move data around.
 */

/** Upgrades a payload from the version it is registered under to the next version. */
export type MigrationStep = (state: unknown) => unknown;

/** Steps keyed by the version they upgrade FROM. */
export type MigrationSteps = Readonly<Record<number, MigrationStep>>;

/**
 * Runs every step from `fromVersion` up to (not including) `toVersion`, in order.
 *  - A missing step is treated as "no shape change" for that version.
 *  - A step that throws aborts the migration and yields `undefined`, which the store's sanitiser
 *    turns into defaults; a broken migration can therefore never crash start-up.
 *  - A payload written by a NEWER version (`fromVersion > toVersion`, e.g. after a rollback) is
 *    returned untouched for a best-effort read through the sanitiser.
 *  - A non-integer or negative `fromVersion` is treated as 0.
 */
export function runMigrations(
  state: unknown,
  fromVersion: number,
  toVersion: number,
  steps: MigrationSteps,
): unknown {
  let version = Number.isInteger(fromVersion) && fromVersion >= 0 ? fromVersion : 0;
  let current = state;
  try {
    while (version < toVersion) {
      const step = steps[version];
      if (step) current = step(current);
      version += 1;
    }
  } catch {
    return undefined;
  }
  return current;
}
