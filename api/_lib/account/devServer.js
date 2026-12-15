/**
 * The account service for `npm run dev` and `npm run preview`: the same code as the deployed
 * function, with the accounts kept in a JSON file on this computer ('.tmp/dev-accounts.json')
 * instead of the database. Nothing here is deployed.
 *
 * Passwords are hashed with cheaper settings than in production so the dev server stays quick.
 * No email leaves this computer: a confirmation or reset link is printed in the terminal that runs
 * the server and kept, newest last, in the file next to the accounts ('.tmp/dev-mail.json').
 */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { memoryKv } from './kv.js';
import { memoryMailer } from './mail.js';
import { ACCOUNT_PREFIX, createAccountService } from './service.js';

const DEV_COST = { N: 16384, r: 8, p: 1 };

function load(file) {
  try {
    const parsed = JSON.parse(readFileSync(file, 'utf8'));
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

/**
 * A connect-style middleware (`(req, res, next)`) that answers '/api/account/*' and passes every
 * other request on. `file` is where the accounts are kept between restarts.
 */
export function accountsDevMiddleware({ file }) {
  let kv;
  let saving = false;
  const save = () => {
    // One write per burst of changes: a sign-up touches several keys.
    if (saving) return;
    saving = true;
    queueMicrotask(() => {
      saving = false;
      try {
        mkdirSync(dirname(file), { recursive: true });
        writeFileSync(file, JSON.stringify(kv.dump()));
      } catch {
        // The accounts stay in memory for this run.
      }
    });
  };
  kv = memoryKv({ entries: load(file), onChange: save });
  const mailFile = file.replace(/[^/]*$/, 'dev-mail.json');
  const mailer = memoryMailer({
    onSend(message) {
      console.log(`\n[accounts] Email to ${message.to}: ${message.subject}\n${message.text}\n`);
      try {
        mkdirSync(dirname(mailFile), { recursive: true });
        writeFileSync(mailFile, JSON.stringify(mailer.sent.slice(-20), null, 2));
      } catch {
        // The terminal has it.
      }
    },
  });
  const handle = createAccountService({ kv, cost: DEV_COST, secureCookies: false, mailer });

  return async function accountsDev(req, res, next) {
    const path = (req.url ?? '').split('?')[0];
    if (path !== ACCOUNT_PREFIX && !path.startsWith(ACCOUNT_PREFIX + '/')) {
      next();
      return;
    }
    try {
      const chunks = [];
      for await (const chunk of req) chunks.push(chunk);
      const headers = new Headers();
      for (const [name, value] of Object.entries(req.headers)) {
        if (typeof value === 'string') headers.set(name, value);
        else if (Array.isArray(value)) headers.set(name, value.join(', '));
      }
      const hasBody = req.method !== 'GET' && req.method !== 'HEAD';
      const request = new Request(`http://${req.headers.host ?? 'localhost'}${req.url}`, {
        method: req.method,
        headers,
        body: hasBody ? Buffer.concat(chunks) : undefined,
      });
      const response = await handle(request);
      res.statusCode = response.status;
      response.headers.forEach((value, name) => {
        if (name !== 'set-cookie') res.setHeader(name, value);
      });
      const cookies = response.headers.getSetCookie();
      if (cookies.length > 0) res.setHeader('set-cookie', cookies);
      res.end(await response.text());
    } catch (error) {
      res.statusCode = 500;
      res.setHeader('content-type', 'application/json; charset=utf-8');
      res.end(JSON.stringify({ error: { code: 'server-error', message: 'The account service failed.' } }));
      console.error('[accounts]', error);
    }
  };
}
