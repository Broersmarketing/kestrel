/// <reference types="vitest/config" />
import { defineConfig } from 'vite';
import type { Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import { accountsDevMiddleware } from './api/_lib/account/devServer.js';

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
  server: { port: 5173, strictPort: false },
  test: {
    globals: true,
    environment: 'jsdom',
    setupFiles: ['./src/test/setup.ts'],
    css: false,
  },
});
