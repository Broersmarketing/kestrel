/// <reference types="vitest/config" />
import { defineConfig } from 'vite';
import type { Plugin, ProxyOptions } from 'vite';
import react from '@vitejs/plugin-react';
import { accountsDevMiddleware } from './api/_lib/account/devServer.js';

/**
 * Yahoo Finance sends no CORS headers, so the browser cannot call it directly. The dev and preview
 * servers forward /api/yahoo/* to it. Only the path and query are passed on: browser headers
 * (cookies, origin, client hints) are dropped and a plain user agent is set, because Yahoo
 * answers 429 to browser-looking requests that carry no Yahoo session.
 *
 * The deployed site (Vercel) has an equivalent proxy at the same path: api/yahoo.js, with the
 * rewrite in vercel.json. Another host needs one too (or VITE_YAHOO_PROXY pointing at one).
 */
const KEEP_HEADERS = new Set(['host', 'accept', 'accept-encoding', 'connection']);

/** The parts of Node's ClientRequest and the proxy's emitter this config uses. */
interface OutgoingRequest {
  getHeaderNames(): string[];
  removeHeader(name: string): void;
  setHeader(name: string, value: string): void;
}
interface ProxyEvents {
  on(event: 'proxyReq', listener: (proxyReq: OutgoingRequest) => void): void;
}

const yahooProxy: Record<string, ProxyOptions> = {
  '/api/yahoo': {
    target: 'https://query1.finance.yahoo.com',
    changeOrigin: true,
    rewrite: (path) => path.replace(/^\/api\/yahoo/, ''),
    configure: (proxy) => {
      (proxy as unknown as ProxyEvents).on('proxyReq', (proxyReq) => {
        for (const name of proxyReq.getHeaderNames()) {
          if (!KEEP_HEADERS.has(name.toLowerCase())) proxyReq.removeHeader(name);
        }
        proxyReq.setHeader('User-Agent', 'Mozilla/5.0');
      });
    },
  },
};

/**
 * Accounts ('/api/account/*') on the dev and preview servers: the same service as the deployed
 * function (api/account.js), keeping its accounts in a file on this computer instead of the
 * database. See api/_lib/account/devServer.js.
 */
function accountsDev(): Plugin {
  const middleware = () => accountsDevMiddleware({ file: '.tmp/dev-accounts.json' });
  return {
    name: 'kestrel-accounts-dev',
    configureServer(server) {
      server.middlewares.use(middleware());
    },
    configurePreviewServer(server) {
      server.middlewares.use(middleware());
    },
  };
}

export default defineConfig({
  plugins: [react(), accountsDev()],
  server: { port: 5173, strictPort: false, proxy: yahooProxy },
  preview: { proxy: yahooProxy },
  test: {
    globals: true,
    environment: 'jsdom',
    setupFiles: ['./src/test/setup.ts'],
    css: false,
  },
});
