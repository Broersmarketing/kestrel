/** A value accepted by {@link cx}: a class name, or a falsy value that is skipped. */
export type ClassValue = string | false | null | undefined;

/**
 * Joins class names, skipping falsy entries.
 * `cx('k-btn', active && 'k-btn--active', className)` -> `'k-btn k-btn--active'`.
 */
export function cx(...parts: ClassValue[]): string {
  let out = '';
  for (const part of parts) {
    if (part) out += out ? ` ${part}` : part;
  }
  return out;
}
