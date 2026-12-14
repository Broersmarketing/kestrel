/**
 * Small, dependency-free helpers for narrowing untrusted values (persisted storage, form input)
 * and for the list/name rules shared by watchlists and saved layouts. Everything here is pure.
 */
import type { Fail } from './result';
import { fail } from './result';

/** Longest allowed watchlist / layout name, in characters. */
export const MAX_NAME_LENGTH = 32;

/** True for plain objects (not null, not arrays). */
export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** `value` if it is a string, otherwise `fallback`. */
export function asString(value: unknown, fallback: string): string {
  return typeof value === 'string' ? value : fallback;
}

/** `value` if it is a boolean, otherwise `fallback`. */
export function asBoolean(value: unknown, fallback: boolean): boolean {
  return typeof value === 'boolean' ? value : fallback;
}

/** `value` if it is a finite number (NaN and ±Infinity are rejected), otherwise `fallback`. */
export function asFiniteNumber(value: unknown, fallback: number): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : fallback;
}

/** `value` if it is one of `allowed`, otherwise `fallback`. */
export function oneOf<T extends string>(value: unknown, allowed: readonly T[], fallback: T): T {
  return typeof value === 'string' && (allowed as readonly string[]).includes(value) ? (value as T) : fallback;
}

/** Clamps `value` to [min, max]. A non-finite `value` returns `min`. */
export function clamp(value: number, min: number, max: number): number {
  if (!Number.isFinite(value)) return min;
  return Math.min(max, Math.max(min, value));
}

/** Trims and collapses internal runs of whitespace, so 'A  B ' and 'A B' are the same name. */
export function normalizeName(raw: string): string {
  return raw.replace(/\s+/g, ' ').trim();
}

function charLength(text: string): number {
  return Array.from(text).length;
}

/**
 * Validates a user-supplied list or layout name.
 *  - the name is trimmed and internal whitespace collapsed;
 *  - it must be 1..MAX_NAME_LENGTH characters;
 *  - it must not match any name in `taken`, compared case-insensitively.
 * `noun` is used in messages ('Watchlist', 'Layout'). When renaming, leave the entity's own
 * current name out of `taken` so that re-submitting it (or changing only its case) is allowed.
 */
export function validateName(
  raw: unknown,
  taken: readonly string[],
  noun: string,
): { ok: true; name: string } | Fail {
  if (typeof raw !== 'string') return fail(`${noun} name is required.`);
  const name = normalizeName(raw);
  if (name.length === 0) return fail(`${noun} name is required.`);
  if (charLength(name) > MAX_NAME_LENGTH) {
    return fail(`${noun} name can be at most ${MAX_NAME_LENGTH} characters.`);
  }
  const lowered = name.toLowerCase();
  if (taken.some((other) => other.toLowerCase() === lowered)) {
    return fail(`A ${noun.toLowerCase()} named "${name}" already exists.`);
  }
  return { ok: true, name };
}

/**
 * A name derived from `base` that is not in `taken` (case-insensitive) and fits MAX_NAME_LENGTH:
 * 'Tech copy', then 'Tech copy 2', 'Tech copy 3'… The base is shortened when needed to make room
 * for the suffix.
 */
export function copyName(base: string, taken: readonly string[]): string {
  const used = new Set(taken.map((name) => name.toLowerCase()));
  for (let n = 1; n < 10_000; n += 1) {
    const suffix = n === 1 ? ' copy' : ` copy ${n}`;
    const room = MAX_NAME_LENGTH - suffix.length;
    const candidate = normalizeName(Array.from(normalizeName(base)).slice(0, room).join('')) + suffix;
    if (!used.has(candidate.toLowerCase())) return candidate;
  }
  return normalizeName(base).slice(0, MAX_NAME_LENGTH);
}

/**
 * Returns a copy of `items` with the element at `from` moved to position `to` (`to` is clamped to
 * the array). Returns the SAME array when the move is a no-op or `from` is out of range, so
 * callers can skip a state update by comparing references.
 */
export function moveItem<T>(items: readonly T[], from: number, to: number): readonly T[] {
  if (!Number.isInteger(from) || !Number.isFinite(to)) return items;
  if (from < 0 || from >= items.length) return items;
  const target = clamp(Math.round(to), 0, items.length - 1);
  if (target === from) return items;
  const next = items.slice();
  const [moved] = next.splice(from, 1);
  next.splice(target, 0, moved);
  return next;
}

/**
 * Structural equality for plain JSON-like data (primitives, arrays, plain objects). Object key
 * order is irrelevant and keys whose value is `undefined` are treated as absent, so a value
 * compares equal to its own JSON round trip. NaN equals NaN, and -0 equals 0 (JSON writes both
 * as `0`, so a drawing anchored at a price of -0 must not make a saved layout look edited).
 */
export function deepEqual(a: unknown, b: unknown): boolean {
  if (a === b || Object.is(a, b)) return true;
  if (typeof a !== 'object' || typeof b !== 'object' || a === null || b === null) return false;
  const aIsArray = Array.isArray(a);
  if (aIsArray !== Array.isArray(b)) return false;
  if (aIsArray) {
    const left = a as unknown[];
    const right = b as unknown[];
    if (left.length !== right.length) return false;
    for (let i = 0; i < left.length; i += 1) {
      if (!deepEqual(left[i], right[i])) return false;
    }
    return true;
  }
  const left = a as Record<string, unknown>;
  const right = b as Record<string, unknown>;
  const leftKeys = Object.keys(left).filter((key) => left[key] !== undefined);
  const rightKeys = Object.keys(right).filter((key) => right[key] !== undefined);
  if (leftKeys.length !== rightKeys.length) return false;
  for (const key of leftKeys) {
    if (right[key] === undefined || !deepEqual(left[key], right[key])) return false;
  }
  return true;
}

/**
 * Deep copy of plain JSON-like data. The result shares no references with the input, drops
 * `undefined` properties and contains only JSON types, exactly as if it had been persisted and
 * read back.
 */
export function cloneJson<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
}

/**
 * A usable name from a stored (untrusted) one: normalised, cut to MAX_NAME_LENGTH, replaced by
 * `fallback` when empty or not a string, and made unique against `taken` (case-insensitive) by
 * appending ' 2', ' 3'… Used when repairing persisted lists so a hand-edited duplicate name does
 * not discard the whole entry.
 */
export function repairName(raw: unknown, taken: readonly string[], fallback: string): string {
  const cut = (text: string, length: number) => normalizeName(Array.from(text).slice(0, length).join(''));
  let base = typeof raw === 'string' ? cut(normalizeName(raw), MAX_NAME_LENGTH) : '';
  if (base === '') base = cut(fallback, MAX_NAME_LENGTH);
  const used = new Set(taken.map((name) => name.toLowerCase()));
  if (!used.has(base.toLowerCase())) return base;
  for (let n = 2; n < 10_000; n += 1) {
    const suffix = ` ${n}`;
    const candidate = cut(base, MAX_NAME_LENGTH - suffix.length) + suffix;
    if (!used.has(candidate.toLowerCase())) return candidate;
  }
  return base;
}
