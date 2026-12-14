/**
 * Result shapes shared by every store action that can be refused. Actions never throw for
 * user-level problems (duplicate name, limit reached, unknown symbol); they return a `Fail` whose
 * `error` is a complete, user-presentable sentence the UI can show as-is.
 */

/** A refused action. `error` is ready to display. */
export interface Fail {
  ok: false;
  error: string;
}

/** A successful action, optionally carrying extra fields (for example the new entity's id). */
export type Ok<T extends object = object> = { ok: true } & T;

/** Outcome of a store action: `Ok` with optional payload fields, or `Fail` with a message. */
export type ActionResult<T extends object = object> = Ok<T> | Fail;

/** Builds a `Fail`. */
export function fail(error: string): Fail {
  return { ok: false, error };
}

/** Builds an `Ok` with no payload. */
export function ok(): Ok;
/** Builds an `Ok` carrying `payload`. */
export function ok<T extends object>(payload: T): Ok<T>;
export function ok<T extends object>(payload?: T): Ok<T> | Ok {
  return payload ? { ok: true, ...payload } : { ok: true };
}
