/**
 * Password hashing for accounts: scrypt from Node's crypto module, with a random salt per
 * password. A stored hash carries its own cost settings ('scrypt$N$r$p$salt$hash'), so the cost
 * can be raised later without locking anyone out: old hashes still verify with the settings they
 * were made with.
 */
import { randomBytes, scrypt, timingSafeEqual } from 'node:crypto';

/** OWASP's minimum for scrypt: N = 2^17, r = 8, p = 1 (about 128 MB and a fraction of a second). */
export const DEFAULT_COST = Object.freeze({ N: 131072, r: 8, p: 1 });

const KEY_LENGTH = 32;
const SALT_LENGTH = 16;
/** Upper bounds accepted from a stored hash, so a tampered record cannot ask for absurd work. */
const MAX_N = 1 << 20;
const MAX_R = 16;
const MAX_P = 4;

function derive(password, salt, { N, r, p }) {
  return new Promise((resolve, reject) => {
    // scrypt needs 128 * N * r bytes; Node's default ceiling (32 MB) is below that for N = 2^17.
    scrypt(password.normalize('NFKC'), salt, KEY_LENGTH, { N, r, p, maxmem: 256 * N * r }, (error, key) => {
      if (error) reject(error);
      else resolve(key);
    });
  });
}

/** The string to store for `password`. */
export async function hashPassword(password, cost = DEFAULT_COST) {
  const salt = randomBytes(SALT_LENGTH);
  const key = await derive(password, salt, cost);
  return ['scrypt', cost.N, cost.r, cost.p, salt.toString('base64url'), key.toString('base64url')].join('$');
}

/** Whether `password` is the one `stored` was made from. False for a malformed `stored`. */
export async function verifyPassword(password, stored) {
  if (typeof stored !== 'string') return false;
  const parts = stored.split('$');
  if (parts.length !== 6 || parts[0] !== 'scrypt') return false;
  const N = Number(parts[1]);
  const r = Number(parts[2]);
  const p = Number(parts[3]);
  if (!Number.isInteger(N) || N < 2 || N > MAX_N || (N & (N - 1)) !== 0) return false;
  if (!Number.isInteger(r) || r < 1 || r > MAX_R || !Number.isInteger(p) || p < 1 || p > MAX_P) return false;
  const salt = Buffer.from(parts[4], 'base64url');
  const expected = Buffer.from(parts[5], 'base64url');
  if (salt.length === 0 || expected.length !== KEY_LENGTH) return false;
  let key;
  try {
    key = await derive(password, salt, { N, r, p });
  } catch {
    return false;
  }
  return timingSafeEqual(key, expected);
}
