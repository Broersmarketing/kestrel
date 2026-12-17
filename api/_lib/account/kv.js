/**
 * The small key-value store the account service keeps its data in, in two versions with the same
 * methods:
 *
 *  - `upstashKv`: Upstash Redis over its REST API (the database attached to the Vercel project).
 *    Plain fetch, no client library.
 *  - `memoryKv`: a Map in this process, for tests and for the dev server (which saves it to a
 *    file, see devServer.js).
 *
 * Methods (all async):
 *   get(key)                       -> string | null
 *   set(key, value, { ex, nx })    -> true when written; false when `nx` found the key taken
 *   del(...keys)                   -> number of keys removed
 *   incr(key, ttlSeconds)          -> the new count; a fresh counter expires after `ttlSeconds`
 *   sadd(key, member) / srem(key, member) / smembers(key) -> a set of strings
 *   expire(key, seconds)
 *
 * Plain JavaScript on purpose, like every file under api/ (see api/account.js).
 */

/** Thrown when the database cannot be reached or answers with an error. */
export class KvError extends Error {
  constructor(message) {
    super(message);
    this.name = 'KvError';
  }
}

/**
 * Upstash Redis through its REST API. `prefix` is put in front of every key, so that production
 * and preview deployments sharing one database never read each other's accounts.
 */
export function upstashKv({ url, token, prefix = '', fetchImpl = fetch }) {
  const base = String(url).replace(/\/+$/, '');
  const headers = { authorization: `Bearer ${token}`, 'content-type': 'application/json' };
  const k = (key) => prefix + key;

  async function send(path, body) {
    let response;
    try {
      response = await fetchImpl(base + path, { method: 'POST', headers, body: JSON.stringify(body) });
    } catch {
      throw new KvError('The account database could not be reached.');
    }
    let payload;
    try {
      payload = await response.json();
    } catch {
      throw new KvError(`The account database answered ${response.status} without a readable body.`);
    }
    if (!response.ok) throw new KvError(`The account database answered ${response.status}.`);
    return payload;
  }

  async function command(...parts) {
    const payload = await send('', parts);
    if (payload === null || typeof payload !== 'object' || 'error' in payload) throw new KvError('The account database refused a command.');
    return payload.result;
  }

  async function pipeline(commands) {
    const payload = await send('/pipeline', commands);
    if (!Array.isArray(payload) || payload.some((entry) => entry === null || typeof entry !== 'object' || 'error' in entry)) {
      throw new KvError('The account database refused a command.');
    }
    return payload.map((entry) => entry.result);
  }

  return {
    async get(key) {
      const result = await command('GET', k(key));
      return typeof result === 'string' ? result : null;
    },
    async set(key, value, { ex, nx } = {}) {
      const parts = ['SET', k(key), value];
      if (ex) parts.push('EX', Math.ceil(ex));
      if (nx) parts.push('NX');
      return (await command(...parts)) === 'OK';
    },
    async del(...keys) {
      if (keys.length === 0) return 0;
      return Number(await command('DEL', ...keys.map(k)));
    },
    async incr(key, ttlSeconds) {
      // EXPIRE ... NX only starts the clock on a counter that has none yet: the window does not
      // slide forward with every attempt.
      const [count] = await pipeline([
        ['INCR', k(key)],
        ['EXPIRE', k(key), Math.ceil(ttlSeconds), 'NX'],
      ]);
      return Number(count);
    },
    async sadd(key, member) {
      await command('SADD', k(key), member);
    },
    async srem(key, member) {
      await command('SREM', k(key), member);
    },
    async smembers(key) {
      const result = await command('SMEMBERS', k(key));
      return Array.isArray(result) ? result.filter((member) => typeof member === 'string') : [];
    },
    async expire(key, seconds) {
      await command('EXPIRE', k(key), Math.ceil(seconds));
    },
  };
}

/**
 * An in-process store. `now` is the clock (unix ms) expiry is measured with. `entries` restores a
 * previous `dump()`; `onChange` is called after every write.
 */
export function memoryKv({ now = Date.now, entries = [], onChange = () => {} } = {}) {
  /** key -> { value: string | string[], expiresAt: number | null } */
  const data = new Map();
  for (const entry of entries) {
    if (Array.isArray(entry) && typeof entry[0] === 'string' && entry[1] && typeof entry[1] === 'object') data.set(entry[0], entry[1]);
  }

  function live(key) {
    const entry = data.get(key);
    if (!entry) return undefined;
    if (entry.expiresAt !== null && entry.expiresAt <= now()) {
      data.delete(key);
      return undefined;
    }
    return entry;
  }

  return {
    async get(key) {
      const entry = live(key);
      return entry && typeof entry.value === 'string' ? entry.value : null;
    },
    async set(key, value, { ex, nx } = {}) {
      if (nx && live(key)) return false;
      data.set(key, { value: String(value), expiresAt: ex ? now() + ex * 1000 : null });
      onChange();
      return true;
    },
    async del(...keys) {
      let removed = 0;
      for (const key of keys) {
        if (live(key)) removed += 1;
        data.delete(key);
      }
      if (removed > 0) onChange();
      return removed;
    },
    async incr(key, ttlSeconds) {
      const entry = live(key);
      const count = (entry && typeof entry.value === 'string' ? Number(entry.value) || 0 : 0) + 1;
      data.set(key, { value: String(count), expiresAt: entry ? entry.expiresAt : now() + ttlSeconds * 1000 });
      onChange();
      return count;
    },
    async sadd(key, member) {
      const entry = live(key);
      const members = entry && Array.isArray(entry.value) ? entry.value : [];
      if (!members.includes(member)) members.push(member);
      data.set(key, { value: members, expiresAt: entry ? entry.expiresAt : null });
      onChange();
    },
    async srem(key, member) {
      const entry = live(key);
      if (!entry || !Array.isArray(entry.value)) return;
      entry.value = entry.value.filter((existing) => existing !== member);
      if (entry.value.length === 0) data.delete(key);
      onChange();
    },
    async smembers(key) {
      const entry = live(key);
      return entry && Array.isArray(entry.value) ? [...entry.value] : [];
    },
    async expire(key, seconds) {
      const entry = live(key);
      if (!entry) return;
      entry.expiresAt = now() + seconds * 1000;
      onChange();
    },
    /** Everything that has not expired, in the shape `entries` accepts. */
    dump() {
      return [...data.keys()].filter((key) => live(key)).map((key) => [key, data.get(key)]);
    },
  };
}
