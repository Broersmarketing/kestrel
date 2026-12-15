// @vitest-environment node
import { beforeEach, describe, expect, it } from 'vitest';
import { memoryKv, upstashKv } from './kv.js';
import { hashPassword, verifyPassword } from './passwords.js';
import { SESSION_COOKIE, accountsNotConfigured, createAccountService, readCookie } from './service.js';
import { cleanEmail, cleanName, cleanPassword, cleanPreferences } from './validate.js';

const SITE = 'https://kestrel.example';
/** Cheap scrypt settings: the tests check behaviour, not strength. */
const COST = { N: 16, r: 1, p: 1 };
const DAY = 86_400_000;

let clock;
let kv;
let handle;

beforeEach(() => {
  clock = Date.UTC(2026, 11, 15, 12, 0, 0);
  kv = memoryKv({ now: () => clock });
  handle = createAccountService({ kv, now: () => clock, cost: COST });
});

function call(method, path, body, { cookie, headers = {} } = {}) {
  const init = { method, headers: { ...headers } };
  if (cookie) init.headers.cookie = cookie;
  if (method !== 'GET') {
    init.headers['content-type'] ??= 'application/json';
    init.headers.origin ??= SITE;
    if (body !== undefined) init.body = typeof body === 'string' ? body : JSON.stringify(body);
  }
  return handle(new Request(`${SITE}/api/account${path}`, init));
}

/** The 'name=value' pair of the session cookie a response sets, ready to send back. */
function cookieOf(response) {
  const header = response.headers.get('set-cookie');
  return header ? header.split(';')[0] : null;
}

const ROBIN = { name: 'Robin', email: 'robin@example.com', password: 'correct horse battery' };

async function signUp(details = ROBIN) {
  const response = await call('POST', '/signup', details);
  return { response, cookie: cookieOf(response), body: await response.json() };
}

describe('sign-up', () => {
  it('creates the account, signs in with a locked-down cookie and never returns the password', async () => {
    const { response, body } = await signUp({ ...ROBIN, email: '  Robin@Example.COM ', preferences: { theme: 'light', markets: ['stocks', 'forex'] } });
    expect(response.status).toBe(201);
    expect(body.user).toMatchObject({ email: 'robin@example.com', name: 'Robin', preferences: { theme: 'light', markets: ['stocks', 'forex'] } });
    expect(body.user.id).toMatch(/^[0-9a-f-]{36}$/);
    expect(JSON.stringify(body)).not.toContain('scrypt');
    expect(body.user.password).toBeUndefined();

    const cookie = response.headers.get('set-cookie');
    expect(cookie).toMatch(new RegExp(`^${SESSION_COOKIE}=[\\w-]{43}; Path=/; HttpOnly; SameSite=Lax; Max-Age=2592000; Secure$`));
    expect(response.headers.get('cache-control')).toBe('no-store');
  });

  it('stores a hash of the password and of the session token, not the values themselves', async () => {
    const { cookie } = await signUp();
    const stored = JSON.stringify(kv.dump());
    expect(stored).not.toContain(ROBIN.password);
    expect(stored).not.toContain(cookie.split('=')[1]);
    expect(stored).toContain('scrypt$16$1$1$');
  });

  it('refuses a second account with the same address, whatever its capitals', async () => {
    await signUp();
    const { response, body } = await signUp({ ...ROBIN, email: 'ROBIN@example.com', name: 'Someone else' });
    expect(response.status).toBe(409);
    expect(body.error).toMatchObject({ code: 'email-taken', field: 'email' });
    expect(response.headers.get('set-cookie')).toBeNull();
  });

  it('names the field that is wrong', async () => {
    for (const [patch, field] of [
      [{ name: '   ' }, 'name'],
      [{ email: 'robin' }, 'email'],
      [{ password: 'short' }, 'password'],
    ]) {
      const { response, body } = await signUp({ ...ROBIN, ...patch });
      expect(response.status).toBe(400);
      expect(body.error.field).toBe(field);
    }
  });

  it('stops after ten sign-ups an hour from one address, and allows them again later', async () => {
    const from = { headers: { 'x-forwarded-for': '203.0.113.9, 10.0.0.1' } };
    for (let i = 0; i < 10; i += 1) {
      expect((await call('POST', '/signup', { ...ROBIN, email: `robin${i}@example.com` }, from)).status).toBe(201);
    }
    const blocked = await call('POST', '/signup', { ...ROBIN, email: 'robin10@example.com' }, from);
    expect(blocked.status).toBe(429);
    expect((await blocked.json()).error.code).toBe('rate-limited');
    // Someone else is not affected.
    expect((await call('POST', '/signup', { ...ROBIN, email: 'other@example.com' }, { headers: { 'x-forwarded-for': '198.51.100.4' } })).status).toBe(201);
    clock += 61 * 60_000;
    expect((await call('POST', '/signup', { ...ROBIN, email: 'robin10@example.com' }, from)).status).toBe(201);
  });
});

describe('log-in and sessions', () => {
  it('logs in with the right password and answers /me with the account', async () => {
    await signUp();
    const response = await call('POST', '/login', { email: 'Robin@example.com', password: ROBIN.password });
    expect(response.status).toBe(200);
    const me = await call('GET', '/me', undefined, { cookie: cookieOf(response) });
    expect(me.status).toBe(200);
    expect((await me.json()).user.email).toBe('robin@example.com');
  });

  it('gives the same answer for a wrong password and an unknown address', async () => {
    await signUp();
    const wrong = await call('POST', '/login', { email: ROBIN.email, password: 'not the password' });
    const unknown = await call('POST', '/login', { email: 'nobody@example.com', password: 'not the password' });
    expect(wrong.status).toBe(401);
    expect(unknown.status).toBe(401);
    expect(await wrong.json()).toEqual(await unknown.json());
    expect(wrong.headers.get('set-cookie')).toBeNull();
  });

  it('locks an address after eight wrong passwords, even for the right one, until the window passes', async () => {
    await signUp();
    for (let i = 0; i < 8; i += 1) {
      expect((await call('POST', '/login', { email: ROBIN.email, password: 'wrong password' })).status).toBe(401);
    }
    expect((await call('POST', '/login', { email: ROBIN.email, password: ROBIN.password })).status).toBe(429);
    clock += 16 * 60_000;
    expect((await call('POST', '/login', { email: ROBIN.email, password: ROBIN.password })).status).toBe(200);
  });

  it('answers /me with 401 without a session, with an unknown one, and after logging out', async () => {
    expect((await call('GET', '/me')).status).toBe(401);
    expect((await call('GET', '/me', undefined, { cookie: `${SESSION_COOKIE}=made-up` })).status).toBe(401);
    const { cookie } = await signUp();
    const out = await call('POST', '/logout', undefined, { cookie });
    expect(out.status).toBe(200);
    expect(out.headers.get('set-cookie')).toContain('Max-Age=0');
    expect((await call('GET', '/me', undefined, { cookie })).status).toBe(401);
  });

  it('ends a session after 30 days without a visit, and keeps one that is visited', async () => {
    const { cookie } = await signUp();
    clock += 20 * DAY;
    const visit = await call('GET', '/me', undefined, { cookie });
    expect(visit.status).toBe(200);
    expect(visit.headers.get('set-cookie')).toContain('Max-Age=2592000');
    clock += 20 * DAY;
    expect((await call('GET', '/me', undefined, { cookie })).status).toBe(200);
    clock += 31 * DAY;
    expect((await call('GET', '/me', undefined, { cookie })).status).toBe(401);
  });

  it('does not re-send the cookie on a visit within a day', async () => {
    const { cookie } = await signUp();
    clock += 3_600_000;
    expect((await call('GET', '/me', undefined, { cookie })).headers.get('set-cookie')).toBeNull();
  });
});

describe('profile', () => {
  it('saves a name and preferences, section by section', async () => {
    const { cookie } = await signUp({ ...ROBIN, preferences: { theme: 'dark', markets: ['stocks'] } });
    const saved = await call('PUT', '/profile', { name: '  Robin   B. ', preferences: { palette: 'cb', chart: { symbol: 'btc-perp', interval: '15m', chartType: 'candles' } } }, { cookie });
    expect(saved.status).toBe(200);
    expect((await saved.json()).user).toMatchObject({
      name: 'Robin B.',
      preferences: { theme: 'dark', markets: ['stocks'], palette: 'cb', chart: { symbol: 'BTC-PERP', interval: '15m', chartType: 'candles' } },
    });
    const me = await (await call('GET', '/me', undefined, { cookie })).json();
    expect(me.user.preferences.palette).toBe('cb');
  });

  it('keeps anything that is not a known, short preference out of the profile', async () => {
    const { cookie } = await signUp();
    const saved = await call(
      'PUT',
      '/profile',
      { preferences: { theme: '<script>', palette: 7, markets: ['stocks', 'stocks', { a: 1 }, 'x'.repeat(40)], chart: { symbol: 'not a ticker!' }, extra: 'x'.repeat(500) } },
      { cookie },
    );
    expect((await saved.json()).user.preferences).toEqual({ markets: ['stocks'] });
  });

  it('needs a session', async () => {
    expect((await call('PUT', '/profile', { name: 'X' })).status).toBe(401);
  });
});

describe('password change and deletion', () => {
  it('changes the password, keeps this browser signed in and signs the others out', async () => {
    const { cookie } = await signUp();
    const other = cookieOf(await call('POST', '/login', { email: ROBIN.email, password: ROBIN.password }));

    const refused = await call('POST', '/password', { currentPassword: 'wrong', newPassword: 'a brand new password' }, { cookie });
    expect(refused.status).toBe(403);
    expect((await refused.json()).error.field).toBe('currentPassword');
    const tooShort = await call('POST', '/password', { currentPassword: ROBIN.password, newPassword: 'short' }, { cookie });
    expect((await tooShort.json()).error.field).toBe('newPassword');

    expect((await call('POST', '/password', { currentPassword: ROBIN.password, newPassword: 'a brand new password' }, { cookie })).status).toBe(200);
    expect((await call('GET', '/me', undefined, { cookie })).status).toBe(200);
    expect((await call('GET', '/me', undefined, { cookie: other })).status).toBe(401);
    expect((await call('POST', '/login', { email: ROBIN.email, password: ROBIN.password })).status).toBe(401);
    expect((await call('POST', '/login', { email: ROBIN.email, password: 'a brand new password' })).status).toBe(200);
  });

  it('deletes the account and everything stored for it, after checking the password', async () => {
    const { cookie } = await signUp();
    expect((await call('POST', '/delete', { password: 'wrong' }, { cookie })).status).toBe(403);
    const gone = await call('POST', '/delete', { password: ROBIN.password }, { cookie });
    expect(gone.status).toBe(200);
    expect(gone.headers.get('set-cookie')).toContain('Max-Age=0');
    expect(kv.dump().filter(([key]) => !key.startsWith('rate:'))).toEqual([]);
    expect((await call('GET', '/me', undefined, { cookie })).status).toBe(401);
    // The address is free again.
    expect((await signUp()).response.status).toBe(201);
  });
});

describe('request checks', () => {
  it('refuses changes from another site, changes that are not JSON, and bodies that are not objects', async () => {
    expect((await call('POST', '/signup', ROBIN, { headers: { origin: 'https://evil.example' } })).status).toBe(403);
    expect((await call('POST', '/signup', 'name=Robin', { headers: { 'content-type': 'application/x-www-form-urlencoded' } })).status).toBe(415);
    expect((await call('POST', '/signup', '{not json')).status).toBe(400);
    expect((await call('POST', '/signup', '[1,2]')).status).toBe(400);
    expect((await call('POST', '/signup', { ...ROBIN, name: 'x'.repeat(20_000) })).status).toBe(413);
    expect(kv.dump()).toEqual([]);
  });

  it('answers 404 for unknown paths and 405 for the wrong method', async () => {
    expect((await call('GET', '/nothing')).status).toBe(404);
    expect((await call('GET', '/signup')).status).toBe(405);
    expect((await call('POST', '/me')).status).toBe(405);
    expect((await handle(new Request(`${SITE}/api/accountX/me`))).status).toBe(404);
  });

  it('answers 503 when the database is down, and when there is none', async () => {
    const broken = createAccountService({
      kv: upstashKv({ url: 'https://db.example', token: 't', fetchImpl: async () => { throw new Error('offline'); } }),
      cost: COST,
    });
    const response = await broken(new Request(`${SITE}/api/account/me`, { headers: { cookie: `${SESSION_COOKIE}=abc` } }));
    expect(response.status).toBe(503);
    expect((await response.json()).error.code).toBe('unavailable');
    const none = accountsNotConfigured();
    expect(none.status).toBe(503);
    expect((await none.json()).error.code).toBe('not-configured');
  });
});

describe('upstashKv', () => {
  function fakeUpstash() {
    const calls = [];
    const fetchImpl = async (url, init) => {
      const body = JSON.parse(init.body);
      calls.push({ url, body, authorization: init.headers.authorization });
      if (url.endsWith('/pipeline')) return Response.json(body.map((command) => ({ result: command[0] === 'INCR' ? 3 : 1 })));
      if (body[0] === 'GET') return Response.json({ result: body[1] === 'p:missing' ? null : 'value' });
      if (body[0] === 'SET') return Response.json({ result: body.includes('NX') ? null : 'OK' });
      if (body[0] === 'SMEMBERS') return Response.json({ result: ['a', 'b'] });
      return Response.json({ result: 1 });
    };
    return { calls, store: upstashKv({ url: 'https://db.example/', token: 'secret', prefix: 'p:', fetchImpl }) };
  }

  it('sends Redis commands with the prefix and the token', async () => {
    const { calls, store } = fakeUpstash();
    expect(await store.get('k')).toBe('value');
    expect(await store.get('missing')).toBeNull();
    expect(await store.set('k', 'v', { ex: 60 })).toBe(true);
    expect(await store.set('k', 'v', { nx: true })).toBe(false);
    expect(await store.incr('n', 900)).toBe(3);
    expect(await store.smembers('s')).toEqual(['a', 'b']);
    expect(await store.del('a', 'b')).toBe(1);
    expect(calls.map((entry) => entry.body)).toEqual([
      ['GET', 'p:k'],
      ['GET', 'p:missing'],
      ['SET', 'p:k', 'v', 'EX', 60],
      ['SET', 'p:k', 'v', 'NX'],
      [['INCR', 'p:n'], ['EXPIRE', 'p:n', 900, 'NX']],
      ['SMEMBERS', 'p:s'],
      ['DEL', 'p:a', 'p:b'],
    ]);
    expect(calls[0].url).toBe('https://db.example');
    expect(calls[4].url).toBe('https://db.example/pipeline');
    expect(calls.every((entry) => entry.authorization === 'Bearer secret')).toBe(true);
  });

  it('turns an error answer into a KvError', async () => {
    const store = upstashKv({ url: 'https://db.example', token: 't', fetchImpl: async () => Response.json({ error: 'WRONGPASS' }, { status: 401 }) });
    await expect(store.get('k')).rejects.toThrow('The account database answered 401.');
  });
});

describe('passwords', () => {
  it('verifies the right password only, with a fresh salt each time', async () => {
    const first = await hashPassword('correct horse', COST);
    const second = await hashPassword('correct horse', COST);
    expect(first).not.toBe(second);
    expect(await verifyPassword('correct horse', first)).toBe(true);
    expect(await verifyPassword('Correct horse', first)).toBe(false);
    for (const broken of ['', 'plain', 'scrypt$16$1$1$salt', first.replace('scrypt$16', 'scrypt$17'), first.replace('scrypt$16', 'scrypt$1073741824'), null]) {
      expect(await verifyPassword('correct horse', broken)).toBe(false);
    }
  });

  it('hashes with the production settings', async () => {
    const stored = await hashPassword('correct horse');
    expect(stored.startsWith('scrypt$131072$8$1$')).toBe(true);
    expect(await verifyPassword('correct horse', stored)).toBe(true);
  });
});

describe('validation', () => {
  it('cleans names, addresses and passwords', () => {
    expect(cleanName('  Robin\n Broers ')).toEqual({ value: 'Robin Broers' });
    expect(cleanName('x'.repeat(41)).error).toBeDefined();
    expect(cleanEmail(' A@B.co ')).toEqual({ value: 'a@b.co' });
    for (const bad of ['', 'a@b', 'a b@c.de', '@c.de', 5]) expect(cleanEmail(bad).error, String(bad)).toBeDefined();
    expect(cleanPassword('12345678')).toEqual({ value: '12345678' });
    expect(cleanPassword('x'.repeat(201)).error).toBeDefined();
  });

  it('keeps the known preference fields', () => {
    expect(cleanPreferences({ theme: 'system', palette: 'cb', markets: [], chart: { symbol: 'ASML.AS', interval: '1D', chartType: 'hollow' } })).toEqual({
      theme: 'system',
      palette: 'cb',
      markets: [],
      chart: { symbol: 'ASML.AS', interval: '1D', chartType: 'hollow' },
    });
    expect(cleanPreferences(null)).toEqual({});
    expect(cleanPreferences([1])).toEqual({});
  });

  it('reads one cookie out of a Cookie header', () => {
    expect(readCookie('a=1; kestrel_session=abc; b=2', 'kestrel_session')).toBe('abc');
    expect(readCookie('a=1', 'kestrel_session')).toBeNull();
    expect(readCookie(null, 'kestrel_session')).toBeNull();
  });
});
