/**
 * The account service behind '/api/account/*': sign-up, log-in, the signed-in profile with its
 * preferences, confirming the email address, password changes, password resets by email and
 * account deletion.
 *
 *   POST /api/account/signup    { name, email, password, preferences? }  -> { user }, signs in
 *   POST /api/account/login     { email, password }                      -> { user }, signs in
 *   POST /api/account/logout                                             -> { ok }
 *   GET  /api/account/me                                                 -> { user } or 401
 *   PUT  /api/account/profile   { name?, preferences? }                  -> { user }
 *   POST /api/account/password  { currentPassword, newPassword }         -> { user }
 *   POST /api/account/delete    { password }                             -> { ok }, signs out
 *   POST /api/account/forgot    { email }                                -> { ok }, emails a link
 *   POST /api/account/reset     { token, password }                      -> { ok }, signs out everywhere
 *   POST /api/account/verify    { token }                                -> { ok }, confirms the address
 *   POST /api/account/verify-link                                        -> { user }, emails a new link
 *
 * The answers of /me (signed in or not) also carry `features: { passwordReset, emailVerification }`:
 * whether this site can send email, so the pages know whether to offer "Forgot your password?" and
 * to ask for the address to be confirmed.
 *
 * Errors are `{ error: { code, message, field? } }` with a matching HTTP status; `message` is
 * written for the person using the form.
 *
 * What is stored (see kv.js for the store):
 *   user:<id>        the account as JSON: id, email, name, password hash, preferences, timestamps,
 *                    and when its email address was confirmed (emailVerifiedAt), if it was
 *   email:<address>  the id of the account with that address (written with NX: one account each)
 *   session:<hash>   { userId, createdAt, refreshedAt }, expiring after SESSION_SECONDS
 *   sessions:<id>    the session hashes of an account, to end them all at once
 *   reset:<hash>     { userId } for a reset link, expiring after RESET_SECONDS
 *   resetOf:<id>     the hash of an account's latest reset link: asking again cancels the last
 *   verify:<hash>    { userId } for a confirmation link, expiring after VERIFY_SECONDS
 *   verifyOf:<id>    the hash of an account's latest confirmation link, cancelled the same way
 *   rate:<...>       attempt counters, expiring by themselves
 *
 * Signing in sets one cookie, `kestrel_session`: a random token, HttpOnly (scripts cannot read
 * it), SameSite=Lax and Secure. Only its SHA-256 is stored, so a copy of the database holds no
 * usable sessions. Passwords are stored as scrypt hashes (passwords.js).
 *
 * Requests that change something must be JSON and, when the browser says where they come from
 * (Origin), must come from this site: together with SameSite cookies that keeps other sites from
 * acting with a visitor's session.
 *
 * Email, only on a site with a mailer (see mail.js). Two messages exist: the link that confirms
 * an address, sent at sign-up and again on request, and the link to choose a new password. Each
 * link carries a random token in its fragment ('/verify#token=...', '/reset#token=...'), which
 * browsers do not send to servers, so it stays out of request logs; only the token's SHA-256 is
 * stored and it works once (a confirmation for a day, a reset for an hour). Choosing a new
 * password ends every session of the account.
 *
 * An unconfirmed account works like any other: confirming is asked for, not demanded, because a
 * site without a mailer could never do it. What it buys is certainty that the reset link can
 * reach the account's owner. A password reset confirms the address too, since its link arrived
 * there.
 */
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { KvError } from './kv.js';
import { MailError, resetMessage, verifyMessage } from './mail.js';
import { DEFAULT_COST, hashPassword, verifyPassword } from './passwords.js';
import { cleanEmail, cleanName, cleanPassword, cleanPreferences } from './validate.js';

export const ACCOUNT_PREFIX = '/api/account';
export const SESSION_COOKIE = 'kestrel_session';
/** How long a session lasts without a visit: 30 days. */
export const SESSION_SECONDS = 30 * 24 * 60 * 60;
/** A session used after this long gets its 30 days again. */
const SESSION_REFRESH_MS = 24 * 60 * 60 * 1000;
/** How long a reset link works: one hour. */
export const RESET_SECONDS = 60 * 60;
/** How long a link that confirms an email address works: one day. */
export const VERIFY_SECONDS = 24 * 60 * 60;
/** Largest request body read, in characters. A profile is a few hundred. */
const MAX_BODY = 16_384;

const MINUTE = 60;
/** Attempt limits: at most `max` per `window` seconds, counted per `by`. */
const LIMITS = {
  signup: { max: 10, window: 60 * MINUTE },
  loginIp: { max: 40, window: 15 * MINUTE },
  loginEmail: { max: 8, window: 15 * MINUTE },
  secret: { max: 10, window: 15 * MINUTE },
  forgotIp: { max: 10, window: 60 * MINUTE },
  forgotEmail: { max: 3, window: 60 * MINUTE },
  resetIp: { max: 20, window: 60 * MINUTE },
  verifyIp: { max: 30, window: 60 * MINUTE },
  verifySend: { max: 3, window: 60 * MINUTE },
};

function json(status, body, headers = {}) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', ...headers },
  });
}

function fail(status, code, message, field) {
  return json(status, { error: field ? { code, message, field } : { code, message } });
}

function sha256(text) {
  return createHash('sha256').update(text).digest('hex');
}

/** The value of one cookie in a Cookie header, or null. */
export function readCookie(header, name) {
  if (typeof header !== 'string') return null;
  for (const part of header.split(';')) {
    const index = part.indexOf('=');
    if (index === -1) continue;
    if (part.slice(0, index).trim() === name) return part.slice(index + 1).trim();
  }
  return null;
}

/** The visitor's address as the platform reports it; one shared bucket when it does not. */
function clientIp(request) {
  const real = request.headers.get('x-real-ip');
  if (real) return real.trim();
  const forwarded = request.headers.get('x-forwarded-for');
  if (forwarded) return forwarded.split(',')[0].trim();
  return 'unknown';
}

/** What the browser may know about an account: never the password hash. */
function publicUser(user) {
  return {
    id: user.id,
    email: user.email,
    emailVerified: typeof user.emailVerifiedAt === 'number',
    name: user.name,
    preferences: user.preferences,
    createdAt: user.createdAt,
  };
}

function minutes(seconds) {
  const count = Math.max(1, Math.ceil(seconds / 60));
  return count === 1 ? 'a minute' : `${count} minutes`;
}

/**
 * Builds the request handler. `kv` is the store; `now` the clock; `cost` the scrypt settings for
 * new passwords (tests use cheap ones); `secureCookies` is off only for the dev server, which
 * runs on plain http. `mailer` sends the confirmation and reset links (see mail.js); without one,
 * addresses are not confirmed and passwords cannot be reset. `origin` is the site's own address for that link ('https://example.com'), or a
 * function of the request; by default the address the request was made to.
 */
export function createAccountService({ kv, now = Date.now, cost = DEFAULT_COST, secureCookies = true, mailer = null, origin = null }) {
  const features = { passwordReset: mailer !== null, emailVerification: mailer !== null };
  // Verified against when the address has no account, so that answer takes as long as a wrong
  // password and does not reveal which addresses are registered.
  let decoyHash = null;

  function sessionCookie(token, maxAge) {
    const parts = [`${SESSION_COOKIE}=${token}`, 'Path=/', 'HttpOnly', 'SameSite=Lax', `Max-Age=${maxAge}`];
    if (secureCookies) parts.push('Secure');
    return parts.join('; ');
  }

  async function limited(kind, key) {
    const limit = LIMITS[kind];
    const count = await kv.incr(`rate:${kind}:${key}`, limit.window);
    return count > limit.max ? fail(429, 'rate-limited', `Too many attempts. Try again in ${minutes(limit.window)}.`) : null;
  }

  async function readUser(id) {
    const raw = await kv.get(`user:${id}`);
    if (raw === null) return null;
    try {
      const user = JSON.parse(raw);
      return user && typeof user === 'object' && typeof user.id === 'string' ? user : null;
    } catch {
      return null;
    }
  }

  async function writeUser(user) {
    await kv.set(`user:${user.id}`, JSON.stringify(user));
  }

  /** Starts a session for `userId` and returns the Set-Cookie value that hands it to the browser. */
  async function startSession(userId) {
    const token = randomBytes(32).toString('base64url');
    const hash = sha256(token);
    const at = now();
    await kv.set(`session:${hash}`, JSON.stringify({ userId, createdAt: at, refreshedAt: at }), { ex: SESSION_SECONDS });
    await kv.sadd(`sessions:${userId}`, hash);
    await kv.expire(`sessions:${userId}`, SESSION_SECONDS);
    return sessionCookie(token, SESSION_SECONDS);
  }

  /** Ends every session of `userId`, except the one with hash `keep`. */
  async function endSessions(userId, keep = null) {
    const hashes = await kv.smembers(`sessions:${userId}`);
    const doomed = hashes.filter((hash) => hash !== keep);
    if (doomed.length > 0) await kv.del(...doomed.map((hash) => `session:${hash}`));
    for (const hash of doomed) await kv.srem(`sessions:${userId}`, hash);
  }

  /**
   * The signed-in account of a request: `{ user, hash, cookie }`, or null. `cookie` is set when
   * the session was given its 30 days again and the browser's copy needs the same.
   */
  async function authenticate(request) {
    const token = readCookie(request.headers.get('cookie'), SESSION_COOKIE);
    if (!token || token.length > 128) return null;
    const hash = sha256(token);
    const raw = await kv.get(`session:${hash}`);
    if (raw === null) return null;
    let session;
    try {
      session = JSON.parse(raw);
    } catch {
      return null;
    }
    if (!session || typeof session.userId !== 'string') return null;
    const user = await readUser(session.userId);
    if (!user) {
      await kv.del(`session:${hash}`);
      return null;
    }
    let cookie = null;
    const at = now();
    if (typeof session.refreshedAt !== 'number' || at - session.refreshedAt > SESSION_REFRESH_MS) {
      await kv.set(`session:${hash}`, JSON.stringify({ ...session, refreshedAt: at }), { ex: SESSION_SECONDS });
      await kv.expire(`sessions:${user.id}`, SESSION_SECONDS);
      cookie = sessionCookie(token, SESSION_SECONDS);
    }
    return { user, hash, cookie };
  }

  const signedOut = () => json(401, { error: { code: 'signed-out', message: 'You are not logged in.' }, features });

  async function signup(request, body) {
    const name = cleanName(body.name);
    if (name.error) return fail(400, 'invalid', name.error, 'name');
    const email = cleanEmail(body.email);
    if (email.error) return fail(400, 'invalid', email.error, 'email');
    const password = cleanPassword(body.password);
    if (password.error) return fail(400, 'invalid', password.error, 'password');
    const blocked = await limited('signup', clientIp(request));
    if (blocked) return blocked;

    const id = randomUUID();
    const passwordHash = await hashPassword(password.value, cost);
    // NX: of two sign-ups with one address, exactly one gets it.
    const claimed = await kv.set(`email:${email.value}`, id, { nx: true });
    if (!claimed) return fail(409, 'email-taken', 'An account with this email address already exists. Log in instead.', 'email');
    const at = now();
    const user = { id, email: email.value, name: name.value, password: passwordHash, preferences: cleanPreferences(body.preferences), createdAt: at, updatedAt: at };
    try {
      await writeUser(user);
    } catch (error) {
      await kv.del(`email:${email.value}`).catch(() => {});
      throw error;
    }
    // The account exists from here on, so a confirmation email that cannot be sent does not undo
    // the sign-up: the account page offers to send it again.
    if (mailer) await sendVerification(request, user).catch(() => {});
    return json(201, { user: publicUser(user) }, { 'set-cookie': await startSession(id) });
  }

  async function login(request, body) {
    const email = cleanEmail(body.email);
    if (email.error) return fail(400, 'invalid', email.error, 'email');
    if (typeof body.password !== 'string' || body.password === '') return fail(400, 'invalid', 'Enter your password.', 'password');
    const blocked = (await limited('loginIp', clientIp(request))) ?? (await limited('loginEmail', email.value));
    if (blocked) return blocked;

    const id = await kv.get(`email:${email.value}`);
    const user = id === null ? null : await readUser(id);
    let matches = false;
    if (user && body.password.length <= 200) {
      matches = await verifyPassword(body.password, user.password);
    } else {
      decoyHash ??= await hashPassword('decoy', cost);
      await verifyPassword(body.password.slice(0, 200), decoyHash);
    }
    if (!user || !matches) return fail(401, 'wrong-credentials', 'That email address and password do not match an account.');
    // A correct password clears the address's failed attempts; the per-visitor count stays.
    await kv.del(`rate:loginEmail:${email.value}`);
    return json(200, { user: publicUser(user) }, { 'set-cookie': await startSession(user.id) });
  }

  async function logout(request) {
    const session = await authenticate(request);
    if (session) {
      await kv.del(`session:${session.hash}`);
      await kv.srem(`sessions:${session.user.id}`, session.hash);
    }
    return json(200, { ok: true }, { 'set-cookie': sessionCookie('', 0) });
  }

  async function me(request) {
    const session = await authenticate(request);
    if (!session) return signedOut();
    return json(200, { user: publicUser(session.user), features }, session.cookie ? { 'set-cookie': session.cookie } : {});
  }

  async function profile(request, body) {
    const session = await authenticate(request);
    if (!session) return signedOut();
    const user = { ...session.user };
    if ('name' in body) {
      const name = cleanName(body.name);
      if (name.error) return fail(400, 'invalid', name.error, 'name');
      user.name = name.value;
    }
    // Preferences are replaced field by field, so saving one section keeps the others.
    if ('preferences' in body) user.preferences = { ...user.preferences, ...cleanPreferences(body.preferences) };
    user.updatedAt = now();
    await writeUser(user);
    return json(200, { user: publicUser(user) });
  }

  async function changePassword(request, body) {
    const session = await authenticate(request);
    if (!session) return signedOut();
    const blocked = await limited('secret', session.user.id);
    if (blocked) return blocked;
    if (typeof body.currentPassword !== 'string' || !(await verifyPassword(body.currentPassword.slice(0, 200), session.user.password))) {
      return fail(403, 'wrong-password', 'That is not your current password.', 'currentPassword');
    }
    const next = cleanPassword(body.newPassword);
    if (next.error) return fail(400, 'invalid', next.error, 'newPassword');
    const user = { ...session.user, password: await hashPassword(next.value, cost), updatedAt: now() };
    await writeUser(user);
    // Whoever else was signed in with the old password is signed out; this browser stays.
    await endSessions(user.id, session.hash);
    return json(200, { user: publicUser(user) });
  }

  async function deleteAccount(request, body) {
    const session = await authenticate(request);
    if (!session) return signedOut();
    const blocked = await limited('secret', session.user.id);
    if (blocked) return blocked;
    if (typeof body.password !== 'string' || !(await verifyPassword(body.password.slice(0, 200), session.user.password))) {
      return fail(403, 'wrong-password', 'That is not your password.', 'password');
    }
    await endSessions(session.user.id);
    await cancelReset(session.user.id);
    await cancelVerification(session.user.id);
    await kv.del(`sessions:${session.user.id}`, `user:${session.user.id}`, `email:${session.user.email}`, `rate:loginEmail:${session.user.email}`);
    return json(200, { ok: true }, { 'set-cookie': sessionCookie('', 0) });
  }

  /** Makes the reset link an account still has, if any, useless. */
  async function cancelReset(userId) {
    const previous = await kv.get(`resetOf:${userId}`);
    if (previous !== null) await kv.del(`reset:${previous}`, `resetOf:${userId}`);
  }

  function siteOrigin(request) {
    const value = typeof origin === 'function' ? origin(request) : origin;
    return (value || new URL(request.url).origin).replace(/\/+$/, '');
  }

  const resetUnavailable = () => fail(503, 'reset-unavailable', 'This site cannot send email, so a password cannot be reset here.');

  /**
   * Emails a link to choose a new password. The answer is the same whether or not the address
   * has an account, so it does not tell which addresses are registered.
   */
  async function forgot(request, body) {
    if (!mailer) return resetUnavailable();
    const email = cleanEmail(body.email);
    if (email.error) return fail(400, 'invalid', email.error, 'email');
    const blocked = (await limited('forgotIp', clientIp(request))) ?? (await limited('forgotEmail', email.value));
    if (blocked) return blocked;

    const id = await kv.get(`email:${email.value}`);
    const user = id === null ? null : await readUser(id);
    if (user) {
      await cancelReset(user.id);
      const token = randomBytes(32).toString('base64url');
      const hash = sha256(token);
      await kv.set(`reset:${hash}`, JSON.stringify({ userId: user.id, createdAt: now() }), { ex: RESET_SECONDS });
      await kv.set(`resetOf:${user.id}`, hash, { ex: RESET_SECONDS });
      const site = siteOrigin(request);
      try {
        await mailer.send(resetMessage({ to: user.email, link: `${site}/reset#token=${token}`, site: new URL(site).host, minutes: RESET_SECONDS / 60 }));
      } catch (error) {
        await cancelReset(user.id);
        if (error instanceof MailError) return fail(502, 'mail-failed', 'The email could not be sent. Try again in a moment.');
        throw error;
      }
    }
    return json(200, { ok: true });
  }

  /** Sets a new password with the token of a reset link, and ends every session of the account. */
  async function reset(request, body) {
    if (!mailer) return resetUnavailable();
    const blocked = await limited('resetIp', clientIp(request));
    if (blocked) return blocked;
    const expired = () => fail(400, 'reset-expired', 'This link has expired or was already used. Ask for a new one.');
    if (typeof body.token !== 'string' || !/^[\w-]{20,128}$/.test(body.token)) return expired();
    const password = cleanPassword(body.password);
    if (password.error) return fail(400, 'invalid', password.error, 'password');

    const hash = sha256(body.token);
    const raw = await kv.get(`reset:${hash}`);
    if (raw === null) return expired();
    // Used up before anything else happens: a link works once.
    await kv.del(`reset:${hash}`);
    let entry;
    try {
      entry = JSON.parse(raw);
    } catch {
      return expired();
    }
    const user = entry && typeof entry.userId === 'string' ? await readUser(entry.userId) : null;
    if (!user) return expired();
    await kv.del(`resetOf:${user.id}`);
    // The link arrived at the account's address, so the address is confirmed as well.
    const at = now();
    await writeUser({ ...user, password: await hashPassword(password.value, cost), emailVerifiedAt: user.emailVerifiedAt ?? at, updatedAt: at });
    await cancelVerification(user.id);
    // Whoever was signed in with the old password is signed out, this browser included.
    await endSessions(user.id);
    await kv.del(`rate:loginEmail:${user.email}`);
    return json(200, { ok: true }, { 'set-cookie': sessionCookie('', 0) });
  }

  /** Makes the confirmation link an account still has, if any, useless. */
  async function cancelVerification(userId) {
    const previous = await kv.get(`verifyOf:${userId}`);
    if (previous !== null) await kv.del(`verify:${previous}`, `verifyOf:${userId}`);
  }

  /** Emails `user` a link that confirms their address, replacing any earlier one. Throws when the email cannot be sent. */
  async function sendVerification(request, user) {
    await cancelVerification(user.id);
    const token = randomBytes(32).toString('base64url');
    const hash = sha256(token);
    await kv.set(`verify:${hash}`, JSON.stringify({ userId: user.id, createdAt: now() }), { ex: VERIFY_SECONDS });
    await kv.set(`verifyOf:${user.id}`, hash, { ex: VERIFY_SECONDS });
    const site = siteOrigin(request);
    try {
      await mailer.send(verifyMessage({ to: user.email, link: `${site}/verify#token=${token}`, site: new URL(site).host, hours: VERIFY_SECONDS / 3600 }));
    } catch (error) {
      await cancelVerification(user.id);
      throw error;
    }
  }

  /**
   * Confirms an email address with the token of an emailed link. It needs no session: the link
   * may be opened in another browser than the one that signed up.
   */
  async function verify(request, body) {
    const blocked = await limited('verifyIp', clientIp(request));
    if (blocked) return blocked;
    const expired = () => fail(400, 'verify-expired', 'This link has expired or was already used.');
    if (typeof body.token !== 'string' || !/^[\w-]{20,128}$/.test(body.token)) return expired();
    const hash = sha256(body.token);
    const raw = await kv.get(`verify:${hash}`);
    if (raw === null) return expired();
    await kv.del(`verify:${hash}`);
    let entry;
    try {
      entry = JSON.parse(raw);
    } catch {
      return expired();
    }
    const user = entry && typeof entry.userId === 'string' ? await readUser(entry.userId) : null;
    if (!user) return expired();
    await kv.del(`verifyOf:${user.id}`);
    if (typeof user.emailVerifiedAt !== 'number') {
      const at = now();
      await writeUser({ ...user, emailVerifiedAt: at, updatedAt: at });
    }
    return json(200, { ok: true });
  }

  /** Emails the signed-in account a new confirmation link, unless its address is confirmed already. */
  async function verifyLink(request) {
    const session = await authenticate(request);
    if (!session) return signedOut();
    if (typeof session.user.emailVerifiedAt === 'number') return json(200, { user: publicUser(session.user) });
    if (!mailer) return fail(503, 'verify-unavailable', 'This site cannot send email, so an address cannot be confirmed here.');
    const blocked = await limited('verifySend', session.user.id);
    if (blocked) return blocked;
    try {
      await sendVerification(request, session.user);
    } catch (error) {
      if (error instanceof MailError) return fail(502, 'mail-failed', 'The email could not be sent. Try again in a moment.');
      throw error;
    }
    return json(200, { user: publicUser(session.user) });
  }

  const ROUTES = {
    'POST /signup': signup,
    'POST /login': login,
    'POST /logout': logout,
    'GET /me': me,
    'PUT /profile': profile,
    'POST /password': changePassword,
    'POST /delete': deleteAccount,
    'POST /forgot': forgot,
    'POST /reset': reset,
    'POST /verify': verify,
    'POST /verify-link': verifyLink,
  };

  /** Whether a request that changes something was made by this site's own pages. */
  function sameOrigin(request, url) {
    const origin = request.headers.get('origin');
    if (origin === null) return true; // not a browser form or script from elsewhere: those always send it
    try {
      return new URL(origin).host === url.host;
    } catch {
      return false;
    }
  }

  return async function handleAccountRequest(request) {
    let url;
    try {
      url = new URL(request.url);
    } catch {
      return fail(400, 'invalid', 'This address is not valid.');
    }
    if (!url.pathname.startsWith(ACCOUNT_PREFIX + '/')) return fail(404, 'not-found', 'There is nothing at this address.');
    const path = url.pathname.slice(ACCOUNT_PREFIX.length).replace(/\/+$/, '');
    const route = ROUTES[`${request.method} ${path}`];
    if (!route) {
      const known = Object.keys(ROUTES).some((key) => key.endsWith(` ${path}`));
      return known ? fail(405, 'method-not-allowed', 'This address does not accept that kind of request.') : fail(404, 'not-found', 'There is nothing at this address.');
    }

    let body = {};
    if (request.method !== 'GET') {
      if (!sameOrigin(request, url)) return fail(403, 'forbidden', 'This request did not come from Kestrel.');
      if (!(request.headers.get('content-type') ?? '').toLowerCase().startsWith('application/json')) {
        return fail(415, 'invalid', 'Requests must be sent as JSON.');
      }
      let text;
      try {
        text = await request.text();
      } catch {
        return fail(400, 'invalid', 'The request could not be read.');
      }
      if (text.length > MAX_BODY) return fail(413, 'invalid', 'The request is too large.');
      if (text.trim() !== '') {
        try {
          body = JSON.parse(text);
        } catch {
          return fail(400, 'invalid', 'The request is not valid JSON.');
        }
      }
      if (typeof body !== 'object' || body === null || Array.isArray(body)) return fail(400, 'invalid', 'The request must be a JSON object.');
    }

    try {
      return await route(request, body);
    } catch (error) {
      if (error instanceof KvError) return fail(503, 'unavailable', 'Accounts are not reachable right now. Try again in a moment.');
      throw error;
    }
  };
}

/** The answer to every account request on a site without a database. */
export function accountsNotConfigured() {
  return fail(503, 'not-configured', 'Accounts are not set up on this site yet.');
}
