/**
 * Checks the account forms make before asking the service, with the same rules and the same
 * wording (api/_lib/account/validate.js), so most mistakes are named without a round trip. The
 * service checks again: it is the one that decides.
 */

export const MIN_PASSWORD_LENGTH = 8;
export const MAX_NAME_LENGTH = 40;

const EMAIL_SHAPE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/** A sentence to show under the field, or null when the value is fine. */
export function nameError(value: string): string | null {
  const name = value.trim();
  if (name === '') return 'Enter your name.';
  return name.length > MAX_NAME_LENGTH ? `Use at most ${MAX_NAME_LENGTH} characters.` : null;
}

export function emailError(value: string): string | null {
  const email = value.trim();
  if (email === '') return 'Enter your email address.';
  return EMAIL_SHAPE.test(email) ? null : 'Enter an email address like name@example.com.';
}

export function newPasswordError(value: string): string | null {
  if (value === '') return 'Enter a password.';
  return value.length < MIN_PASSWORD_LENGTH ? `Use at least ${MIN_PASSWORD_LENGTH} characters.` : null;
}

/** Errors of a form by field name; `form` holds one that belongs to no field. */
export type FormErrors<F extends string> = Partial<Record<F | 'form', string>>;

/** Puts a failure from the account service under its field, or on the form when it names none of `fields`. */
export function failureErrors<F extends string>(failure: { message: string; field?: string }, fields: readonly F[]): FormErrors<F> {
  const field = fields.find((name) => name === failure.field);
  return (field ? { [field]: failure.message } : { form: failure.message }) as FormErrors<F>;
}
